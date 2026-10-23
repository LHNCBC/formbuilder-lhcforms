import {RestrictionNumericValue as Numeric} from './restriction-numeric-value';
import {Util} from './util';

const url = (name: string) => `http://hl7.org/fhir/StructureDefinition/${name}`;

describe('numeric restriction input', () => {
  for (const [type, operator, field, value] of [
    ['decimal', 'minValue', 'valueInteger', 0],
    ['decimal', 'maxValue', 'valueInteger', 10],
    ['integer', 'minValue', 'valueDecimal', 0],
    ['integer', 'maxValue', 'valueDecimal', 10.5]
  ] as const) {
    it(`should read and flag ${type} ${operator} stored in ${field} without coercion`, () => {
      const extension = {url: url(operator), [field]: value};
      const before = JSON.stringify(extension);
      expect(Numeric.extensionField(type, extension)).toEqual({operator, field});
      const sourceType = field === 'valueInteger' ? 'integer' : 'decimal';
      expect(Numeric.issue(type, operator, value, field)?.message)
        .toBe(`${Numeric.NAMES[operator]} uses ${sourceType}, but this question requires ${type}.`);
      expect(JSON.stringify(extension)).toBe(before);
    });
  }

  it('should preserve mismatched numeric fields, zero, and metadata through cleanup and R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'details', type: 'group', item: [
        {linkId: 'decimal', type: 'decimal', extension: [
          {url: url('minValue'), valueInteger: 0, id: 'integer-minimum'},
          {url: url('maxValue'), valueInteger: 10},
          {url: 'http://example.org/metadata', valueString: 'Keep this extension'}
        ]},
        {linkId: 'integer', type: 'integer', extension: [
          {url: url('minValue'), valueDecimal: 0.5},
          {url: url('maxValue'), valueDecimal: 10.5, id: 'decimal-maximum'}
        ]}
      ]}
    ]};
    const before = JSON.stringify(original);
    const cleaned = Util.convertToQuestionnaireJSON(original);
    expect(cleaned.item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(cleaned, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('should retain mismatched numeric, regex, and MIME fields through cleanup and R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'size', type: 'attachment', extension: [{url: url('maxSize'), valueInteger: 0, id: 'size-id'}]},
      {linkId: 'length', type: 'string', extension: [{url: url('minLength'), valueDecimal: 2.5, id: 'length-id'}]},
      {linkId: 'pattern', type: 'text', extension: [{url: url('regex'), valueCode: '[abc', id: 'pattern-id'}]},
      {linkId: 'mime', type: 'attachment', extension: [
        {url: url('mimeType'), valueString: ' ', id: 'space'},
        {url: url('mimeType'), valueCode: 'application/pdf', id: 'valid'},
        {url: url('mimeType'), valueString: ' application/pdf ', id: 'mismatched'}
      ]},
      {linkId: 'empty-fields', type: 'string', extension: [
        {url: url('minLength'), valueDecimal: '', id: 'empty-number'},
        {url: url('regex'), valueCode: '', id: 'empty-pattern'}
      ]}
    ]};
    const before = JSON.stringify(original);
    const cleaned = Util.convertToQuestionnaireJSON(original);
    expect(cleaned.item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(cleaned, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('should give one short, specific correction for each invalid input', () => {
    for (const [type, operator, value, message] of [
      ['string', 'maxLength', ' ', 'Maximum length cannot be empty.'],
      ['integer', 'maxValue', '10abc', 'Maximum value must be numeric.'],
      ['integer', 'minValue', '1.5', 'Minimum value must be a whole number.'],
      ['integer', 'minValue', '5 ', 'Minimum value cannot contain spaces.'],
      ['integer', 'minValue', '1,000', 'Minimum value must be entered without commas.'],
      ['integer', 'minValue', '0x10', 'Minimum value does not support hexadecimal notation.'],
      ['integer', 'minValue', '1e3', 'Minimum value must be entered without exponent notation.'],
      ['integer', 'maxValue', '+0XFF', 'Maximum value does not support hexadecimal notation.'],
      ['integer', 'minValue', '1e999', 'Minimum value must be a finite number.'],
      ['integer', 'maxValue', '1e10', 'Maximum value is outside the supported range.'],
      ['decimal', 'minValue', ' 1.5', 'Minimum value cannot contain spaces.'],
      ['decimal', 'maxValue', '1,000.5', 'Maximum value must be entered without commas.'],
      ['string', 'maxLength', '1e3', 'Maximum length must be entered without exponent notation.'],
      ['decimal', 'minLength', '1E+3', 'Minimum length must be entered without exponent notation.'],
      ['string', 'minLength', '-1', 'Minimum length cannot be negative.'],
      ['attachment', 'maxSize', '-1 MB', 'Maximum size cannot be negative.'],
      ['attachment', 'maxSize', '  KB', 'Maximum size cannot be empty.'],
      ['attachment', 'maxSize', 'abc GB', 'Maximum size must be numeric.'],
      ['attachment', 'maxSize', '5  MB', 'Maximum size cannot contain spaces.'],
      ['attachment', 'maxSize', '1,000 KB', 'Maximum size must be entered without commas.'],
      ['attachment', 'maxSize', '0x10 B', 'Maximum size does not support hexadecimal notation.'],
      ['decimal', 'minValue', 'Infinity', 'Minimum value must be a finite number.'],
      ['integer', 'maxValue', '2147483648', 'Maximum value is outside the supported range.'],
      ['attachment', 'maxSize', '1e308 GB', 'Maximum size is outside the supported range.'],
      ['decimal', 'maxValue', '0.1234567890123456789', 'Maximum value exceeds the supported precision.']
    ]) expect(Numeric.issue(type, operator, value)?.message).toBe(message);
  });

  for (const invalid of ['10abc', 'abc', ' ', '5 ', '1,000', '0x10', '1.5', '2147483648', '-2147483649', 'Infinity', 'NaN', '1e2']) {
    it(`should retain invalid integer text ${JSON.stringify(invalid)}`, () => {
      expect(Numeric.issue('integer', 'maxValue', invalid)).not.toBeNull();
      expect(Numeric.serialize('integer', 'maxValue', invalid)).toBe(invalid);
    });
  }

  it('should accept signed integer boundaries and non-negative whole lengths', () => {
    for (const value of ['-2147483648', '2147483647', '-10', '0']) {
      expect(Numeric.serialize('integer', 'minValue', value)).toBe(Number(value));
      expect(Numeric.issue('integer', 'minValue', value)).toBeNull();
    }
    for (const value of ['0', '1', '2147483647']) expect(Numeric.issue('string', 'maxLength', value)).toBeNull();
    for (const value of ['-1', '1.5', '2147483648', '1abc']) {
      expect(Numeric.issue('string', 'maxLength', value)).not.toBeNull();
      expect(Numeric.issue('decimal', 'minLength', value)).not.toBeNull();
    }
  });

  it('should accept decimal fractions and exponents without losing precision', () => {
    for (const value of ['0.1', '-1.25', '1e2', '1.2300', '1e-7', '.5', '+1', '1.', '001.5']) {
      expect(Numeric.issue('decimal', 'maxValue', value)).toBeNull();
      expect(Numeric.serialize('decimal', 'maxValue', value)).toBe(Number(value));
    }
    for (const value of ['1.5abc', '1e999', '1e-999', '9007199254740993', '0.1234567890123456789']) {
      expect(Numeric.issue('decimal', 'maxValue', value)).not.toBeNull();
      expect(Numeric.serialize('decimal', 'maxValue', value)).toBe(value);
    }
  });

  it('should preserve invalid size text and units and continue converting valid sizes to bytes', () => {
    for (const unit of ['B', 'KB', 'MB', 'GB']) {
      for (const text of ['-1', '10abc', ' ', '1e999', '9007199254740993', 'abc MB']) {
        const stored = Numeric.sizeToStored(text, unit);
        expect(Numeric.issue('attachment', 'maxSize', stored)).not.toBeNull();
        expect(Numeric.splitSize(stored)).toEqual({text, unit});
      }
    }
    expect(Numeric.sizeToStored('2', 'KB')).toBe('2048');
    expect(Numeric.sizeToStored('0.5', 'MB')).toBe('524288');
    expect(Numeric.sizeToStored('0', 'GB')).toBe('0');
    expect(Numeric.sizeToStored('1e308', 'GB')).toBe('1e308 GB');
    expect(Numeric.sizeToStored('', 'MB')).toBeNull();
    expect(Numeric.serialize('integer', 'maxValue', '')).toBeNull();
  });

  it('should protect nested invalid primitives and metadata through cleanup and actual R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'details', type: 'group', item: [
        {linkId: 'name', type: 'string', maxLength: ' ', extension: [
          {url: 'http://example.org/keep', valueString: 'metadata'},
          {url: url('minLength'), valueInteger: '1.5', id: 'length-id'}
        ]},
        {linkId: 'score', type: 'integer', extension: [{url: url('maxValue'), valueInteger: '10abc'}]},
        {linkId: 'file', type: 'attachment', extension: [{url: url('maxSize'), valueDecimal: '-1 MB', id: 'size-id'}]}
      ]}
    ]};
    const before = JSON.stringify(original);
    const cleaned = Util.convertToQuestionnaireJSON(original);
    expect(cleaned.item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(cleaned, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('should preserve each whitespace MIME occurrence, valid neighbors, and metadata through cleanup and R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'details', type: 'group', item: [
        {linkId: 'file', type: 'attachment', extension: [
          {url: url('mimeType'), valueCode: ' ', id: 'space'},
          {url: url('mimeType'), valueCode: 'application/pdf', id: 'valid-first'},
          {url: url('mimeType'), valueCode: '\t', id: 'tab'},
          {url: url('mimeType'), valueCode: 'application/pdf', id: 'valid-repeat'},
          {url: url('mimeType'), valueCode: ' \t\r\n', id: 'mixed-whitespace'},
          {url: 'http://example.org/metadata', valueString: 'Keep this extension'}
        ]}
      ]}
    ]};
    const before = JSON.stringify(original);
    const cleaned = Util.convertToQuestionnaireJSON(original);
    expect(cleaned.item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(cleaned, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(JSON.stringify(original)).toBe(before);
  });
});
