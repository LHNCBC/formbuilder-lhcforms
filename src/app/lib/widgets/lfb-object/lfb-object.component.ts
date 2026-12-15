import {ChangeDetectorRef, Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormProperty, ObjectLayoutWidget} from "@lhncbc/ngx-schema-form";
import {AppFormElementComponent} from "../form-element/form-element.component";
import {LabelComponent} from "../label/label.component";
import {NgClass} from "@angular/common";
import {ReactiveFormsModule} from "@angular/forms";
import {Util} from "../../util";

@Component({
  standalone: true,
  selector: 'lfb-object',
  imports: [
    AppFormElementComponent,
    LabelComponent,
    ReactiveFormsModule,
    NgClass,
  ],
  templateUrl: './lfb-object.component.html',
  styles: [`
    .lfb-object-subfield {
      padding: 2px 6px;
      border-radius: 0.2rem;
    }

    .lfb-object-subfield:hover {
      background-color: lightgoldenrodyellow;
    }
  `]
})
export class LfbObjectComponent extends ObjectLayoutWidget implements OnInit {
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  widgetInfo: any = {};
  objectLabelClasses = '';
  objectBodyClasses = 'ms-4 shadow rounded p-1 mb-1';
  showFields: {field: string, col: number}[] = [];
  formProperties: {[key: string]: FormProperty} = {};
  isRequired = false;


  /** Set up the object layout and refresh child bindings when its model changes. */
  ngOnInit() {
    this.isRequired = Util.getIsRequired(this.formProperty);
    const schema = this.formProperty.schema;
    this.widgetInfo = schema.widget || {};
    this.objectLabelClasses = this.widgetInfo.objectLabelClasses || this.widgetInfo.labelClasses || '';
    this.objectBodyClasses = [
      this.widgetInfo.childOffsetClass || 'ms-4',
      this.widgetInfo.objectBodyClasses || 'shadow rounded p-1 mb-1'
    ].filter((className) => !!className).join(' ');
    const propertyIds = Object.keys(schema.properties || {});
    // If no showFields are defined, show all properties
    if (!this.widgetInfo.showFields) {
      this.showFields = propertyIds.map((id) => ({field: id, col: 12}));
    }
    else {
      // Otherwise, filter properties based on showFields
      this.widgetInfo.showFields.forEach((field: any) => {
        let exp = field.field;
        let flags = '';
        if(!field.regex) {
          exp = '^' + exp + '$'; // Ensure exact match if not a regex
        }
        else {
          flags = field.flags || '';
        }
        const regEx = new RegExp(exp, flags); // Case insensitive if regex is true
        // If the field is a regular expression, test it against the propertyIds
        propertyIds.forEach((id) => {
          if (regEx.test(id)) {
            this.showFields.push({field: id, col: field.col || 12});
          }
        });
      });
    }
    // Convert properties to a map for easier access
    this.formProperties = this.formProperty.properties as {[key: string]: FormProperty};
    this.formProperty.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.changeDetector.markForCheck());
  }

  protected readonly Object = Object;
}
