import {Component, OnInit, inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {FhirService} from '../../../services/fhir.service';
import {LfbControlWidgetComponent} from '../lfb-control-widget/lfb-control-widget.component';
import {RestrictionValidationService} from '../../../services/restriction-validation.service';
import {RestrictionNumericUtil} from '../../restriction-numeric-util';

/**
 * A size unit option used by the "Maximum size" restriction helper.
 */
interface SizeUnit {
  value: string;
  label: string;
  factor: number;
}

/**
 * Operator-aware value editor for a single restriction row.
 *
 * The restrictions table shares one schema definition for the `value` cell across
 * every operator (maxLength, minLength, regex, minValue, maxValue, maxSize, mimeType).
 * This widget inspects the sibling `operator` value and adapts its rendering:
 *
 *  - `maxSize`  -> text plus a Bytes/KB/MB/GB unit selector. Valid sizes are stored
 *                  in bytes. Invalid text retains its unit for correction or export.
 *  - `mimeType` -> a text input backed by common suggestions and validated against the
 *                  IANA media type registry. Invalid values are retained for correction.
 *  - anything else -> a plain text input, preserving the previous default behavior for
 *                  string/number restrictions.
 */
@Component({
  selector: 'lfb-restrictions-value',
  imports: [FormsModule],
  template: `
    @if (isMaxSize) {
      <div class="restrictions-value-size">
        <input type="text" inputmode="decimal"
               name="{{name}}_size"
               [attr.id]="id"
               class="form-control form-control-sm restrictions-value-size__number"
               [attr.placeholder]="'Max size'"
               [class.invalid]="!!restrictionError"
               [attr.aria-invalid]="restrictionError ? 'true' : null"
               [attr.aria-describedby]="restrictionError ? formProperty.parent.canonicalPathNotation + '.err' : null"
               [disabled]="isValueDisabled"
               [ngModel]="sizeValue"
               [ngModelOptions]="{standalone: true}"
               (ngModelChange)="onSizeValueChange($event)"
               aria-label="Maximum size value">
        <select name="{{name}}_unit"
                class="form-select form-select-sm restrictions-value-size__unit"
                [disabled]="isValueDisabled"
                [ngModel]="sizeUnit"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="onSizeUnitChange($event)"
                aria-label="Maximum size unit">
          @for (unit of sizeUnits; track unit.value) {
            <option [ngValue]="unit.value">{{unit.label}}</option>
          }
        </select>
      </div>
    } @else {
      <input type="text"
             name="{{name}}"
             [attr.id]="id"
             class="form-control form-control-sm"
             [class.invalid]="!!restrictionError"
             [attr.placeholder]="schema.placeholder || null"
             [attr.list]="isMimeType ? id + '_mime' : null"
             [attr.aria-invalid]="restrictionError ? 'true' : null"
             [attr.aria-describedby]="restrictionError ? formProperty.parent.canonicalPathNotation + '.err' : null"
             [disabled]="isValueDisabled"
             [ngModel]="textValue"
             [ngModelOptions]="{standalone: true}"
             (ngModelChange)="onTextChange($event)">
      @if (isMimeType) {
        <datalist [attr.id]="id + '_mime'">
          @for (mime of mimeTypeSuggestions; track mime) {
            <option [value]="mime"></option>
          }
        </datalist>
      }
    }
  `,
  styles: [`
    .restrictions-value-size {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: 0;
      row-gap: 0.25rem;
      padding-right: 0.25rem;
    }
    .restrictions-value-size__number {
      min-width: 0;
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
    }
    .restrictions-value-size__number.invalid {
      /* Keep the error outline above the adjoining unit selector. */
      position: relative;
      z-index: 1;
    }
    .restrictions-value-size__unit {
      width: auto;
      margin-left: -1px;
      border-top-left-radius: 0;
      border-bottom-left-radius: 0;
    }
  `]
})
export class RestrictionsValueComponent extends LfbControlWidgetComponent implements OnInit {

  private fhirService = inject(FhirService);

  static readonly SIZE_UNITS: SizeUnit[] = [
    {value: 'B', label: 'Bytes', factor: 1},
    {value: 'KB', label: 'KB', factor: 1024},
    {value: 'MB', label: 'MB', factor: 1024 * 1024},
    {value: 'GB', label: 'GB', factor: 1024 * 1024 * 1024}
  ];

  // A short list of frequently used MIME types offered as datalist suggestions.
  static readonly MIME_TYPES: string[] = [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/tiff',
    'text/plain',
    'text/csv',
    'text/html',
    'application/json',
    'application/xml',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'audio/mpeg',
    'video/mp4',
    'application/dicom',
    'application/hl7-v3+xml'
  ];

  sizeUnits = RestrictionsValueComponent.SIZE_UNITS;
  mimeTypeSuggestions = RestrictionsValueComponent.MIME_TYPES;

  isMaxSize = false;
  isMimeType = false;
  sizeUnit = 'KB';
  sizeValue: string | number | null = null;
  textValue = '';
  maxSizeInvalid = false;
  mimeTypeInvalid = false;

  /**
   * Get the first restriction validation message associated with the value editor.
   * @returns Original message of the first matching restriction error, or null when the message is absent or empty.
   */
  get restrictionError(): string | null {
    return this.errors?.find(error => RestrictionValidationService.ERROR_CODES.includes(error.code))?.originalMessage || null;
  }

  // Guard to avoid re-syncing the UI from value changes that this widget itself made.
  private selfUpdating = false;

  // The operator currently applied to this row. Used to distinguish a genuine operator
  // switch from the initial assignment so a stale value can be cleared appropriately.
  private currentOperator: string;
  private dataType: string;

  /**
   * A restriction value has no meaning until the operator control commits one
   * of its type-filtered options. This also avoids treating the select element's
   * visually displayed first option as a real selection.
   * @returns True when the value editor must be disabled.
   */
  get isValueDisabled(): boolean {
    const invalidAttachmentOperator = this.dataType === 'attachment' &&
      !this.isMaxSize && !this.isMimeType;
    return !!this.schema.readOnly || !this.currentOperator || invalidAttachmentOperator;
  }

  /**
   * Initialize the operator-specific editor, subscribe to validation errors, and keep its
   * state synchronized with question type, operator, and form value changes.
   */
  ngOnInit(): void {
    super.ngOnInit();
    this.subscribeToErrors();

    const operatorProperty = this.formProperty.parent?.getProperty('operator');
    this.currentOperator = operatorProperty?.value;
    this.applyOperator(this.currentOperator);
    this.syncFromModel();

    const typeProperty = this.formProperty.root.getProperty('type');
    this.dataType = typeProperty?.value;
    if(typeProperty) {
      this.subscriptions.push(typeProperty.valueChanges.subscribe((type) => {
        this.dataType = type;
        this.widgetChangeDetector.markForCheck();
      }));
    }

    if (operatorProperty) {
      this.subscriptions.push(operatorProperty.valueChanges.subscribe((operator) => {
        const previousOperator = this.currentOperator;
        this.currentOperator = operator;
        this.applyOperator(operator);
        // The value's meaning differs per operator (a byte count for maxSize, free text
        // otherwise), so a value entered for the previous operator is not meaningful for
        // the new one. Clear it when the user switches operators. The `previousOperator`
        // guard skips the initial (undefined -> operator) assignment so values loaded
        // from an existing questionnaire are preserved.
        if (previousOperator && operator !== previousOperator) {
          this.clearOriginalField();
          this.setValueGuarded(null);
        }
        this.syncFromModel();
      }));
    }

    // Keep the UI in sync when the value changes externally (e.g. loading a questionnaire).
    this.subscriptions.push(this.formProperty.valueChanges.subscribe(() => {
      if (!this.selfUpdating) {
        this.syncFromModel();
      }
    }));
  }

  /**
   * Update the operator-related flags for the current row.
   * @param operator - The sibling `operator` value for this restriction row.
   */
  private applyOperator(operator: string): void {
    this.isMaxSize = operator === 'maxSize';
    this.isMimeType = operator === 'mimeType';
    if (!this.isMaxSize) {
      this.maxSizeInvalid = false;
    }
    if (!this.isMimeType) {
      this.mimeTypeInvalid = false;
    }
  }

  /**
   * Populate the local UI models from the current stored value.
   * For `maxSize`, display valid bytes in a friendly unit or restore invalid text and its unit.
   */
  private syncFromModel(): void {
    this.widgetChangeDetector.markForCheck();
    const value = this.formProperty.value;
    if (this.isMaxSize) {
      if (value === null || value === undefined || value === '') {
        this.sizeValue = null;
        this.maxSizeInvalid = false;
        // Keep the currently selected unit so the dropdown does not jump around.
      }
      else {
        this.maxSizeInvalid = !!RestrictionNumericUtil.issue('attachment', 'maxSize', value);
        if(this.maxSizeInvalid) {
          const original = RestrictionNumericUtil.splitSize(value);
          this.sizeValue = original.text;
          this.sizeUnit = original.unit;
          return;
        }
        const best = RestrictionsValueComponent.bytesToBestUnit(Number(value));
        this.sizeValue = best.value;
        this.sizeUnit = best.unit;
      }
    } else {
      this.textValue = value === null || value === undefined ? '' : `${value}`;
      if (this.isMimeType) {
        const normalizedValue = this.textValue.trim();
        this.mimeTypeInvalid = this.textValue !== '' &&
          !this.fhirService.isValidMimeType(this.textValue);
        // Loading an invalid value must not clear it or shift repeatable extension metadata.
        if (!this.formProperty.parent?.getProperty('__$valueField')?.value &&
          !this.formProperty.parent?.getProperty('__$valueType')?.value &&
          !this.mimeTypeInvalid && normalizedValue !== this.textValue) {
          this.textValue = normalizedValue;
          this.setValueGuarded(normalizedValue === '' ? null : normalizedValue);
        }
      }
    }
  }

  /**
   * Handle a change to the numeric size value (max size in the selected unit).
   * @param value - Numeric value entered by the user.
   */
  onSizeValueChange(value: string | number | null): void {
    this.sizeValue = value === null || value === undefined || value === '' ? null : value;
    this.commitSize();
  }

  /**
   * Handle a change to the size unit (Bytes/KB/MB/GB). The displayed number is kept and
   * the stored byte count is recomputed for the new unit.
   * @param unit - The selected unit code.
   */
  onSizeUnitChange(unit: string): void {
    this.sizeUnit = unit;
    this.commitSize();
  }

  /**
   * Convert the current size value + unit to bytes and store it on the form property.
   */
  private commitSize(): void {
    const byteString = RestrictionNumericUtil.sizeToStored(this.sizeValue === null ? '' : String(this.sizeValue), this.sizeUnit);
    this.maxSizeInvalid = !!RestrictionNumericUtil.issue('attachment', 'maxSize', byteString);
    this.clearOriginalField();
    this.setValueGuarded(byteString);
  }

  /**
   * Clear imported field/type markers together with an explicit value, unit, or operator edit.
   */
  private clearOriginalField(): void {
    for (const name of ['__$valueField', '__$valueType']) {
      const original = this.formProperty.parent?.getProperty(name);
      if(original?.value) original.setValue(null, true);
    }
  }

  /**
   * Handle a change to the plain text value (all non-maxSize operators). Valid MIME values
   * are trimmed; invalid text remains available for correction and acknowledged export.
   * @param value - Text entered by the user.
   */
  onTextChange(value: string): void {
    this.textValue = value ?? '';
    // An explicit edit corrects the value[x] field; unrelated changes retain the imported field.
    // The value commit below updates the row with both changes together.
    this.clearOriginalField();
    if (this.isMimeType) {
      const normalizedValue = this.textValue.trim();
      this.mimeTypeInvalid = this.textValue !== '' &&
        !this.fhirService.isValidMimeType(this.textValue);
      this.setValueGuarded(
        this.textValue === '' ? null : this.mimeTypeInvalid ? this.textValue : normalizedValue
      );
    } else {
      this.mimeTypeInvalid = false;
      this.setValueGuarded(this.textValue === '' ? null : this.textValue);
    }
  }

  /**
   * Set the form property value while suppressing the self-triggered value-change resync.
   * @param value - The value to store (bytes as string for maxSize, raw text otherwise).
   */
  private setValueGuarded(value: string | null): void {
    this.selfUpdating = true;
    this.formProperty.setValue(value, false);
    this.selfUpdating = false;
  }

  /**
   * Return the byte multiplier for a unit code.
   * @param unit - One of 'B' | 'KB' | 'MB' | 'GB'.
   * @returns The unit's byte multiplier, or 1 for an unknown unit.
   */
  static factorFor(unit: string): number {
    const found = RestrictionsValueComponent.SIZE_UNITS.find((u) => u.value === unit);
    return found ? found.factor : 1;
  }

  /**
   * Choose the largest unit that represents the given byte count exactly, so that a value
   * round-trips without loss. Falls back to Bytes when no larger unit divides evenly.
   * @param bytes - The size in bytes.
   * @returns The exact display value and its selected unit.
   */
  static bytesToBestUnit(bytes: number): {value: number, unit: string} {
    if (!bytes) {
      return {value: bytes, unit: 'B'};
    }
    for (let i = RestrictionsValueComponent.SIZE_UNITS.length - 1; i >= 0; i--) {
      const unit = RestrictionsValueComponent.SIZE_UNITS[i];
      if (bytes % unit.factor === 0) {
        return {value: bytes / unit.factor, unit: unit.value};
      }
    }
    return {value: bytes, unit: 'B'};
  }
}
