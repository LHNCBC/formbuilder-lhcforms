import {CommonModule} from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import {FormsModule} from '@angular/forms';
import {MatTooltipModule} from '@angular/material/tooltip';
import {FontAwesomeModule} from '@fortawesome/angular-fontawesome';
import {NgbModule} from '@ng-bootstrap/ng-bootstrap';
import {TableComponent} from '../table/table.component';
import {PropertyGroup} from '@lhncbc/ngx-schema-form';
import fhir from 'fhir/r4';
import {isEqual} from 'lodash-es';
import copy from 'fast-copy';
import {Observable, of} from 'rxjs';
import {RestrictionOperatorService} from '../../../services/restriction-operator.service';
import {AcceptChange} from '../restrictions-operator/restrictions-operator.component';
import {ExtensionsService} from '../../../services/extensions.service';
import {FormService} from '../../../services/form.service';
import {RestrictionValidationService} from '../../../services/restriction-validation.service';
import {RestrictionNumericUtil} from '../../restriction-numeric-util';
import {IsDisabledPipe} from '../../pipes/is-disabled.pipe';
import {BooleanControlledComponent} from '../boolean-controlled/boolean-controlled.component';
import {AppFormElementComponent} from '../form-element/form-element.component';
import {LabelComponent} from '../label/label.component';
import {TitleComponent} from '../title/title.component';
import {
  EXTENSION_URL_MAX_SIZE,
  EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIME_TYPE,
  EXTENSION_URL_MIN_LENGTH,
  EXTENSION_URL_MIN_VALUE,
  EXTENSION_URL_REGEX
} from '../../constants/constants';

/**
 * Restrictions are based on table component.
 * Combines maxLength field which is part of standard FHIR with SDC extensions.
 */
