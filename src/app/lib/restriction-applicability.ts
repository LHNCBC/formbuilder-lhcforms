import {EXTENSION_URL_ANSWER_EXPRESSION, EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIME_TYPE, EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_REGEX} from './constants/constants';

/** Share the answer-list visibility rule between validation and external serialization. */
export class RestrictionApplicability {
  private static readonly VALUE_EXTENSION_URLS = new Set([
    EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIN_LENGTH,
    EXTENSION_URL_REGEX, EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MIME_TYPE
  ]);

  /** Fixed answer lists keep the supported editor's restrictions inactive, including a missing constraint. */
  static isActive(item: any): boolean {
    if (!['integer', 'string', 'text'].includes(item?.type)) return true;
    const hasList = item.__$isAnswerList ?? Boolean(item.answerOption?.length || item.answerValueSet ||
      item.extension?.some(extension => extension?.url === EXTENSION_URL_ANSWER_EXPRESSION));
    return !hasList || item.answerConstraint === 'optionsOrType' || item.answerConstraint === 'optionsOrString';
  }

  /** Remove inactive value constraints from an output copy, retaining unrelated extensions and child items. */
  static omitInactive(questionnaire: any): void {
    const visit = (items: any[] = []) => items?.forEach(item => {
      if (!item || typeof item !== 'object') return;
      if (!this.isActive(item)) {
        delete item.maxLength;
        delete item._maxLength;
        if (item.extension) {
          item.extension = item.extension.filter(extension => !this.VALUE_EXTENSION_URLS.has(extension?.url));
          if (!item.extension.length) delete item.extension;
        }
      }
      visit(item.item);
    });
    visit(questionnaire?.item);
  }
}
