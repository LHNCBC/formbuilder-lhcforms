import {Component, inject, Input} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {EXTENSION_URL_MAX_SIZE} from '../../constants/constants';
import type {RestrictionImportDuplicate, RestrictionImportIssue, RestrictionImportValueFields} from '../../../services/restriction-import.service';

/** Review duplicate, unsupported, and invalid restrictions together before importing. */
@Component({
  selector: 'lfb-restriction-import-dlg',
  templateUrl: './restriction-import-dlg.component.html'
})
export class RestrictionImportDlgComponent {
  activeModal = inject(NgbActiveModal);
  @Input() issues: RestrictionImportIssue[] = [];
  @Input() hasNumericErrors = false;
  @Input() restoringDraft = false;

  /**
   * Check whether the import review includes duplicate restrictions.
   * @returns True when at least one issue identifies a duplicated restriction.
   */
  get hasDuplicates(): boolean { return this.issues.some(issue => !!issue.duplicate); }

  /**
   * Check whether the import review includes restrictions unsupported for their question types.
   * @returns True when at least one issue identifies an unsupported restriction.
   */
  get hasUnsupported(): boolean { return this.issues.some(issue => !!issue.unsupported); }

  /**
   * Check whether the import review includes extensions with multiple value[x] fields.
   * @returns True when at least one issue identifies conflicting value fields.
   */
  get hasMultipleValueFields(): boolean { return this.issues.some(issue => !!issue.valueFields); }

  /**
   * Check whether any import issue includes restriction validation messages.
   * @returns True when at least one issue has a validation message.
   */
  get hasValidationErrors(): boolean { return this.issues.some(issue => issue.messages.length > 0); }

  /**
   * Format the first occurrence of a duplicated restriction, using exact size units for attachment limits.
   * @param duplicate - Duplicate restriction identifying the item, extension URL, and value field to retain.
   * @returns Retained value as display text, companion metadata when no scalar exists, or "No value specified".
   */
  valueToKeep(duplicate: RestrictionImportDuplicate): string {
    const extension = duplicate.item.extension.find((entry) => entry.url === duplicate.url);
    const field = duplicate.valueField;
    const value = field ? extension[field] : undefined;
    if (value === undefined && extension[`_${field}`] !== undefined) {
      return `Metadata only: ${JSON.stringify(extension[`_${field}`])}`;
    }
    if (duplicate.url === EXTENSION_URL_MAX_SIZE && typeof value === 'number' && Number.isFinite(value)) {
      for (const unit of [{label: 'GB', factor: 1024 ** 3}, {label: 'MB', factor: 1024 ** 2}, {label: 'KB', factor: 1024}]) {
        if (value > 0 && value % unit.factor === 0) {
          return `${value / unit.factor} ${unit.label}`;
        }
      }
      return `${value} bytes`;
    }
    return value === undefined ? 'No value specified' : typeof value === 'object' ? JSON.stringify(value) : `${value}`;
  }

  /**
   * Describe the extension fields and values that will be retained or removed when the import continues.
   * @param conflict - Extension with multiple value fields identified during import review.
   * @param fields - Value field names to describe; an absent field uses its primitive metadata companion.
   * @returns Comma-separated field names and JSON-serialized values, or an empty string when no fields are supplied.
   */
  describeValueFields(conflict: RestrictionImportValueFields, fields: string[]): string {
    return fields.map(field => {
      const key = field in conflict.extension ? field : `_${field}`;
      return `${key}: ${JSON.stringify(conflict.extension[key])}`;
    }).join(', ');
  }
}
