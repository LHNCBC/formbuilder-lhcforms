import {Injectable} from '@angular/core';
import fhir from 'fhir/r4';
import {NumericRestrictionIssue, RestrictionNumericUtil, RestrictionRow} from '../lib/restriction-numeric-util';
import {isValidMimeType} from '../lib/mime-type-util';
import {EXTENSION_URL_MIME_TYPE, EXTENSION_URL_REGEX} from '../lib/constants/constants';
import {RestrictionApplicability} from '../lib/restriction-applicability';

export interface RestrictionRegexIssue {
  kind: 'regex';
  operator: 'regex';
  message: string;
}

export interface RestrictionMimeIssue {
  kind: 'mime';
  operator: 'mimeType';
  rowIndex: number;
  message: string;
}

export interface RestrictionDuplicateIssue {
  operator: string;
  rowIndex: number;
  message: string;
}

export interface RestrictionPairConflict {
  kind: 'pair';
  minimumOperator: string;
  maximumOperator: string;
  minimum: number;
  maximum: number;
  message: string;
}

export interface RestrictionValueLengthConflict {
  kind: 'valueLength';
  operators: string[];
  message: string;
}

export interface QuestionnaireRestrictionConflict extends RestrictionPairConflict {
  item: fhir.QuestionnaireItem;
}

export const RESTRICTION_LABELS: Readonly<Record<string, string>> = {
  maxSize: 'Maximum size',
  maxValue: 'Maximum value',
  minValue: 'Minimum value',
  maxLength: 'Maximum length',
  minLength: 'Minimum length',
  regex: 'Regex pattern',
  mimeType: 'Mime type'
};
export const RESTRICTION_ORDER = Object.keys(RESTRICTION_LABELS);

export type QuestionnaireRestrictionIssue = (
  ((RestrictionPairConflict | RestrictionValueLengthConflict) & {operator: string}) |
  NumericRestrictionIssue | RestrictionRegexIssue | RestrictionMimeIssue
) & {item: fhir.QuestionnaireItem; name: string};

/** Validate restriction input without changing the author's values. */
@Injectable({providedIn: 'root'})
export class RestrictionValidationService {
  static readonly ERROR_CODE = 'RESTRICTION_PAIR_CONFLICT';
  static readonly REGEX_ERROR_CODE = 'RESTRICTION_REGEX_INVALID';
  static readonly MIME_ERROR_CODE = 'RESTRICTION_MIME_INVALID';
  static readonly DUPLICATE_ERROR_CODE = 'RESTRICTION_DUPLICATE';
  static readonly ERROR_CODES = [RestrictionValidationService.ERROR_CODE, RestrictionNumericUtil.ERROR_CODE, RestrictionValidationService.REGEX_ERROR_CODE, RestrictionValidationService.MIME_ERROR_CODE, RestrictionValidationService.DUPLICATE_ERROR_CODE];

  /**
   * Flag each live editor row that repeats a supported singular restriction.
   * Imported extensions follow the separate first-occurrence import policy.
   * @param type - FHIR Questionnaire item type used to determine supported restrictions.
   * @param rows - Live restriction rows, including any duplicate or empty values.
   * @returns Duplicate messages with row indices so every affected field is marked.
   */
  findDuplicates(type: string, rows: RestrictionRow[] = []): RestrictionDuplicateIssue[] {
    const singularRows = (rows || []).map((row, rowIndex) => ({...row, rowIndex})).filter(row =>
      RestrictionNumericUtil.isNumeric(type, row.operator) ||
      (row.operator === 'regex' && ['string', 'text'].includes(type)));
    const counts = new Map<string, number>();
    singularRows.forEach(row => counts.set(row.operator, (counts.get(row.operator) || 0) + 1));
    return singularRows.filter(row => counts.get(row.operator) > 1).map(row => ({
      operator: row.operator, rowIndex: row.rowIndex,
      message: `${RESTRICTION_LABELS[row.operator]} can only be defined once. Remove the duplicate restriction.`
    }));
  }

