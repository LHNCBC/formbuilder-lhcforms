import {ChangeDetectorRef, Component, inject, OnDestroy, OnInit} from '@angular/core';
import {ObjectWidget, SchemaFormModule} from '@lhncbc/ngx-schema-form';
import {Util} from '../../util';
import {Subscription} from "rxjs";


/**
 *
 * A component to layout multiple fields in horizontal layout using bootstrap grid
 */
@Component({
  imports: [SchemaFormModule],
  selector: 'lfb-grid',
  template: `
    @for (fieldset of formProperty.schema.fieldsets; track $index) {
      <div>
        @if (fieldset.title) {
          <legend>{{fieldset.title}}</legend>
        }
        @if (fieldset.description) {
          <span data-toggle="tooltip" [title]="fieldset.description" class="glyphicon glyphicon-info" ></span>
        }
        <div class="form-row">
          @for (field of getShowFields(fieldset); track field.field) {
            <div [class]="gridClass(field)">
              <sf-form-element [formProperty]="getShowFieldProperty(field)"></sf-form-element>
            </div>
          }
        </div>
      </div>
    }
    `,
  styles: [`
    .grid-border {
      border: lightgray 1px solid;
    }
    .grid-padding {
      padding: 0 5px 0 5px;
    }
  `]
})
export class GridComponent extends ObjectWidget implements OnInit, OnDestroy {

  protected readonly layoutChangeDetector = inject(ChangeDetectorRef);
  subscriptions: Subscription[] = [];

  /**
   * Refresh the grid when a change to the object alters which fields are visible.
   */
  ngOnInit(): void {
    this.subscriptions.push(this.formProperty.valueChanges.subscribe(() => this.layoutChangeDetector.markForCheck()));
  }

  /**
   * Get formProperty (refer to ngx-schema-form) of a showField (refer to assets/*layout.json).
   *
   * @param showField - Field object, see the assets/*-layout.json for the definition
   */
  getShowFieldProperty(showField) {
    const fieldId = typeof showField === 'string' ? showField : typeof showField === 'object' ? showField.field : null;
    const ret = this.formProperty.getProperty(fieldId);
    const schema = ret.schema;
    if (schema && !schema.title) {
      schema.title = Util.capitalize(fieldId);
    }
    return ret;
  }

  /**
   * Return bootstrap column class based on showField's definition.
   *
   * @param showField - Field to retrieve the class from.
   */
  gridClass(showField) {
    return showField && showField.col ? 'col-' + showField.col : 'col';
  }

  /**
   * Return show fields from fieldset. Fieldset and showFields are specified in layout json.
   *
   * @param fieldset - Field set can include hidden fields.
   */
  getShowFields(fieldset) {
    let ret = fieldset.showFields;
    ret = !ret ? fieldset.fields.map((e) => ({field: e})) : ret;
    ret = ret.filter((field) => {
      const propId = typeof field === 'string' ? field : typeof field === 'object' ? field.field : null;
      let bool = false;
      if(propId === null) {
        bool = false;
      } else {
        bool = Util.isVisible(this.formProperty, propId);
      }
      return bool;
    });
    return ret;
  }

  /**
   * Get widget id.
   * @param showField - Property id or field definition in layout
   * @return widget id of the field.
   */
  getWidgetId(showField): string {
    const p = this.getShowFieldProperty(showField);
    let ret = null;
    if(p && p.schema && p.schema.widget && p.schema.widget.id) {
      ret = p.schema.widget.id;
    }
    return ret;
  }

  /**
   * Unsubscribe all subscriptions when destroy the component to avoid memory leak.
   */
  ngOnDestroy() {
    this.subscriptions.forEach(s => s?.unsubscribe());
  }
}
