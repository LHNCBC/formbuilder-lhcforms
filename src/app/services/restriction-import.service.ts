import {inject, Injectable} from '@angular/core';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import fhir from 'fhir/r4';
import copy from 'fast-copy';
import {firstValueFrom} from 'rxjs';
import {RestrictionNumericUtil} from '../lib/restriction-numeric-util';
import {
  EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIME_TYPE,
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

const restrictionOperators: Record<string, string> = {
  [EXTENSION_URL_MAX_SIZE]: 'maxSize',
  [EXTENSION_URL_MAX_VALUE]: 'maxValue',
  [EXTENSION_URL_MIN_VALUE]: 'minValue',
  [EXTENSION_URL_MIN_LENGTH]: 'minLength',
  [EXTENSION_URL_REGEX]: 'regex',
  [EXTENSION_URL_MIME_TYPE]: 'mimeType'
};

/**
 * Check whether a restriction is unsupported by the current editor for attachment, string,
 * text, integer, or decimal questions, leaving other question types outside this support check.
 * @param type - FHIR Questionnaire item type whose supported restrictions should be checked.
 * @param operator - Restriction operator key, such as minValue, maxLength, regex, or mimeType.
 * @returns True when the restriction is unsupported for one of the checked question types, or false otherwise.
 */
function isUnsupported(type: string, operator: string): boolean {
  if (!['attachment', 'string', 'text', 'integer', 'decimal'].includes(type)) return false;
  return !RestrictionNumericUtil.isNumeric(type, operator) &&
    !(operator === 'regex' && ['string', 'text'].includes(type)) &&
    !(operator === 'mimeType' && type === 'attachment');
}

export interface RestrictionImportDuplicate {
  item: fhir.QuestionnaireItem;
  name: string;
  url: string;
  count: number;
  valueField: string;
}

/**
 * Resolve conflicting value fields only after the import review is accepted.
 */
export interface RestrictionImportValueFields {
  extension: fhir.Extension;
  keepField: string;
  removeFields: string[];
}

/**
 * Combine findings per restriction; each invalid repeatable MIME occurrence has its own row.
 */
export interface RestrictionImportIssue {
  item: fhir.QuestionnaireItem;
  name: string;
  operator: string;
  unsupported?: boolean;
  duplicate?: RestrictionImportDuplicate;
  valueFields?: RestrictionImportValueFields;
  messages: string[];
}

/**
 * Review all restriction issues before any imported item editor can change their values.
 */
@Injectable({providedIn: 'root'})
export class RestrictionImportService {
  private modalService = inject(NgbModal);
  private restrictionValidationService = inject(RestrictionValidationService);

  /**
   * Review duplicate, unsupported, and invalid restrictions throughout a questionnaire, including nested items.
   * Continuing removes unsupported restrictions and keeps the first supported singular restriction.
   * Multiple value fields are reduced to the expected field, or the first field if absent,
   * after review, including when restrictions are inactive. The retained value is preserved even
   * when invalid, including attachment MIME values. Inactive restrictions are not validated.
   * @param questionnaire - The incoming questionnaire; it is never modified.
   * @param mode - Import reviews all issues; restore reviews only unresolved competing value fields
   * and preserves saved editor input origin without repeating validation or other import cleanup.
   * @returns Promise resolving to a copy with accepted import cleanup applied, or null when the review is canceled or dismissed.
   */
  async resolve(questionnaire: fhir.Questionnaire, mode: 'import' | 'restore' = 'import'): Promise<fhir.Questionnaire | null> {
    const importing = mode === 'import';
    const resolved = copy(questionnaire);
    const duplicates: RestrictionImportDuplicate[] = [];
    const unsupported: {item: fhir.QuestionnaireItem; operator: string; url?: string}[] = [];
    const issues: RestrictionImportIssue[] = [];
    let hasNumericErrors = false;
    const visit = (items: fhir.QuestionnaireItem[] = []) => {
      items?.forEach((item) => {
        // External imports cannot claim an internal editor origin for numeric strings.
        if (importing) item.extension?.forEach(extension => {
          if (extension) delete extension[RestrictionNumericUtil.EDITOR_INPUT];
        });
        const rows = new Map<string, RestrictionImportIssue>();
        const rowFor = (operator: string, rowIndex?: number): RestrictionImportIssue => {
          const key = operator === 'mimeType' ? `${operator}:${rowIndex}` : operator;
          if (!rows.has(key)) {
            rows.set(key, {item, name: RESTRICTION_LABELS[operator], operator, messages: []});
          }
          return rows.get(key);
        };
        if (importing && ('maxLength' in item || '_maxLength' in item) && isUnsupported(item.type, 'maxLength')) {
          rowFor('maxLength').unsupported = true;
          unsupported.push({item, operator: 'maxLength'});
        }
        Object.entries(restrictionOperators).forEach(([url, operator]) => {
          if (importing && isUnsupported(item.type, operator) && item.extension?.some(extension => extension.url === url)) {
            rowFor(operator).unsupported = true;
            unsupported.push({item, operator, url});
          }
        });
        Object.entries(duplicateRestrictionNames).forEach(([url, name]) => {
          const operator = restrictionOperators[url];
          // Every unsupported occurrence will be removed, so no value is advertised as retained.
          if (!importing || isUnsupported(item.type, operator)) return;
          const extensions = item.extension?.filter((extension) => extension.url === url) || [];
          if (extensions.length > 1) {
            const valueField = RestrictionNumericUtil.valueField(extensions[0],
              RestrictionNumericUtil.expectedField(item.type, operator));
            const duplicate = {item, url, name, count: extensions.length, valueField};
            duplicates.push(duplicate);
            rowFor(operator).duplicate = duplicate;
          }
        });
        // Review competing choices even on inactive restrictions before the editor can remove them.
        let mimeOccurrence = 0;
        this.restrictionValidationService.rowsInItem(item, true).forEach((restriction, rowIndex) => {
          const url = Object.keys(restrictionOperators).find(url => restrictionOperators[url] === restriction.operator);
          if (!url) return;
          const occurrence = restriction.operator === 'mimeType' ? mimeOccurrence++ : 0;
          const extension = item.extension.filter(extension => extension.url === url)[occurrence];
          const fields = RestrictionNumericUtil.valueFields(extension);
          if (fields.length < 2) return;
          const keepField = RestrictionNumericUtil.valueField(extension,
            RestrictionNumericUtil.expectedField(item.type, restriction.operator));
          rowFor(restriction.operator, rowIndex).valueFields = {
            extension, keepField, removeFields: fields.filter(field => field !== keepField)
          };
        });
        const restrictionRows = this.restrictionValidationService.rowsInItem(item);
        const errors = importing ? this.restrictionValidationService.fieldErrors(item.type, restrictionRows) : [];
        errors.forEach(error => rowFor(error.operator, error.rowIndex).messages.push(error.message));
        hasNumericErrors ||= errors.some(error => error.code === RestrictionNumericUtil.ERROR_CODE);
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
      modal.componentInstance.restoringDraft = !importing;
      const hidden = firstValueFrom(modal.hidden);
      const continueImport = await modal.result.catch(() => false);
      await hidden;
      if (continueImport !== true) {
        return null;
      }
    }
    issues.forEach(({valueFields}) => {
      valueFields?.removeFields.forEach(field => {
        delete valueFields.extension[field];
        delete valueFields.extension[`_${field}`];
      });
    });
    unsupported.forEach(({item, operator, url}) => {
      if (operator === 'maxLength') {
        delete item.maxLength;
        delete item['_maxLength'];
      } else {
        item.extension = item.extension.filter(extension => extension.url !== url);
        if (!item.extension.length) delete item.extension;
      }
    });
    duplicates.forEach((duplicate) => {
      const firstIndex = duplicate.item.extension.findIndex((extension) => extension.url === duplicate.url);
      duplicate.item.extension = duplicate.item.extension.filter((extension, index) =>
        extension.url !== duplicate.url || index === firstIndex);
    });
    return resolved;
  }
}
