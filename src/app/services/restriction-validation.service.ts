import {Injectable} from '@angular/core';
import fhir from 'fhir/r4';
import {NumericRestrictionIssue, RestrictionNumericValue} from '../lib/restriction-numeric-value';

export interface RestrictionPairConflict {
  kind: 'pair';
  minimumOperator: string;
  maximumOperator: string;
  minimum: number;
  maximum: number;
  message: string;
}

export interface QuestionnaireRestrictionConflict extends RestrictionPairConflict {
  item: fhir.QuestionnaireItem;
}

export type QuestionnaireRestrictionIssue = QuestionnaireRestrictionConflict | (NumericRestrictionIssue & {item: fhir.QuestionnaireItem});

/** Validate numeric input and restriction pairs without changing the author's values. */
@Injectable({providedIn: 'root'})
export class RestrictionValidationService {
  static readonly ERROR_CODE = 'RESTRICTION_PAIR_CONFLICT';

  /** Only complete, finite numeric inputs participate in pair comparisons. */
  private numericValue(value: unknown, integer: boolean, length: boolean): number | null {
    const number = RestrictionNumericValue.parse(value, integer);
    return number !== null && (!length || number >= 0) ? number : null;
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
        conflicts.push({kind: 'pair', minimumOperator: pair.minimum, maximumOperator: pair.maximum, minimum, maximum,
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
    return this.findPairs(item.type, this.rowsInItem(item));
  }

  /** Read numeric values without coercion, before an item editor has been opened. */
  rowsInItem(item: fhir.QuestionnaireItem): {operator: string; value: unknown}[] {
    const rows = [{operator: 'maxLength', value: item.maxLength as unknown}];
    const seen = new Set<string>();
    item.extension?.forEach(extension => {
      const info = RestrictionNumericValue.extensionField(item.type, extension);
      if (info && !seen.has(info.operator)) {
        rows.push({operator: info.operator, value: extension[info.field]});
        seen.add(info.operator);
      }
    });
    return rows;
  }

  findNumeric(type: string, rows: {operator: string; value: unknown}[] = []): NumericRestrictionIssue[] {
    return (rows || []).map(row => RestrictionNumericValue.issue(type, row.operator, row.value)).filter(issue => !!issue);
  }

  /** Use the same field messages for row tooltips and the item's error summary. */
  fieldErrors(type: string, rows: {operator: string; value: unknown}[] = []): {operator: string; code: string; message: string}[] {
    const errors = this.findNumeric(type, rows).map(issue => ({operator: issue.operator, code: RestrictionNumericValue.ERROR_CODE, message: issue.message}));
    this.findPairs(type, rows).forEach(conflict => {
      [conflict.minimumOperator, conflict.maximumOperator].forEach(operator => errors.push({
        operator, code: RestrictionValidationService.ERROR_CODE, message: this.messageForOperator(conflict, operator)
      }));
    });
    return errors;
  }

  findAllInQuestionnaire(questionnaire: fhir.Questionnaire): QuestionnaireRestrictionIssue[] {
    const issues: QuestionnaireRestrictionIssue[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = []) => items.forEach(item => {
      const rows = this.rowsInItem(item);
      issues.push(...[...this.findPairs(item.type, rows), ...this.findNumeric(item.type, rows)].map(issue => ({...issue, item})));
      visit(item.item);
    });
    visit(questionnaire?.item);
    return issues;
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
