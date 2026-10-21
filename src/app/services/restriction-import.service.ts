import {inject, Injectable} from '@angular/core';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import fhir from 'fhir/r4';
import copy from 'fast-copy';
import {
  EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_REGEX
} from '../lib/constants/constants';
import {RestrictionImportDlgComponent} from '../lib/widgets/restriction-import-dlg/restriction-import-dlg.component';

const restrictionNames: Record<string, string> = {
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
}

/** Resolve duplicate restrictions before any imported item editor can discard them. */
@Injectable({providedIn: 'root'})
export class RestrictionImportService {
  private modalService = inject(NgbModal);

  /**
   * Warn about duplicate singular restrictions throughout a questionnaire, including nested items.
   * Continuing keeps the first occurrence of each; repeatable MIME restrictions are preserved.
   * @param questionnaire - The incoming questionnaire; it is never modified.
   * @returns A resolved copy, or null when the import is canceled.
   */
  async resolve(questionnaire: fhir.Questionnaire): Promise<fhir.Questionnaire | null> {
    const resolved = copy(questionnaire);
    const duplicates: RestrictionImportDuplicate[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = []) => {
      items.forEach((item) => {
        Object.entries(restrictionNames).forEach(([url, name]) => {
          const extensions = item.extension?.filter((extension) => extension.url === url) || [];
          if (extensions.length > 1) {
            duplicates.push({item, url, name});
          }
        });
        visit(item.item);
      });
    };
    visit(resolved.item);
    if (duplicates.length) {
      const modal = this.modalService.open(RestrictionImportDlgComponent, {
        size: 'lg', scrollable: true, backdrop: 'static', ariaLabelledBy: 'restrictionImportTitle'
      });
      modal.componentInstance.duplicates = duplicates;
      const continueImport = await modal.result.catch(() => false);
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