  /** Only complete, finite numeric inputs participate in pair comparisons. */
  private numericValue(value: unknown, integer: boolean, length: boolean): number | null {
    const number = RestrictionNumericUtil.parse(value, integer);
    return number !== null && (!length || number >= 0) ? number : null;
  }

  /** Validate editable rows; a missing or malformed side is not a contradictory pair. */
  findPairs(type: string, restrictions: RestrictionRow[] = []): RestrictionPairConflict[] {
    const conflicts: RestrictionPairConflict[] = [];
    const numericType = type === 'integer' || type === 'decimal';
    const pairs = [];
    if (numericType) pairs.push({minimum: 'minValue', maximum: 'maxValue', name: 'value', length: false});
    if (numericType || type === 'string' || type === 'text') {
      pairs.push({minimum: 'minLength', maximum: 'maxLength', name: 'length', length: true});
    }
    pairs.forEach((pair) => {
      const integer = pair.length || type === 'integer';
      const minimumRow = restrictions?.find(row => row.operator === pair.minimum);
      const maximumRow = restrictions?.find(row => row.operator === pair.maximum);
      if ([minimumRow, maximumRow].some(row => row &&
        RestrictionNumericUtil.issue(type, row.operator, row.value, row.__$valueField, row.__$valueType))) return;
      const minimum = this.numericValue(minimumRow?.value, integer, pair.length);
      const maximum = this.numericValue(maximumRow?.value, integer, pair.length);
      if (minimum !== null && maximum !== null && minimum > maximum) {
        conflicts.push({kind: 'pair', minimumOperator: pair.minimum, maximumOperator: pair.maximum, minimum, maximum,
          message: `Minimum ${pair.name} must be less than or equal to maximum ${pair.name}.`});
      }
    });
    return conflicts;
  }

