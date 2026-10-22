import {inject, Injectable} from '@angular/core';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import fhir from 'fhir/r4';
import copy from 'fast-copy';
import {firstValueFrom} from 'rxjs';
import {RestrictionNumericValue} from '../lib/restriction-numeric-value';
import {
  EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_REGEX
} from '../lib/constants/constants';
import {RestrictionImportDlgComponent} from '../lib/widgets/restriction-import-dlg/restriction-import-dlg.component';
import {RESTRICTION_LABELS, RESTRICTION_ORDER, RestrictionValidationService} from './restriction-validation.service';

const duplicateRestrictionNames: Record<string, string> = {
  [EXTENSION_URL_MAX_SIZE]: 'Maximum size',
  [EXTENSION_URL_MAX_VALUE]: 'Maximum value',
  [EXTENSION_URL_MIN_VALUE]: 'Minimum value',
  [EXTENSION_URL_MIN_LENGTH]: 'Minimum length',
  [EXTENSION_URL_REGEX]: 'Regex pattern'
};

export interface RestrictionImportDuplicate {
  item: fhir.QuestionnaireItem;
  name: string;
  url: string;
  count: number;
}

/** Combine findings per restriction; each invalid repeatable MIME occurrence has its own row. */
export interface RestrictionImportIssue {
  item: fhir.QuestionnaireItem;
  name: string;
  operator: string;
  duplicate?: RestrictionImportDuplicate;
  messages: string[];
}

/** Review all restriction issues before any imported item editor can change their values. */
@Injectable({providedIn: 'root'})
export class RestrictionImportService {
  private modalService = inject(NgbModal);
  private restrictionValidationService = inject(RestrictionValidationService);

  /**
   * Review duplicates and validation errors throughout a questionnaire, including nested items.
   * Continuing keeps the first occurrence of each singular restriction; all MIME values are preserved.
   * @param questionnaire - The incoming questionnaire; it is never modified.
   * @returns A resolved copy, or null when the import is canceled.
   */
  async resolve(questionnaire: fhir.Questionnaire): Promise<fhir.Questionnaire | null> {
    const resolved = copy(questionnaire);
    const duplicates: RestrictionImportDuplicate[] = [];
    const issues: RestrictionImportIssue[] = [];
    let hasNumericErrors = false;
    const visit = (items: fhir.QuestionnaireItem[] = []) => {
      items.forEach((item) => {
        const rows = new Map<string, RestrictionImportIssue>();
        const rowFor = (operator: string, rowIndex?: number): RestrictionImportIssue => {
          const key = operator === 'mimeType' ? `${operator}:${rowIndex}` : operator;
          if (!rows.has(key)) {
            rows.set(key, {item, name: RESTRICTION_LABELS[operator], operator, messages: []});
          }
          return rows.get(key);
        };
        Object.entries(duplicateRestrictionNames).forEach(([url, name]) => {
          const extensions = item.extension?.filter((extension) => extension.url === url) || [];
          if (extensions.length > 1) {
            const duplicate = {item, url, name, count: extensions.length};
            duplicates.push(duplicate);
            rowFor(url.slice(url.lastIndexOf('/') + 1)).duplicate = duplicate;
          }
        });
        // Read singular restrictions' first occurrences and every repeatable MIME value.
        const errors = this.restrictionValidationService.fieldErrors(item.type,
          this.restrictionValidationService.rowsInItem(item));
        errors.forEach(error => rowFor(error.operator, error.rowIndex).messages.push(error.message));
        hasNumericErrors ||= errors.some(error => error.code === RestrictionNumericValue.ERROR_CODE);
        issues.push(...Array.from(rows.values()).sort((a, b) =>
          RESTRICTION_ORDER.indexOf(a.operator) - RESTRICTION_ORDER.indexOf(b.operator)));
        visit(item.item);
      });
    };
    visit(resolved.item);
    if (issues.length) {
      const modal = this.modalService.open(RestrictionImportDlgComponent, {
        size: 'lg', scrollable: true, backdrop: 'static', ariaLabelledBy: 'restrictionImportTitle'
      });
      modal.componentInstance.issues = issues;
      modal.componentInstance.hasNumericErrors = hasNumericErrors;
      const hidden = firstValueFrom(modal.hidden);
      const continueImport = await modal.result.catch(() => false);
      await hidden;
      if (continueImport !== true) {
        return null;
      }
    }
    duplicates.forEach((duplicate) => {
      const firstIndex = duplicate.item.extension.findIndex((extension) => extension.url === duplicate.url);
      duplicate.item.extension = duplicate.item.extension.filter((extension, index) =>
        extension.url !== duplicate.url || index === firstIndex);
    });
    return resolved;
  }
}
