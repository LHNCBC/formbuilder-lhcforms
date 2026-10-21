import {Component, inject, Input} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {EXTENSION_URL_MAX_SIZE} from '../../constants/constants';
import type {RestrictionImportDuplicate} from '../../../services/restriction-import.service';

/** List affected questions before duplicate restrictions are removed on import. */
@Component({
  selector: 'lfb-restriction-import-dlg',
  templateUrl: './restriction-import-dlg.component.html'
})
export class RestrictionImportDlgComponent {
  activeModal = inject(NgbActiveModal);
  @Input() duplicates: RestrictionImportDuplicate[] = [];

  /** Display the first imported value, using exact size units for attachment limits. */
  valueToKeep(duplicate: RestrictionImportDuplicate): string {
    const extension = duplicate.item.extension.find((entry) => entry.url === duplicate.url);
    const field = extension && Object.keys(extension).find((key) => key.startsWith('value'));
    const value = field ? extension[field] : undefined;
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
}