  /**
   * Find numeric ranges that cannot be entered within the maximum character length.
   * Leave malformed bounds and existing minimum/maximum pair conflicts to their own checks.
   * @param type - FHIR Questionnaire item type; only integer and decimal are checked.
   * @param rows - Restriction rows, using the first occurrence of each singular operator.
   * @returns Conflicts identifying the value bounds and length field that need correction.
   */
  findValueLength(type: string, rows: RestrictionRow[] = []): RestrictionValueLengthConflict[] {
    if (!['integer', 'decimal'].includes(type) || this.findPairs(type, rows).length) return [];
    const read = (operator: string): number | null => {
      const row = rows?.find(row => row.operator === operator);
      return !row || RestrictionNumericUtil.issue(type, operator, row.value, row.__$valueField, row.__$valueType) ? null
        : this.numericValue(row.value, operator === 'maxLength' || type === 'integer', operator === 'maxLength');
    };
    const length = read('maxLength');
    if (length === null) return [];
    const integer = type === 'integer';
    const lowest = integer ? RestrictionNumericUtil.INTEGER_MIN : -Number.MAX_VALUE;
    const highest = integer ? RestrictionNumericUtil.INTEGER_MAX : Number.MAX_VALUE;
    const minimum = read('minValue') ?? lowest;
    const maximum = read('maxValue') ?? highest;
    const fits = (lower: number, upper: number) => RestrictionNumericUtil.fitsLength(lower, upper, length, integer);
    if (fits(minimum, maximum)) return [];
    let operators: string[];
    let message: string;
    if (!fits(lowest, highest)) {
      operators = ['maxLength'];
      message = `Maximum length ${length} does not allow a numeric answer.`;
    } else if (!fits(minimum, highest)) {
      operators = ['minValue', 'maxLength'];
      message = `Minimum value ${minimum} cannot be entered within Maximum length ${length}.`;
    } else if (!fits(lowest, maximum)) {
      operators = ['maxValue', 'maxLength'];
      message = `Maximum value ${maximum} cannot be entered within Maximum length ${length}.`;
    } else {
      operators = ['minValue', 'maxValue', 'maxLength'];
      message = `No value between ${minimum} and ${maximum} can be entered within Maximum length ${length}.`;
    }
    return [{kind: 'valueLength', operators, message}];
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

  /** Read values without coercion, before an item editor has been opened. */
  rowsInItem(item: fhir.QuestionnaireItem): RestrictionRow[] {
    if (!RestrictionApplicability.isActive(item)) return [];
    const rows: RestrictionRow[] = [{operator: 'maxLength', value: item.maxLength as unknown}];
    const maxLengthType = RestrictionNumericUtil.importedNumericType(item.type, 'maxLength', item.maxLength);
    if (maxLengthType) rows[0].__$valueType = maxLengthType;
    const seen = new Set<string>();
    item.extension?.forEach(extension => {
      const mime = item.type === 'attachment' && extension.url === EXTENSION_URL_MIME_TYPE;
      const info = mime ? {operator: 'mimeType', field: 'valueCode'} : extension.url === EXTENSION_URL_REGEX && ['string', 'text'].includes(item.type)
        ? {operator: 'regex', field: 'valueString'} : RestrictionNumericUtil.extensionField(item.type, extension);
      if (info && (mime || !seen.has(info.operator))) {
        const field = RestrictionNumericUtil.valueField(extension, info.field);
        const row: RestrictionRow = {operator: info.operator, value: extension[field]};
        if (field !== RestrictionNumericUtil.expectedField(item.type, info.operator)) {
          row.__$valueField = field;
        }
        const valueType = RestrictionNumericUtil.isEditorInput(extension, field) ? undefined
          : RestrictionNumericUtil.importedNumericType(item.type, info.operator, extension[field]);
        if (valueType) row.__$valueType = valueType;
        // A present empty code is invalid imported data, unlike a cleared editor row.
        if (mime && extension[field] === '') row.__$valueType = 'string';
        rows.push(row);
        seen.add(info.operator);
      }
    });
    return rows;
  }

  findNumeric(type: string, rows: RestrictionRow[] = []): NumericRestrictionIssue[] {
    return (rows || []).map(row => RestrictionNumericUtil.issue(type, row.operator, row.value, row.__$valueField, row.__$valueType)).filter(issue => !!issue);
  }

  /** Match LHC-Forms' JavaScript pattern and optional /pattern/flags syntax; compile only. */
  findRegex(type: string, rows: RestrictionRow[] = []): RestrictionRegexIssue[] {
    if (!['string', 'text'].includes(type)) return [];
    const row = rows?.find(row => row.operator === 'regex');
    const mismatch = RestrictionNumericUtil.fieldMismatch(type, 'regex', row?.__$valueField);
    if (mismatch) return [{kind: 'regex', operator: 'regex', message: mismatch}];
    const value = row?.value;
    if (!row?.__$valueType && (value === null || value === undefined || value === '')) return [];
    const valueType = row?.__$valueType || typeof value;
    if (valueType !== 'string') {
      const description = {number: 'a number', boolean: 'a true/false value', object: 'an object or list'}[valueType]
        || 'a non-text value';
      return [{kind: 'regex', operator: 'regex', message:
        `Regex pattern must be text, but the imported value is ${description}. Re-enter the pattern to correct it.`}];
    }
    if (typeof value === 'string') {
      const lastSlash = value.lastIndexOf('/');
      const delimited = value.startsWith('/') && lastSlash > 0;
      try {
        new RegExp(delimited ? value.slice(1, lastSlash) : value, delimited ? value.slice(lastSlash + 1) : undefined);
        return [];
      } catch {
        // Retain the original pattern for correction or an acknowledged export.
      }
    }
    return [{kind: 'regex', operator: 'regex', message: 'Regex pattern is invalid.'}];
  }

  /** Check every repeatable MIME row, retaining its index so valid neighbors stay unmarked. */
  findMime(type: string, rows: RestrictionRow[] = []): RestrictionMimeIssue[] {
    if (type !== 'attachment') return [];
    return (rows || []).flatMap((row, rowIndex) => {
      const mismatch = RestrictionNumericUtil.fieldMismatch(type, 'mimeType', row.__$valueField);
      return row.operator === 'mimeType' && (mismatch || row.__$valueType || (row.value !== null && row.value !== undefined && row.value !== '' && !isValidMimeType(row.value)))
        ? [{kind: 'mime' as const, operator: 'mimeType' as const, rowIndex,
            message: mismatch || (row.__$valueType === 'string' && (row.value === null || row.value === undefined || row.value === '')
              ? 'MIME type cannot be empty.'
              : !row.__$valueType && typeof row.value === 'string' && !row.value.trim()
              ? 'MIME type cannot contain only whitespace.'
              : 'Enter a valid MIME type, such as application/pdf or image/png.')}] : [];
    });
  }

  /** Use the same field messages for row tooltips and the item's error summary. */
  fieldErrors(type: string, rows: RestrictionRow[] = []): {operator: string; code: string; message: string; rowIndex?: number}[] {
    const errors: {operator: string; code: string; message: string; rowIndex?: number}[] = this.findNumeric(type, rows).map(issue => ({operator: issue.operator, code: RestrictionNumericUtil.ERROR_CODE, message: issue.message}));
    errors.push(...this.findRegex(type, rows).map(issue => ({operator: issue.operator, code: RestrictionValidationService.REGEX_ERROR_CODE, message: issue.message})));
    errors.push(...this.findMime(type, rows).map(issue => ({operator: issue.operator,
      code: RestrictionValidationService.MIME_ERROR_CODE, message: issue.message, rowIndex: issue.rowIndex})));
    errors.push(...this.findDuplicates(type, rows).map(issue => ({...issue,
      code: RestrictionValidationService.DUPLICATE_ERROR_CODE})));
    this.findPairs(type, rows).forEach(conflict => {
      [conflict.minimumOperator, conflict.maximumOperator].forEach(operator => errors.push({
        operator, code: RestrictionValidationService.ERROR_CODE, message: this.messageForOperator(conflict, operator)
      }));
    });
    this.findValueLength(type, rows).forEach(conflict => {
      conflict.operators.forEach(operator => errors.push({operator, code: RestrictionValidationService.ERROR_CODE,
        message: conflict.message}));
    });
    return errors;
  }

  findAllInQuestionnaire(questionnaire: fhir.Questionnaire): QuestionnaireRestrictionIssue[] {
    const issues: QuestionnaireRestrictionIssue[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = []) => items?.forEach(item => {
      const rows = this.rowsInItem(item);
      const pairs = this.findPairs(item.type, rows).flatMap(conflict =>
        [conflict.minimumOperator, conflict.maximumOperator].map(operator => ({
          ...conflict, operator, message: this.messageForOperator(conflict, operator)
        })));
      const valueLengths = this.findValueLength(item.type, rows).flatMap(conflict =>
        conflict.operators.map(operator => ({...conflict, operator})));
      const itemIssues = [...pairs, ...valueLengths, ...this.findNumeric(item.type, rows), ...this.findRegex(item.type, rows), ...this.findMime(item.type, rows)]
        .map(issue => ({...issue, item, name: RESTRICTION_LABELS[issue.operator]}))
        .sort((a, b) => RESTRICTION_ORDER.indexOf(a.operator) - RESTRICTION_ORDER.indexOf(b.operator));
      issues.push(...itemIssues);
      visit(item.item);
    });
    visit(questionnaire?.item);
    return issues;
  }

  /** Scan every item, including questions that have never been opened in the editor. */
  findInQuestionnaire(questionnaire: fhir.Questionnaire): QuestionnaireRestrictionConflict[] {
    const conflicts: QuestionnaireRestrictionConflict[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = []) => items?.forEach(item => {
      conflicts.push(...this.findInItem(item).map(conflict => ({...conflict, item})));
      visit(item.item);
    });
    visit(questionnaire?.item);
    return conflicts;
  }
}
