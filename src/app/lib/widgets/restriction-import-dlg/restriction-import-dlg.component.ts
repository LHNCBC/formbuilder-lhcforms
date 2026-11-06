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

  get hasDuplicates(): boolean { return this.issues.some(issue => !!issue.duplicate); }
  get hasUnsupported(): boolean { return this.issues.some(issue => !!issue.unsupported); }
  get hasMultipleValueFields(): boolean { return this.issues.some(issue => !!issue.valueFields); }
  get hasValidationErrors(): boolean { return this.issues.some(issue => issue.messages.length > 0); }

  /** Display the first imported value, using exact size units for attachment limits. */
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

  /** Show the exact fields and values affected by continuing the import. */
  describeValueFields(conflict: RestrictionImportValueFields, fields: string[]): string {
    return fields.map(field => {
      const key = field in conflict.extension ? field : `_${field}`;
      return `${key}: ${JSON.stringify(conflict.extension[key])}`;
    }).join(', ');
  }
}
