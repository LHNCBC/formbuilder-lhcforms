import fhir from 'fhir/r4';
import copy from 'fast-copy';
import {EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIME_TYPE, EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE} from './constants/constants';

export interface RestrictionRow {
  operator: string;
  value: unknown;
  /** Original numeric field retained until this restriction is explicitly edited. */
  __$valueField?: string;
}

export interface NumericRestrictionIssue {
  kind: 'numeric';
  operator: string;
  name: string;
  value: unknown;
  message: string;
}

/** Strict numeric conversion and lossless handling of invalid restriction input. */
export class RestrictionNumericValue {
  static readonly ERROR_CODE = 'RESTRICTION_NUMBER_INVALID';
  static readonly INTEGER_MIN = -2147483648;
  static readonly INTEGER_MAX = 2147483647;
  static readonly SIZE_MAX = Number.MAX_SAFE_INTEGER;
  static readonly NAMES = {
    maxLength: 'Maximum length', minLength: 'Minimum length',
    maxValue: 'Maximum value', minValue: 'Minimum value', maxSize: 'Maximum size'
  };
  static readonly SIZE_FACTORS = {B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3};
  private static readonly INTEGER_PATTERN = /^[+-]?[0-9]+$/;
  private static readonly DECIMAL_PATTERN = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,9})?$/;

  static isNumeric(type: string, operator: string): boolean {
    if (operator === 'maxSize') return type === 'attachment';
    if (operator === 'minLength' || operator === 'maxLength') return ['string', 'text', 'integer', 'decimal'].includes(type);
    return ['minValue', 'maxValue'].includes(operator) && ['integer', 'decimal'].includes(type);
  }

  /** Compare decimal spellings without expanding an exponent or discarding significant digits. */
  private static normalizedDecimal(text: string): string {
    const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
    if (!match) return '';
    let digits = (match[2] + (match[3] || '')).replace(/^0+/, '');
    if (!digits) return '0';
    const trailing = digits.length - digits.replace(/0+$/, '').length;
    digits = digits.slice(0, digits.length - trailing);
    return `${match[1] === '-' ? '-' : ''}${digits}e${Number(match[4] || 0) - (match[3]?.length || 0) + trailing}`;
  }

  /** Return a number only when the entire input can be represented without changing its value. */
  static parse(value: unknown, integer: boolean): number | null {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const text = String(value);
    const pattern = integer ? this.INTEGER_PATTERN : this.DECIMAL_PATTERN;
    if (!pattern.test(text)) return null;
    const number = Number(text);
    if (!Number.isFinite(number)) return null;
    if (integer) return Number.isInteger(number) && number >= this.INTEGER_MIN && number <= this.INTEGER_MAX ? number : null;
    return this.normalizedDecimal(text) === this.normalizedDecimal(String(number)) ? number : null;
  }

  /** Empty fields mean removal; whitespace and other malformed input remain errors. */
  static issue(type: string, operator: string, value: unknown, valueField?: string): NumericRestrictionIssue | null {
    if (!this.isNumeric(type, operator) || value === null || value === undefined || value === '') return null;
    const name = this.NAMES[operator];
    if (['minValue', 'maxValue'].includes(operator) && valueField && valueField !== this.expectedField(type, operator)) {
      const sourceType = valueField === 'valueInteger' ? 'integer' : 'decimal';
      return {kind: 'numeric', operator, name, value,
        message: `${name} uses ${sourceType}, but this question requires ${type}.`};
    }
    const length = operator === 'minLength' || operator === 'maxLength';
    const integer = length || type === 'integer';
    const number = this.parse(value, integer);
    if (operator === 'maxSize') {
      if (number !== null && number >= 0 && number <= this.SIZE_MAX) return null;
    } else if (length) {
      if (number !== null && number >= 0) return null;
    } else if (integer) {
      if (number !== null) return null;
    } else {
      if (number !== null) return null;
    }
    const message = `${name} ${this.invalidReason(operator, value, integer, length)}.`;
    return {kind: 'numeric', operator, name, value, message};
  }

  /** Give one concise correction, shared by the dialog, item summary, and field tooltip. */
  private static invalidReason(operator: string, value: unknown, integer: boolean, length: boolean): string {
    const size = operator === 'maxSize' ? this.splitSize(value) : null;
    const text = size ? size.text : String(value);
    if (!text.trim()) return 'cannot be empty';
    if (/\s/.test(text)) return 'cannot contain spaces';
    if (text.includes(',')) return 'must be entered without commas';
    if (/^[+-]?0x[0-9a-f]+$/i.test(text)) return 'does not support hexadecimal notation';
    if (/^[+-]?(Infinity|NaN)$/.test(text)) return 'must be a finite number';
    if (!this.DECIMAL_PATTERN.test(text)) return 'must be numeric';
    const number = Number(text);
    if (!Number.isFinite(number)) return 'must be a finite number';
    if ((length || size) && number < 0) return 'cannot be negative';
    if ((integer && (number < this.INTEGER_MIN || number > this.INTEGER_MAX)) ||
        (size && number * this.SIZE_FACTORS[size.unit] > this.SIZE_MAX)) return 'is outside the supported range';
    if (integer && /e/i.test(text)) return 'must be entered without exponent notation';
    if (integer && !this.INTEGER_PATTERN.test(text)) return 'must be a whole number';
    if (size && this.parse(text, false) !== null) return 'must be numeric';
    return 'exceeds the supported precision';
  }

  static serialize(type: string, operator: string, value: unknown): any {
    if (value === '' || value === undefined || value === null) return null;
    return this.issue(type, operator, value) ? value : Number(value);
  }

  /** Invalid size strings include the selected unit; valid sizes continue to be stored in bytes. */
  static sizeToStored(text: string, unit: string): string | null {
    if (text === '') return null;
    const number = this.parse(text, false);
    const bytes = number === null ? NaN : number * this.SIZE_FACTORS[unit];
    if (number !== null && number >= 0 && Number.isFinite(bytes) && bytes <= this.SIZE_MAX) {
      return String(Math.round(bytes));
    }
    return `${text} ${unit}`;
  }

  static splitSize(value: unknown): {text: string; unit: string} {
    const text = String(value);
    const match = /^([\s\S]*) (B|KB|MB|GB)$/.exec(text);
    return match ? {text: match[1], unit: match[2]} : {text, unit: 'B'};
  }

  static expectedField(type: string, operator: string): string {
    return operator === 'minLength' || type === 'integer' ? 'valueInteger' : 'valueDecimal';
  }

  static extensionField(type: string, extension: fhir.Extension): {operator: string; field: string} | null {
    const operator = {
      [EXTENSION_URL_MIN_LENGTH]: 'minLength', [EXTENSION_URL_MIN_VALUE]: 'minValue',
      [EXTENSION_URL_MAX_VALUE]: 'maxValue', [EXTENSION_URL_MAX_SIZE]: 'maxSize'
    }[extension.url];
    if (!this.isNumeric(type, operator)) return null;
    let field = this.expectedField(type, operator);
    const alternate = field === 'valueInteger' ? 'valueDecimal' : 'valueInteger';
    if (['minValue', 'maxValue'].includes(operator) && !(field in extension) && alternate in extension) field = alternate;
    return {operator, field};
  }

  /** Protect invalid numbers and whitespace MIME values during cleanup and version conversion. */
  static preserve<T extends fhir.Questionnaire>(source: T, operation: (safe: T) => T): T {
    const safe = copy(source);
    const retained: {path: number[]; maxLength?: unknown; extensions: {url: string; occurrence: number; field: string; value: unknown}[]}[] = [];
    const visit = (items: fhir.QuestionnaireItem[] = [], path: number[] = []) => items.forEach((item, index) => {
      const itemPath = [...path, index];
      const entry: typeof retained[number] = {path: itemPath, extensions: []};
      if (this.issue(item.type, 'maxLength', item.maxLength)) {
        entry.maxLength = item.maxLength;
        item.maxLength = 0;
      }
      const occurrences = new Map<string, number>();
      item.extension?.forEach(extension => {
        const occurrence = occurrences.get(extension.url) || 0;
        occurrences.set(extension.url, occurrence + 1);
        // A non-empty MIME value made only of whitespace is invalid text to retain.
        // Use a valid code temporarily so cleanup and converters keep its container and metadata.
        if (item.type === 'attachment' && extension.url === EXTENSION_URL_MIME_TYPE &&
          typeof extension.valueCode === 'string' && extension.valueCode !== '' && !extension.valueCode.trim()) {
          entry.extensions.push({url: extension.url, occurrence, field: 'valueCode', value: extension.valueCode});
          extension.valueCode = 'application/octet-stream';
          return;
        }
        const info = this.extensionField(item.type, extension);
        if (info && this.issue(item.type, info.operator, extension[info.field], info.field)) {
          entry.extensions.push({url: extension.url, occurrence, field: info.field, value: extension[info.field]});
          // A valid placeholder keeps the extension and its metadata in the normal cleanup path.
          delete extension[info.field];
          extension[this.expectedField(item.type, info.operator)] = 0;
        }
      });
      if ('maxLength' in entry || entry.extensions.length) retained.push(entry);
      visit(item.item, itemPath);
    });
    visit(safe?.item);
    const result = operation(safe);
    retained.forEach(entry => {
      let items = result.item;
      let item: fhir.QuestionnaireItem;
      entry.path.forEach(index => {item = items?.[index]; items = item?.item;});
      if (!item) return;
      if ('maxLength' in entry) item.maxLength = entry.maxLength as any;
      entry.extensions.forEach(saved => {
        const extension = item.extension?.filter(candidate => candidate.url === saved.url)[saved.occurrence];
        if (extension) {
          Object.keys(extension).filter(key => /^value[A-Z]/.test(key)).forEach(key => delete extension[key]);
          extension[saved.field] = saved.value;
        }
      });
    });
    return result;
  }
}
