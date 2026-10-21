import {Injectable} from '@angular/core';
import fhir from 'fhir/r4';
import {EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MIN_LENGTH} from '../lib/constants/constants';

export interface RestrictionPairConflict {
  minimumOperator: string;
  maximumOperator: string;
  minimum: number;
  maximum: number;
  message: string;
}

export interface QuestionnaireRestrictionConflict extends RestrictionPairConflict {
  item: fhir.QuestionnaireItem;
}

/** Compare restriction pairs without changing either of the author's values. */
@Injectable({providedIn: 'root'})
export class RestrictionValidationService {
  static readonly ERROR_CODE = 'RESTRICTION_PAIR_CONFLICT';

  /** Only complete, finite numeric inputs participate in pair comparisons. */
  private numericValue(value: unknown, integer: boolean, length: boolean): number | null {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const text = String(value);
    const pattern = integer ? /^-?(0|[1-9][0-9]*)$/ : /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
    if (!pattern.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) && (!integer || Number.isSafeInteger(number)) && (!length || number >= 0)
      ? number : null;
  }

  /** Validate editable rows; a missing or malformed side is not a contradictory pair. */
  findPairs(type: string, restrictions: {operator: string; value: unknown}[] = []): RestrictionPairConflict[] {
    const conflicts: RestrictionPairConflict[] = [];
    const numericType = type === 'integer' || type === 'decimal';
    const pairs = [];
    if (numericType) pairs.push({minimum: 'minValue', maximum: 'maxValue', name: 'value', length: false});
    if (numericType || type === 'string' || type === 'text') {
      pairs.push({minimum: 'minLength', maximum: 'maxLength', name: 'length', length: true});
    }
    pairs.forEach((pair) => {
      const integer = pair.length || type === 'integer';
      const minimum = this.numericValue(restrictions?.find(row => row.operator === pair.minimum)?.value, integer, pair.length);
      const maximum = this.numericValue(restrictions?.find(row => row.operator === pair.maximum)?.value, integer, pair.length);
      if (minimum !== null && maximum !== null && minimum > maximum) {
        conflicts.push({minimumOperator: pair.minimum, maximumOperator: pair.maximum, minimum, maximum,
          message: `Minimum ${pair.name} must be less than or equal to maximum ${pair.name}.`});
      }
    });
    return conflicts;
  }

  /** Describe the correction relative to the field carrying the error. */
  messageForOperator(conflict: RestrictionPairConflict, operator: string): string {
    if (operator === conflict.maximumOperator) {
      const name = operator === 'maxLength' ? 'length' : 'value';
      return `Maximum ${name} must be greater than or equal to minimum ${name}.`;
    }
    return conflict.message;
  }

  /** Read the first singular restriction, matching the duplicate-import policy. */
  findInItem(item: fhir.QuestionnaireItem): RestrictionPairConflict[] {
    const valueField = item.type === 'decimal' ? 'valueDecimal' : 'valueInteger';
    return this.findPairs(item.type, [
      {operator: 'maxLength', value: item.maxLength},
      {operator: 'minLength', value: item.extension?.find(ext => ext.url === EXTENSION_URL_MIN_LENGTH)?.valueInteger},
      {operator: 'minValue', value: item.extension?.find(ext => ext.url === EXTENSION_URL_MIN_VALUE)?.[valueField]},
      {operator: 'maxValue', value: item.extension?.find(ext => ext.url === EXTENSION_URL_MAX_VALUE)?.[valueField]}
    ]);
  }

  /** Scan every item, including questions that have never been opened in the editor. */
  findInQuestionnaire(questionnaire: fhir.Questionnaire): QuestionnaireRestrictionConflict[] {
    const conflicts: QuestionnaireRestrictionConflict[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = []) => items.forEach(item => {
      conflicts.push(...this.findInItem(item).map(conflict => ({...conflict, item})));
      visit(item.item);
    });
    visit(questionnaire?.item);
    return conflicts;
  }
}
