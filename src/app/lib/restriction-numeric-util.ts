import fhir from 'fhir/r4';
import copy from 'fast-copy';
import {ExtensionValueUtil} from './extension-value-util';
import {EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIME_TYPE, EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_REGEX} from './constants/constants';

export interface RestrictionRow {
  operator: string;
  value: unknown;
  /** Original value field retained until this restriction is explicitly edited. */
  __$valueField?: string;
  /** Original JSON type retained for invalid imported values, until explicitly edited. */
  __$valueType?: string;
}

export interface NumericRestrictionIssue {
  kind: 'numeric';
  operator: string;
  name: string;
  value: unknown;
  message: string;
}

/** Strict numeric conversion and lossless handling of invalid restriction input. */
export class RestrictionNumericUtil {
  static readonly ERROR_CODE = 'RESTRICTION_NUMBER_INVALID';
  static readonly EDITOR_INPUT = '__$numericInput';
  static readonly INTEGER_MIN = -2147483648;
  static readonly INTEGER_MAX = 2147483647;
  static readonly SIZE_MAX = Number.MAX_SAFE_INTEGER;
  static readonly NAMES = {
    maxLength: 'Maximum length', minLength: 'Minimum length',
    maxValue: 'Maximum value', minValue: 'Minimum value', maxSize: 'Maximum size',
    regex: 'Regex pattern', mimeType: 'MIME type'
  };
  static readonly SIZE_FACTORS = {B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3};
  private static readonly INTEGER_PATTERN = /^[+-]?[0-9]+$/;
  private static readonly DECIMAL_PATTERN = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,9})?$/;

  /**
   * Check whether the restriction operator requires a numeric value for the given item type.
   * Supports maxSize for attachments, minLength/maxLength for string, text, integer, and
   * decimal items, and minValue/maxValue for integer and decimal items.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Restriction operator to check.
   * @returns True if the operator is a supported numeric restriction for the item type; otherwise, false.
   */
  static isNumeric(type: string, operator: string): boolean {
    if (operator === 'maxSize') return type === 'attachment';
    if (operator === 'minLength' || operator === 'maxLength') return ['string', 'text', 'integer', 'decimal'].includes(type);
    return ['minValue', 'maxValue'].includes(operator) && ['integer', 'decimal'].includes(type);
  }

  /**
   * Mark a present imported numeric value whose JSON type is not number.
   * Textbox strings have no marker, so they can still be parsed when explicitly edited.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Restriction operator.
   * @param value - Original value from the questionnaire.
   * @returns The original JSON type when invalid, otherwise undefined.
   */
  static importedNumericType(type: string, operator: string, value: unknown): string | undefined {
    return this.isNumeric(type, operator) && value !== null && value !== undefined &&
      typeof value !== 'number' ? typeof value : undefined;
  }

  /**
   * Recognize saved editor-origin text only while it matches the current numeric bound.
   * @param extension - Restriction extension containing the bound and any saved input-origin marker.
   * @param field - Value field to inspect, which must be valueInteger or valueDecimal for a matching bound.
   * @returns True when a minimum or maximum value extension contains nonempty text matching its input-origin marker.
   */
  static isEditorInput(extension: fhir.Extension, field: string): boolean {
    return [EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MAX_VALUE].includes(extension.url) &&
      ['valueInteger', 'valueDecimal'].includes(field) && typeof extension[field] === 'string' &&
      extension[field] !== '' && extension[this.EDITOR_INPUT] === extension[field];
  }

  /**
   * Keep the origin of invalid bound text across editor resets and clear the marker after correction.
   * @param extension - Restriction extension whose input-origin marker is updated in place.
   * @param field - Value field containing the current numeric bound.
   * @param editorInput - Whether the value came from the editor; false removes any existing marker.
   * @returns True when the marker is added, changed, or removed, or false when it already matches the required state.
   */
  static updateEditorInput(extension: fhir.Extension, field: string, editorInput: boolean): boolean {
    const value = editorInput && [EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MAX_VALUE].includes(extension.url) &&
      ['valueInteger', 'valueDecimal'].includes(field) && typeof extension[field] === 'string' && extension[field] !== ''
      ? extension[field] : undefined;
    if (extension[this.EDITOR_INPUT] === value) return false;
    if (value === undefined) delete extension[this.EDITOR_INPUT];
    else extension[this.EDITOR_INPUT] = value;
    return true;
  }

  /**
   * Normalize decimal text for comparison without expanding exponents or discarding significant digits.
   * Remove leading and trailing zeros, adjusting the exponent to preserve the value.
   * @param text - Decimal text to normalize.
   * @returns Signed significant digits followed by an exponent, '0' for zero,
   * or an empty string if the text does not match the decimal pattern.
   */
  private static normalizedDecimal(text: string): string {
    const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
    if (!match) return '';
    let digits = (match[2] + (match[3] || '')).replace(/^0+/, '');
    if (!digits) return '0';
    const trailing = digits.length - digits.replace(/0+$/, '').length;
    digits = digits.slice(0, digits.length - trailing);
    return `${match[1] === '-' ? '-' : ''}${digits}e${Number(match[4] || 0) - (match[3]?.length || 0) + trailing}`;
  }

  /**
   * Parse an entire numeric string or number, rejecting nonfinite values and precision loss.
   * Integer mode requires whole-number notation within the signed 32-bit range;
   * decimal mode also accepts fractional and exponent notation.
   * @param value - Input to parse; only numbers and strings are accepted.
   * @param integer - Whether to enforce integer notation and the signed 32-bit range.
   * @returns Parsed number, or null if the syntax, range, or precision is unsupported.
   */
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

  /**
   * Check whether a finite numeric answer in an inclusive range can fit a character limit.
   * Count signs and decimal points, allowing leading-dot decimals and exponent notation as
   * LHC-Forms does. Minimum length needs no extra check because leading zeros can pad an answer.
   * @param minimum - Inclusive lower bound, within the supported numeric range.
   * @param maximum - Inclusive upper bound, within the supported numeric range.
   * @param maxLength - Maximum number of input characters.
   * @param integer - Whether answers must use integer notation.
   * @returns True if at least one numeric answer in the range fits the character limit.
   */
  static fitsLength(minimum: number, maximum: number, maxLength: number, integer: boolean): boolean {
    if (maxLength < 1 || minimum > maximum) return false;
    if (minimum <= 0 && maximum >= 0) return true;
    // Reflect negative ranges so the search uses positive magnitudes; reserve the minus sign.
    if (maximum < 0) return this.fitsLength(-maximum, -minimum, maxLength - 1, integer);
    if (integer) return Math.ceil(minimum) <= maximum && String(Math.ceil(minimum)).length <= maxLength;

    // A later integer or power of ten can have a shorter spelling than the lower bound.
    const whole = Math.ceil(minimum);
    if (whole <= maximum && String(whole).length <= maxLength) return true;
    const lowerExponent = Number(minimum.toExponential().split('e')[1]);
    for (let exponent = lowerExponent + 1; exponent <= 308; exponent++) {
      if (Number(`1e${exponent}`) > maximum) break;
      const fixedLength = exponent >= 0 ? exponent + 1 : 1 - exponent;
      if (Math.min(fixedLength, 2 + String(exponent).length) <= maxLength) return true;
    }

    // At each precision, the first coefficient in the range is near the rounded lower bound.
    // Include both neighbors to account for rounding and transitions across powers of ten.
    // Seventeen significant digits suffice to represent any finite JavaScript number.
    for (let precision = 1; precision <= 17; precision++) {
      const [mantissa, exponent] = minimum.toExponential(precision - 1).split('e');
      const rounded = BigInt(mantissa.replace('.', ''));
      const scale = Number(exponent) - precision + 1;
      for (const coefficient of [rounded - 1n, rounded, rounded + 1n]) {
        if (coefficient <= 0n) continue;
        const value = Number(`${coefficient}e${scale}`);
        if (!Number.isFinite(value) || value < minimum || value > maximum) continue;
        const rawDigits = String(coefficient);
        const digits = rawDigits.replace(/0+$/, '');
        const power = scale + rawDigits.length - digits.length;
        const fixedLength = power >= 0 ? digits.length + power
          : digits.length + power > 0 ? digits.length + 1 : 1 - power;
        const exponentLength = power === 0 ? digits.length : digits.length + 1 + String(power).length;
        if (Math.min(fixedLength, exponentLength) <= maxLength) return true;
      }
    }
    return false;
  }

  /**
   * Validate a numeric restriction's storage field, syntax, range, and precision.
   * After checking the storage field, treat null, undefined, and unmarked empty strings as removal.
   * Imported non-numeric values retain their type marker until explicitly edited,
   * including arrays whose textbox representation is empty.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Restriction operator to validate.
   * @param value - Restriction value to validate.
   * @param valueField - Optional imported FHIR value field name to check for a storage-type mismatch.
   * @param valueType - Optional original JSON type, distinguishing imported values from textbox text.
   * @returns Numeric restriction issue, or null if the restriction is valid, empty with
   * no storage-type mismatch, or not a supported numeric restriction for the item type.
   */
  static issue(type: string, operator: string, value: unknown, valueField?: string, valueType?: string): NumericRestrictionIssue | null {
    if (!this.isNumeric(type, operator)) return null;
    const name = this.NAMES[operator];
    const mismatch = this.fieldMismatch(type, operator, valueField);
    if (mismatch) return {kind: 'numeric', operator, name, value, message: mismatch};
    // Schema-form can omit the empty display string from an emitted row. Its imported
    // type marker still distinguishes that row from a deliberately cleared textbox.
    const empty = value === null || value === undefined || value === '';
    const importedEmptyValue = empty && !!valueType && valueType !== 'number';
    if (empty && !importedEmptyValue) return null;
    const length = operator === 'minLength' || operator === 'maxLength';
    const integer = length || type === 'integer';
    const number = this.parse(value, integer);
    const valid = number !== null && (!(length || operator === 'maxSize') || number >= 0) &&
      (operator !== 'maxSize' || number <= this.SIZE_MAX);
    if (valid || importedEmptyValue) {
      if (valueType && valueType !== 'number') {
        const description = {string: 'text', boolean: 'a true/false value', object: 'an object or list'}[valueType]
          || 'a non-numeric value';
        return {kind: 'numeric', operator, name, value, message:
          `${name} must be a JSON number, but the imported value is ${description}. Re-enter the value to correct it.`};
      }
      return null;
    }
    const message = `${name} ${this.invalidReason(operator, value, integer, length)}.`;
    return {kind: 'numeric', operator, name, value, message};
  }

  /**
   * Describe why an invalid numeric restriction value was rejected, choosing the first matching reason.
   * For maxSize, inspect the numeric text and account for the stored unit when checking the range.
   * @param operator - Restriction operator associated with the invalid value.
   * @param value - Invalid restriction value to describe.
   * @param integer - Whether integer notation and the signed 32-bit range are required.
   * @param length - Whether the restriction is a length that must be nonnegative.
   * @returns Reason phrase to append to the restriction's display name.
   */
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

  /**
   * Convert a numeric restriction value for storage while retaining invalid input for correction.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Numeric restriction operator associated with the value.
   * @param value - Restriction input to serialize.
   * @returns Null for an empty string, undefined, or null; the original input if numeric
   * validation reports an issue; otherwise, the result of converting the input with Number.
   */
  static serialize(type: string, operator: string, value: unknown): any {
    if (value === '' || value === undefined || value === null) return null;
    return this.issue(type, operator, value) ? value : Number(value);
  }

  /**
   * Convert a valid nonnegative size to rounded bytes, retaining invalid input with its selected unit.
   * @param text - Numeric size input before applying the unit.
   * @param unit - Selected size unit: B, KB, MB, or GB, using powers of 1024.
   * @returns Byte count as a string when valid and within SIZE_MAX, null for empty input,
   * or the original text followed by a space and the unit when invalid.
   */
  static sizeToStored(text: string, unit: string): string | null {
    if (text === '') return null;
    const number = this.parse(text, false);
    const bytes = number === null ? NaN : number * this.SIZE_FACTORS[unit];
    if (number !== null && number >= 0 && Number.isFinite(bytes) && bytes <= this.SIZE_MAX) {
      return String(Math.round(bytes));
    }
    return `${text} ${unit}`;
  }

  /**
   * Split a stored size into text and a recognized trailing unit without parsing the numeric text.
   * @param value - Stored size value, converted to a string before splitting.
   * @returns Text and unit when the string ends with a space followed by B, KB, MB, or GB;
   * otherwise, the entire string as text with B as the default unit.
   */
  static splitSize(value: unknown): {text: string; unit: string} {
    const text = String(value);
    const match = /^([\s\S]*) (B|KB|MB|GB)$/.exec(text);
    return match ? {text: match[1], unit: match[2]} : {text, unit: 'B'};
  }

  /**
   * Determine the expected FHIR value field for a restriction's item type and operator.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Restriction operator whose storage field is needed.
   * @returns valueString for regex, valueCode for mimeType, valueInteger for minLength
   * or integer items, and valueDecimal otherwise.
   */
  static expectedField(type: string, operator: string): string {
    if (operator === 'regex') return 'valueString';
    if (operator === 'mimeType') return 'valueCode';
    return operator === 'minLength' || type === 'integer' ? 'valueInteger' : 'valueDecimal';
  }

  /**
   * Enumerate value[x] choices, including primitives represented only by metadata.
   * A scalar and its underscore companion represent the same choice.
   * @param extension - FHIR extension to inspect.
   * @returns Distinct value field names in their original order.
   */
  static valueFields(extension: fhir.Extension): string[] {
    return [...new Set(Object.keys(extension).filter(key => /^_?value[A-Z]/.test(key))
      .map(key => key.startsWith('_') ? key.slice(1) : key))];
  }

  /**
   * Locate an extension's value field, preferring the expected field when present.
   * @param extension - FHIR extension to inspect.
   * @param expected - Expected FHIR value field name.
   * @returns Expected field if represented by a scalar or companion; otherwise, the first
   * value choice, falling back to the expected name if no such choice exists.
   */
  static valueField(extension: fhir.Extension, expected: string): string {
    const fields = this.valueFields(extension);
    return fields.includes(expected) ? expected : fields[0] || expected;
  }

  /**
   * Rewrite a restriction's value while migrating its primitive metadata to the new field.
   * Import review resolves competing choices before the editor uses this operation.
   * @param extension - Extension to update in place.
   * @param field - Destination value[x] field.
   * @param value - New scalar value, or undefined for a metadata-only primitive.
   * @returns True if the extension changed.
   */
  static updateValue(extension: fhir.Extension, field: string, value: unknown): boolean {
    const fields = this.valueFields(extension);
    if (fields.length === 1 && fields[0] === field && extension[field] === value) return false;
    const previousField = this.valueField(extension, field);
    ExtensionValueUtil.movePrimitiveMetadata(extension, previousField, field);
    Object.keys(extension).filter(key => /^value[A-Z]/.test(key)).forEach(key => delete extension[key]);
    if (value !== undefined) extension[field] = value;
    return true;
  }

  /**
   * Describe a mismatch between the imported and expected FHIR value fields,
   * independently of the stored value's syntax.
   * @param type - FHIR Questionnaire item type.
   * @param operator - Restriction operator whose expected field is checked.
   * @param field - Optional imported FHIR value field name.
   * @returns Mismatch message, or null if the field is absent, empty, or matches the expected field.
   */
  static fieldMismatch(type: string, operator: string, field?: string): string | null {
    const expected = this.expectedField(type, operator);
    if (!field || field === expected) return null;
    /**
     * Extract a FHIR type name from a value field name.
     * @param name - FHIR field name beginning with 'value'.
     * @returns Type name with its initial character lowercased, such as 'integer'.
     */
    const typeName = (name: string) => name.charAt(5).toLowerCase() + name.slice(6);
    const owner = ['minValue', 'maxValue'].includes(operator) ? 'this question' : 'this restriction';
    return `${this.NAMES[operator]} uses ${typeName(field)}, but ${owner} requires ${typeName(expected)}.`;
  }

  /**
   * Identify a supported numeric restriction extension and locate its value field.
   * Recognize minLength, minValue, maxValue, and maxSize extension URLs.
   * @param type - FHIR Questionnaire item type used to check whether the operator is supported.
   * @param extension - FHIR extension to inspect.
   * @returns Restriction operator and value field name, or null if the extension URL
   * is unrecognized or the operator is unsupported for the item type.
   */
  static extensionField(type: string, extension: fhir.Extension): {operator: string; field: string} | null {
    const operator = {
      [EXTENSION_URL_MIN_LENGTH]: 'minLength', [EXTENSION_URL_MIN_VALUE]: 'minValue',
      [EXTENSION_URL_MAX_VALUE]: 'maxValue', [EXTENSION_URL_MAX_SIZE]: 'maxSize'
    }[extension.url];
    if (!this.isNumeric(type, operator)) return null;
    const field = this.valueField(extension, this.expectedField(type, operator));
    return {operator, field};
  }

  /**
   * Preserve invalid numeric restrictions, competing value fields, and whitespace-only or non-text
   * MIME values and regex patterns while processing a copy of a questionnaire. Temporarily substitute
   * valid placeholders and tag their items with unique temporary ids, then restore values by tag and extension
   * URL occurrence, so missing or duplicate linkIds do not affect restoration.
   * @param source - Questionnaire to copy and process.
   * @param operation - Conversion or cleanup applied to the copy containing valid placeholders;
   * must keep item ids.
   * @param keepEditorInput - Retain internal input origin for editor state and autosave cleanup.
   * @returns Operation result with retained restriction values, original field names, and original
   * item ids restored on every item derived from a tagged item, wherever matching extensions still exist.
   */
  static preserve<T extends fhir.Questionnaire>(source: T, operation: (safe: T) => T, keepEditorInput = false): T {
    const safe = copy(source);
    const retained: {tag: string; hasId: boolean; id: unknown; maxLength?: unknown; extensions: {url: string; occurrence: number; values: Record<string, unknown>}[]}[] = [];
    const usedIds = new Set<unknown>();
    /**
     * Recursively collect existing item ids so temporary tags cannot collide with them.
     * @param items - Items to inspect; defaults to an empty array.
     */
    const collectIds = (items: fhir.QuestionnaireItem[] = []): void => items?.forEach(item => {
      if (!item || typeof item !== 'object') return;
      usedIds.add(item.id);
      collectIds(item.item);
    });
    collectIds(safe?.item);
    let nextTag = 0;
    /**
     * Recursively retain invalid restriction values and replace them with valid placeholders.
     * @param items - Items in the copied questionnaire to inspect; defaults to an empty array.
     */
    const visit = (items: fhir.QuestionnaireItem[] = []) => items?.forEach(item => {
      // Leave empty entries to the operation, which removes them during cleanup.
      if (!item || typeof item !== 'object') return;
      const entry: typeof retained[number] = {tag: null, hasId: 'id' in item, id: item.id, extensions: []};
      if (this.issue(item.type, 'maxLength', item.maxLength, undefined,
        this.importedNumericType(item.type, 'maxLength', item.maxLength))) {
        entry.maxLength = item.maxLength;
        item.maxLength = 0;
      }
      const occurrences = new Map<string, number>();
      item.extension?.forEach(extension => {
        if (!extension || typeof extension !== 'object') return;
        const occurrence = occurrences.get(extension.url) || 0;
        occurrences.set(extension.url, occurrence + 1);
        const valueFields = this.valueFields(extension);
        // Keep metadata in the normal cleanup path so schema-generated empty arrays
        // are pruned, while temporarily replacing only the scalar choices.
        const valueKeys = Object.keys(extension).filter(key => /^value[A-Z]/.test(key));
        // Keep every competing field until import review can explain and resolve the conflict.
        const retainValueFields = (editorInput = false) => {
          const values = Object.fromEntries(valueKeys.map(key => [key, extension[key]]));
          if (editorInput) values[this.EDITOR_INPUT] = extension[this.EDITOR_INPUT];
          entry.extensions.push({url: extension.url, occurrence, values});
          valueKeys.forEach(key => delete extension[key]);
        };
        const operator = item.type === 'attachment' && extension.url === EXTENSION_URL_MIME_TYPE ? 'mimeType'
          : ['string', 'text'].includes(item.type) && extension.url === EXTENSION_URL_REGEX ? 'regex' : null;
        const expected = operator && this.expectedField(item.type, operator);
        const field = operator && this.valueField(extension, expected);
        const whitespaceText = operator && typeof extension[expected] === 'string' &&
          (operator === 'mimeType' || extension[expected] !== '') && !extension[expected].trim();
        const nonTextValue = operator && extension[expected] !== null && extension[expected] !== undefined &&
          typeof extension[expected] !== 'string';
        if (operator && (valueFields.length > 1 || this.fieldMismatch(item.type, operator, field) || whitespaceText || nonTextValue)) {
          retainValueFields();
          // Valid placeholders keep the containers and metadata through cleanup and converters.
          extension[expected] = operator === 'mimeType' ? 'application/octet-stream' : '.*';
          return;
        }
        const info = this.extensionField(item.type, extension);
        if (info && (valueFields.length > 1 || this.issue(item.type, info.operator, extension[info.field], info.field,
          this.importedNumericType(item.type, info.operator, extension[info.field])))) {
          retainValueFields(keepEditorInput && this.isEditorInput(extension, info.field));
          // A valid placeholder keeps the extension and its metadata in the normal cleanup path.
          extension[this.expectedField(item.type, info.operator)] = 0;
        }
      });
      if ('maxLength' in entry || entry.extensions.length) {
        do {
          entry.tag = `lfb-retained-restriction-${nextTag++}`;
        } while (usedIds.has(entry.tag));
        item.id = entry.tag;
        retained.push(entry);
      }
      visit(item.item);
    });
    visit(safe?.item);
    const result = operation(safe);
    if (!retained.length) return result;
    const taggedItems = new Map<string, fhir.QuestionnaireItem[]>();
    /**
     * Index converted items by temporary tag. An operation that copies an item yields several matches.
     * @param items - Converted items to index, including their descendants.
     */
    const indexItems = (items: fhir.QuestionnaireItem[] = []): void => items?.forEach(item => {
      if (!item || typeof item !== 'object') return;
      if (typeof item.id === 'string') {
        taggedItems.set(item.id, [...(taggedItems.get(item.id) || []), item]);
      }
      indexItems(item.item);
    });
    indexItems(result?.item);
    retained.forEach(entry => (taggedItems.get(entry.tag) || []).forEach(item => {
      if (entry.hasId) item.id = entry.id as string;
      else delete item.id;
      if ('maxLength' in entry) item.maxLength = entry.maxLength as any;
      entry.extensions.forEach(saved => {
        const extension = item.extension?.filter(candidate => candidate?.url === saved.url)[saved.occurrence];
        if (extension) {
          Object.keys(extension).filter(key => /^value[A-Z]/.test(key)).forEach(key => delete extension[key]);
          Object.assign(extension, saved.values);
        }
      });
    }));
    return result;
  }
}