@Component({
  selector: 'lfb-restrictions',
  imports: [
    AppFormElementComponent,
    BooleanControlledComponent,
    CommonModule,
    FontAwesomeModule,
    FormsModule,
    IsDisabledPipe,
    LabelComponent,
    MatTooltipModule,
    NgbModule,
    TitleComponent
  ],
  templateUrl: '../table/table.component.html',
  styleUrls: ['../table/table.component.css'],
  styles: [`
    :host .fill-column {
      flex-shrink: 1;
    }
    :host th.error-column {
      min-width: 20px;
    }
    :host td.action-column {
      border-width: 0 !important;
    }
    :host td.error-column {
      margin-top: 4px;
      justify-content: flex-end;
    }
    :host .error-column fa-icon {
      font-size: inherit;
      line-height: inherit;
      vertical-align: baseline;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [RestrictionOperatorService] // A service for this instance of component.
})
export class RestrictionsComponent extends TableComponent implements OnInit {
  includeErrorColumn = true;
  showErrorObject = {properties: ['value'], codes: RestrictionValidationService.ERROR_CODES};
  private restrictionOperatorService = inject(RestrictionOperatorService);
  private extensionsService = inject(ExtensionsService);
  private formService = inject(FormService);
  private mimeExtensions = new Map<string, fhir.Extension>();
  private nextMimeExtensionId = 0;

  /** Imported blank values still need a visible correction message beside the input. */
  override getRowPropertyFieldErrors(rowProperty: PropertyGroup): Observable<string> {
    return of(this.getFieldErrors(rowProperty.getProperty('value'))?.join() || null);
  }


  // Map display strings and urls to restrictions.
  static optionsDef: {[key:string]: {extUrl: string, display: string}} = {
    maxLength: {
      extUrl: 'http://hl7.org/fhir/StructureDefinition/maxLength',
      display: 'Maximum length'
    },
    minLength: {
      extUrl: EXTENSION_URL_MIN_LENGTH,
      display: 'Minimum length'
    },
    regex: {
      extUrl: EXTENSION_URL_REGEX,
      display: 'Regex pattern'
    },
    minValue: {
      extUrl: EXTENSION_URL_MIN_VALUE,
      display: 'Minimum value'
    },
    maxValue: {
      extUrl: EXTENSION_URL_MAX_VALUE,
      display: 'Maximum value'
    },
    maxSize: {
      extUrl: EXTENSION_URL_MAX_SIZE,
      display: 'Maximum size'
    },
    mimeType: {
      extUrl: EXTENSION_URL_MIME_TYPE,
      display: 'Mime type'
    }
  };

  static stringOptions = RestrictionsComponent.getOptions(['maxLength', 'minLength', 'regex']);
  static numberOptions = RestrictionsComponent.getOptions(['maxValue', 'minValue', 'maxLength', 'minLength']);
  static attachOptions = RestrictionsComponent.getOptions(['maxSize', 'mimeType']);

  static typeToOptions = {
    decimal: RestrictionsComponent.numberOptions,
    integer: RestrictionsComponent.numberOptions,
    //date: RestrictionsComponent.numberOptions,
    //dateTime: RestrictionsComponent.numberOptions,
    //time: RestrictionsComponent.numberOptions,
    string: RestrictionsComponent.stringOptions,
    text: RestrictionsComponent.stringOptions,
    attachment: RestrictionsComponent.attachOptions
  };

  // Map extension urls to options.
  static extUrlToOptionsMap = ((): any => {
    const ret = {};
    Object.keys(RestrictionsComponent.optionsDef).forEach((k) => {
      const url = RestrictionsComponent.optionsDef[k].extUrl;
      ret[url] = k;
    })
    return ret;
  })();

  // maxLength = -1;
  appliedOptions = [];
  // dataType: string;

  selectedOptions: Set<string> = new Set<string>();

  /**
   * Get list of optionsDef objects for list of options.
   * @param optKeys - List of keys as defined in this.optionsDef.
   * @returns The restriction option definitions for the requested keys.
   */
  static getOptions(optKeys: string[]) {
    return optKeys.map((opt) => {
      return RestrictionsComponent.optionsDef[opt];
    });
  }

  /** Initialize restriction options and synchronize form values with item extensions. */
  ngOnInit(): void {
    super.ngOnInit();
    let initializedType = false;
    let previousType: string;
    let initializing = false;
    let updating = false;
    let sub = this.formProperty.root.getProperty('type').valueChanges.subscribe((type) => {
      this.dataType = type;
      this.appliedOptions = RestrictionsComponent.typeToOptions[type];
      const restrictions = this.getRestrictions(this.formProperty.root, this.appliedOptions);
      // A deliberate type change converts compatible bounds; loading another item preserves its fields.
      const typeChanged = initializedType && previousType !== type && !this.formService.loading;
      if(typeChanged) {
        const extensions = this.extensionsService.getExtensionsValue();
        restrictions.forEach(restriction => {
          const originalField = restriction.__$valueField;
          const extension = extensions?.find(extension =>
            extension.url === RestrictionsComponent.optionsDef[restriction.operator]?.extUrl);
          if (originalField && extension?.[originalField] == null && extension?.[`_${originalField}`]) {
            // A metadata-only primitive still represents a value choice after conversion.
            restriction.__$valueField = RestrictionNumericUtil.expectedField(type, restriction.operator);
          } else {
            delete restriction.__$valueField;
          }
        });
      }
      // The base table also updates dataType during row emissions; keep the last
      // type event separately so those emissions cannot hide a deliberate change.
      previousType = type;
      initializedType = true;
      this.updateSelectedOptions(restrictions);
      // Rebuilding array rows emits intermediate partial arrays. Do not synchronize
      // those with extensions: a not-yet-built bound would be removed with its metadata.
      initializing = true;
      this.formProperty.setValue(restrictions, true);
      initializing = false;
      if(typeChanged) this.formProperty.updateValueAndValidity(false, true);
    });
    this.subscriptions.push(sub);
    sub = this.extensionsService.extensionsObservable.subscribe((extensions) => {
      if(!updating) {
        // Initialization. Set up the widget reading the values from extensions.
        const restrictions = this.getRestrictions(this.formProperty.root, this.appliedOptions);
        this.updateSelectedOptions(restrictions); // Cache the selections.
        initializing = true;
        this.formProperty.setValue(restrictions, true);
        initializing = false;
      }
    });
    this.subscriptions.push(sub);

    sub = this.formProperty.valueChanges.subscribe((restrictionsArray) => {
      if(!initializing && !this.formService.loading) {
        // During an item reset, the outgoing widget can observe the next item's type.
        // Its old rows must not rewrite the outgoing item's extension value[x] fields.
        // formProperty => __$restricions. Read all user actions, but not initialization.
        this.updateSelectedOptions(restrictionsArray); // Reset cache.
        // Keep the live schema-form objects unchanged until all rows have been rewritten.
        // Intermediate parent emissions can otherwise rebuild the remaining old value properties.
        const extensions = copy(this.extensionsService.getExtensionsValue());
        const changed = this.updateRelevantExtensions(extensions, restrictionsArray);
        if(changed) {
          updating = true;
          this.extensionsService.resetExtensions(extensions);
          updating = false;
        }
      }
    });
    this.subscriptions.push(sub);

    // Watch changes in operator to reject unwanted selections.
    sub = this.restrictionOperatorService.subscribe((change: AcceptChange) => {
      const selectedElsewhere = (this.formProperty.properties as PropertyGroup[]).some((row) => {
        const operator = row.getProperty('operator');
        return operator !== change.source && operator.value === change.newValue;
      });
      if(selectedElsewhere && !this.isRepeatableOption(change.newValue)) {
        change.reject = true;
      }
    });
    this.subscriptions.push(sub);
  }

  /**
   * MIME type is the only repeatable restriction for an attachment item.
   * Its extension cardinality is independent of whether the item allows
   * repeating answers.
   * @param option - The restriction operator to inspect.
   * @returns True when the operator may be repeated for the current item type.
   */
  isRepeatableOption(option: string): boolean {
    const root = this.formProperty.root;
    return option === 'mimeType' &&
      root.getProperty('type').value === 'attachment';
  }

  /** Avoid creating an empty dropdown after all singular restriction choices have been used. */
  isAddButtonDisabled(): boolean {
    const selected = new Set((this.formProperty.value || []).map((restriction) => restriction.operator));
    return super.isAddButtonDisabled() || !(this.appliedOptions || []).some((option) => {
      const operator = RestrictionsComponent.extUrlToOptionsMap[option.extUrl];
      return this.isRepeatableOption(operator) || !selected.has(operator);
    });
  }

  /**
   * Enforce the FHIR extension cardinalities represented by this widget.
   * @param restrictions - The restrictions to normalize.
   * @returns The restrictions with duplicate singular operators removed.
   */
  normalizeRestrictionCardinality(restrictions: any[]): any[] {
    const seenOptions = new Set<string>();
    return (restrictions || []).filter((restriction) => {
      if(this.isRepeatableOption(restriction.operator)) {
        return true;
      }
      if(seenOptions.has(restriction.operator)) {
        return false;
      }
      seenOptions.add(restriction.operator);
      return true;
    });
  }

  /**
   * Reset cache of selections
   * @param restrictions - Array of restriction objects.
   */
  updateSelectedOptions(restrictions ) {
    this.selectedOptions.clear();
    restrictions?.forEach((res) => {
      this.selectedOptions.add(res.operator);
    });
  }

  /**
   * Handle booleanControlled change event.
   * @param event - Angular event emitted value.
   */
  onBooleanControlledChange(event: boolean) {
    super.onBooleanControlledChange(event);
    if(!event) {
      this.formProperty.reset(null, false);
    }
  }

  /**
   * Get list of restrictions reading the fhir extensions and maxLength.
   * @param rootProperty - Root form property which represents an item level data.
   * @param appliedOptions - The options that are applicable to selected data type.
   * @returns The restrictions represented by the item's fields and extensions.
   */
  getRestrictions(rootProperty: PropertyGroup, appliedOptions: any []): any [] {
    const ret = [];
    this.mimeExtensions.clear();
    this.selectedOptions.clear();
    const maxLength = rootProperty.getProperty('maxLength').value;
    // Attachment rows offer only Maximum size and Mime type, including after a type change.
    if(this.dataType !== 'attachment' && maxLength !== null && maxLength !== undefined) {
      const restriction: any = {operator: 'maxLength', value: `${maxLength}`};
      const valueType = RestrictionNumericUtil.importedNumericType(this.dataType, 'maxLength', maxLength);
      if (valueType) restriction.__$valueType = valueType;
      ret.push(restriction);
      this.selectedOptions.add('maxLength');
    }
    const extensions = this.extensionsService.getExtensionsValue();
    const extensionsFound = extensions?.filter((el) => {
      return  !!appliedOptions?.find((opt) => {
        return opt.extUrl === el.url;
      });
    });
    extensionsFound?.forEach((ext) => {
      const restriction = this.getRestrictionValue(ext);
      if(restriction &&
        (this.isRepeatableOption(restriction.operator) || !this.selectedOptions.has(restriction.operator))) {
        ret.push(restriction);
        this.selectedOptions.add(restriction.operator);
      }
    });
    return ret;
  }

  /**
   * Max length is not part of extensions.
   * @param maxLength - String representation of input value.
   * @param valueType - Original imported JSON type until this value is explicitly edited.
   */
  updateMaxLength(maxLength: string, valueType?: string) {
    const property = this.formProperty.root.getProperty('maxLength');
    let value = RestrictionNumericUtil.serialize(this.dataType, 'maxLength', maxLength);
    if (RestrictionNumericUtil.issue(this.dataType, 'maxLength', maxLength, undefined, valueType) &&
      String(property.value) === (maxLength ?? '')) value = property.value;
    // NumberProperty.setValue() truncates malformed text; reset() preserves the supplied primitive.
    property.reset(value, false);
  }

  /**
   * Update item level fhir extensions array with relevant restrictions.
   * @param extensions - Array of item level extensions.
   * @param restrictions - Array of internally defined restriction objects.
   * @returns True when the extensions were changed.
   */
  updateRelevantExtensions(extensions: fhir.Extension [], restrictions: any []) {
    let ret = false; // Return true if extensions are changed.
    Object.keys(RestrictionsComponent.optionsDef).forEach((opt) => {
      const optionRestrictions = (restrictions || []).filter((restriction) => {
        return restriction.operator === opt &&
          (restriction.__$valueField || restriction.__$valueType || (restriction.value !== null &&
          restriction.value !== undefined &&
          `${restriction.value}` !== ''));
      });
      if(opt === 'maxLength') {
        this.updateMaxLength(optionRestrictions[0]?.value ?? null, optionRestrictions[0]?.__$valueType);
      }
      else {
        const allowedRestrictions = this.isRepeatableOption(opt) ?
          optionRestrictions : optionRestrictions.slice(0, 1);
        ret = this.updateOptionExtensions(extensions, opt, allowedRestrictions) || ret;
      }
    });
    return ret;
  }

  /**
   * Synchronize all extensions for one restriction operator. This deliberately
   * handles every matching extension rather than only the first, so singular
   * restrictions cannot leave duplicate extensions behind.
   * @param extensions - The item-level extensions to synchronize in place.
   * @param option - The restriction operator whose extensions are synchronized.
   * @param restrictions - The normalized restrictions for the operator.
   * @returns True when an extension was added, updated, or removed.
   */
  updateOptionExtensions(extensions: fhir.Extension[], option: string, restrictions: any[]): boolean {
    if (this.isRepeatableOption(option)) return this.updateMimeExtensions(extensions, restrictions);
    const extUrl = RestrictionsComponent.optionsDef[option].extUrl;
    const fieldInfo = this.getValueFieldName(option, this.dataType);
    const extensionIndices = extensions.reduce((indices, extension, index) => {
      if(extension.url === extUrl) {
        indices.push(index);
      }
      return indices;
    }, [] as number[]);
    let changed = false;

    restrictions.forEach((restriction, index) => {
      const numeric = RestrictionNumericUtil.isNumeric(this.dataType, option);
      const valueField = restriction.__$valueField || fieldInfo.fieldName;
      const editorInput = numeric && !restriction.__$valueType && !restriction.__$valueField;
      let value = restriction.__$valueField
        ? valueField === 'valueInteger' ? RestrictionNumericUtil.parse(restriction.value, true) ?? restriction.value
          : valueField === 'valueDecimal' ? RestrictionNumericUtil.parse(restriction.value, false) ?? restriction.value
            : restriction.value
        : numeric ? RestrictionNumericUtil.serialize(this.dataType, option, restriction.value)
          : this.getValue(restriction.value, fieldInfo.fieldType);
      if(index < extensionIndices.length) {
        const extension = extensions[extensionIndices[index]];
        // Resolve the source choice even when a type change has not created the destination.
        // Retain an incompatible number as a number so switching back can validate it again;
        // imported non-numeric values keep their original JSON type until explicitly edited.
        const originalField = RestrictionNumericUtil.valueField(extension, valueField);
        const originalText = extension[originalField] === null || extension[originalField] === undefined ? '' : String(extension[originalField]);
        if ((restriction.__$valueField || restriction.__$valueType ||
          (numeric && RestrictionNumericUtil.issue(this.dataType, option, restriction.value))) &&
          originalText === (restriction.value ?? '')) value = extension[originalField];
        changed = RestrictionNumericUtil.updateValue(extension, valueField, value) || changed;
        changed = RestrictionNumericUtil.updateEditorInput(extension, valueField, editorInput) || changed;
      }
      else {
        const extension = {url: extUrl, [valueField]: value} as fhir.Extension;
        RestrictionNumericUtil.updateEditorInput(extension, valueField, editorInput);
        extensions.push(extension);
        changed = true;
      }
    });

    for(let index = extensionIndices.length - 1; index >= restrictions.length; index--) {
      extensions.splice(extensionIndices[index], 1);
      changed = true;
    }

    return changed;
  }

  /**
   * Synchronize repeatable MIME extensions by row identity, preserving each occurrence's metadata.
   * Cleared rows keep their association so re-entering a value cannot borrow a neighbor's extension.
   * @param extensions - The item-level extensions to synchronize in place.
   * @param restrictions - Nonempty MIME rows in their current table order.
   * @returns True when extensions were changed.
   */
  private updateMimeExtensions(extensions: fhir.Extension[], restrictions: any[]): boolean {
    const desired = restrictions.map(restriction => {
      const original = this.mimeExtensions.get(restriction.__$extensionId);
      const extension: fhir.Extension = copy(original || {url: EXTENSION_URL_MIME_TYPE});
      const field = restriction.__$valueField || 'valueCode';
      const originalText = extension[field] === null || extension[field] === undefined ? '' : String(extension[field]);
      // Schema-form omits a blank display value; the import marker still means
      // this row retains its original value until an explicit edit clears the marker.
      const value = (restriction.__$valueField || restriction.__$valueType) && originalText === (restriction.value ?? '')
        ? extension[field] : restriction.value;
      RestrictionNumericUtil.updateValue(extension, field, value);
      if (!original) {
        restriction.__$extensionId = String(this.nextMimeExtensionId++);
        const row = (this.formProperty.properties as PropertyGroup[]).find(property => property.value === restriction);
        row?.getProperty('__$extensionId')?.setValue(restriction.__$extensionId, true);
      }
      this.mimeExtensions.set(restriction.__$extensionId, extension);
      return extension;
    });
    let next = 0;
    const updated = extensions.flatMap(extension => extension.url !== EXTENSION_URL_MIME_TYPE ? [extension]
      : next < desired.length ? [desired[next++]] : []);
    updated.push(...desired.slice(next));
    if (isEqual(extensions, updated)) return false;
    extensions.splice(0, extensions.length, ...updated);
    return true;
  }

  /**
   * Convert to string representation of value to appropriate value
   * @param value - String representation of value.
   * @param valueType - fhir data type of the value.
   * @returns The value converted to the requested FHIR primitive type.
   */
  getValue(value: string, valueType: string): number | string {
    let ret: number | string = value;
    switch (valueType) {
      case 'integer':
        ret = RestrictionNumericUtil.parse(value, true) ?? value;
        break;
      case 'decimal':
        ret = RestrictionNumericUtil.parse(value, false) ?? value;
        break;
      case 'date':
      case 'dateTime':
      case 'time':
        ret = (new Date(value)).toISOString();
    }
    return ret;
  }


  /**
   * Given a fhir extension, convert to restriction object.
   * @param ext - fhir extension representing a restriction.
   * @returns The internal restriction object, or null for an unsupported extension.
   */
  getRestrictionValue(ext: fhir.Extension) {
    let ret = null;
    const operator = RestrictionsComponent.extUrlToOptionsMap[ext.url];
    const valField = this.getValueFieldName(operator, this.dataType);
    if(valField.fieldName) {
      const field = RestrictionNumericUtil.valueField(ext, valField.fieldName);
      ret = {operator, value: ext[field] === null || ext[field] === undefined ? '' : `${ext[field]}`};
      if (operator === 'mimeType') {
        ret.__$extensionId = String(this.nextMimeExtensionId++);
        this.mimeExtensions.set(ret.__$extensionId, ext);
      }
      if(field !== valField.fieldName || (!(field in ext) && `_${field}` in ext)) ret.__$valueField = field;
      const numericType = RestrictionNumericUtil.isEditorInput(ext, field) ? undefined
        : RestrictionNumericUtil.importedNumericType(this.dataType, operator, ext[field]);
      if (numericType) ret.__$valueType = numericType;
      // The textbox needs display text, but that must not validate or rewrite an imported
      // non-string primitive or empty MIME code. Keep the original until explicitly edited.
      if(['regex', 'mimeType'].includes(operator) && ext[field] !== null && ext[field] !== undefined &&
        (typeof ext[field] !== 'string' || (operator === 'mimeType' && ext[field] === ''))) ret.__$valueType = typeof ext[field];
    }
    return ret;
  }


  /**
   * Return value[x] field based on option and data type.
   * @param option - 'maxLength'|'minLength'|'maxSize'|'minValue'|'maxValue'|'mimeType'|'regex'
   * @param type - one of the fhir data types.
   * @returns The value field name and primitive type for the restriction.
   */
  getValueFieldName(option: string, type: string): any {
    const ret = {fieldName: '', fieldType: ''};
    switch (option) {
      case 'minLength':
        ret.fieldName = 'valueInteger';
        ret.fieldType = 'integer';
        break;

      case 'maxSize':
        ret.fieldName = 'valueDecimal';
        ret.fieldType = 'decimal';
        break;

      case 'regex':
        ret.fieldName = 'valueString';
        ret.fieldType = 'string';
        break;

      case 'mimeType':
        ret.fieldName = 'valueCode';
        ret.fieldType = 'string';
        break;

      case 'minValue':
      case 'maxValue':
        ret.fieldName = type ? 'value' + type.charAt(0).toUpperCase() + type.slice(1) : '';
        ret.fieldType = type;
        break;
    }
    return ret;
  }
}
