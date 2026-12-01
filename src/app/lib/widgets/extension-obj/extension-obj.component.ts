import {
  AfterViewInit,
  ChangeDetectionStrategy, ChangeDetectorRef,
  Component,
  EventEmitter,
  inject,
  Input,
  OnDestroy, OnInit,
  Output,
  ViewChild
} from '@angular/core';
import {FormComponent, PropertyGroup, SchemaFormModule, TemplateSchemaModule} from "@lhncbc/ngx-schema-form";
import fhir from "fhir/r4";
import {FormsModule} from "@angular/forms";

import {ExtensionsService} from '../../../services/extensions.service';
import {FormService} from '../../../services/form.service';
import {TableService} from "../../../services/table.service";
import {Subscription} from "rxjs";
import copy from 'fast-copy';
import {ExtensionValueUtil} from '../../extension-value-util';

export interface DuplicateUrlErrorState {
  url: string;
  message: string;
}

/**
 * A component to edit a FHIR Extension object.
 */
@Component({
  selector: 'lfb-extension-obj',
  imports: [
    TemplateSchemaModule,
    FormsModule,
    SchemaFormModule
  ],
  templateUrl: './extension-obj.component.html',
  providers: [TableService],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExtensionObjComponent implements AfterViewInit, OnDestroy {

  subscriptions: Subscription [] = [];
  cdr = inject(ChangeDetectorRef);
  extensionsService = inject(ExtensionsService);
  formService = inject(FormService);
  @ViewChild('sfForm', {read: FormComponent}) sfForm: FormComponent;
  @Output() changed = new EventEmitter<fhir.Extension>();

  @Input() model;
  private _duplicateUrlError: DuplicateUrlErrorState | null = null;

  /**
   * Update the duplicate URL error and refresh validation on the URL form property.
   * @param error - Duplicate URL error details, or null to clear the error.
   */
  @Input()
  set duplicateUrlError(error: DuplicateUrlErrorState | null) {
    this._duplicateUrlError = error;
    this.updateUrlValidationError();
  }

  private _managedUrlError: string | null = null;

  /**
   * Update the managed URL error and refresh validation on the URL form property.
   * @param error - Managed URL error message, or null to clear the error.
   */
  @Input()
  set managedUrlError(error: string | null) {
    this._managedUrlError = error;
    this.updateUrlValidationError();
  }

  extSchema = this.formService.getExtensionSchema();
  sfFormRootProperty: PropertyGroup;
  private initializingChoices = true;
  private updatingChoice = false;

  /**
   * Initialize the extension form, subscribe to value choice changes, and apply URL validation errors.
   */
  ngAfterViewInit() {
    this.sfFormRootProperty = this.sfForm.rootProperty as PropertyGroup;
    // Subscribe to value type category changes to update the value[x] field accordingly.
    // This observes the category radio buttons on the UI.
    const sub = this.sfFormRootProperty.getProperty('__$valueTypeCategory').valueChanges.subscribe((newCategory) => {
      this.handler(newCategory);
    });
    this.subscriptions.push(sub);
    // These fields have their own select controls listing their value[x] options.
    ['__$valueTypePrimitive', '__$valueGeneralPurposeDatatype', '__$valueMetadataType', '__$valueSpecialPurposeDatatype'].forEach((category) => {
      const sub = this.sfFormRootProperty.getProperty(category).valueChanges.subscribe((valueX: string) => {
        this.handler(category);
      });
      this.subscriptions.push(sub);
    });
    this.handler(this.sfFormRootProperty.getProperty('__$valueTypeCategory').value);
    const useValue = this.sfFormRootProperty.getProperty('__$isValueX');
    let previousUseValue = useValue.value;
    this.subscriptions.push(useValue.valueChanges.subscribe(value => {
      const changed = previousUseValue !== value;
      previousUseValue = value;
      if (changed && value === false && !this.updatingChoice) {
        this.updateValueChoice();
      }
    }));
    this.initializingChoices = false;
    this.updateUrlValidationError();
    this.cdr.detectChanges();
  }

  /**
   * Add the dialog's URL checks to the URL form property so the URL widget
   * renders and announces them like its schema validation errors.
   */
  private updateUrlValidationError() {
    const urlProperty = this.sfFormRootProperty?.getProperty('url');
    if (!urlProperty) {
      return;
    }

    // Re-run the schema validators first to remove previous dialog errors while
    // preserving any built-in URL errors.
    urlProperty.updateValueAndValidity(true, false);
    if (this._duplicateUrlError) {
      urlProperty.extendErrors({
        code: 'DUPLICATE_EXTENSION_URL',
        path: '#url',
        message: this._duplicateUrlError.message,
        params: []
      });
    }
    if (this._managedUrlError) {
      urlProperty.extendErrors({
        code: 'MANAGED_EXTENSION_URL',
        path: '#url',
        message: this._managedUrlError,
        params: []
      });
    }
    this.cdr.markForCheck();
  }

  /**
   * Synchronize the selected value[x] field with the visible category control,
   * migrating primitive metadata when the choice changes after initialization.
   * @param typeCategory - Name of the form property holding the category's selected value[x] field.
   */
  handler (typeCategory: string)  {
    const valueXProp = this.sfFormRootProperty.getProperty('__$valueType');
    const categoryTypeProp = this.sfFormRootProperty.getProperty(typeCategory);
    if (!this.updatingChoice && categoryTypeProp.visible && categoryTypeProp.value !== valueXProp.value) {
      if (this.initializingChoices) valueXProp.setValue(categoryTypeProp.value, false);
      else this.updateValueChoice(categoryTypeProp.value);
    }
  }

  /**
   * Publish a complete choice change after moving or removing the previous primitive's metadata.
   * @param field - Destination value[x] field name; omit when switching to nested extensions.
   */
  private updateValueChoice(field?: string): void {
    const root = this.sfFormRootProperty;
    const valueType = root.getProperty('__$valueType');
    const value = copy(root.value) as fhir.Extension;
    // A metadata-only primitive may have no scalar for the dialog's helper fields to identify.
    const previousField = /^value[A-Z]/.test(valueType.value) ? valueType.value
      : Object.keys(value).find(key => /^_value[A-Z]/.test(key))?.slice(1);
    const companion = field && `_${field}`;
    const primitiveField = companion && root.schema.properties[companion] ? field : undefined;
    ExtensionValueUtil.movePrimitiveMetadata(value, previousField, primitiveField);
    this.updatingChoice = true;
    try {
      Object.keys(root.properties).filter(key => /^_value[A-Z]/.test(key)).forEach(key => {
        root.getProperty(key).reset(value[key] ?? null, true);
      });
      if (companion && value[companion] !== undefined && !root.getProperty(companion)) {
        root.setValue({[companion]: value[companion]}, true);
      }
      if (field) valueType.setValue(field, true);
    } finally {
      this.updatingChoice = false;
    }
    root.updateValueAndValidity(false, true);
  }

  /**
   * Update the extension service and emit the changed extension unless a value choice update is in progress.
   * @param value - Current extension value emitted by the schema form.
   */
  handleChange(value: fhir.Extension) {
    if (this.updatingChoice) return;
    this.extensionsService.updateExtension(value);
    this.changed.emit(value);
  }

  /**
   * Release the form value change subscriptions when the component is destroyed.
   */
  ngOnDestroy() {
    this.subscriptions.forEach((sub) => sub?.unsubscribe());
  }
}
