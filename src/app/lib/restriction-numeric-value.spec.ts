import {RestrictionNumericValue as Numeric} from './restriction-numeric-value';
import {Util} from './util';

const url = (name: string) => `http://hl7.org/fhir/StructureDefinition/${name}`;

describe('numeric restriction input', () => {
  it('should give one short, specific correction for each invalid input', () => {
    for (const [type, operator, value, message] of [
      ['string', 'maxLength', ' ', 'Maximum length cannot be empty.'],
      ['integer', 'maxValue', '10abc', 'Maximum value must be numeric.'],
      ['integer', 'minValue', '1.5', 'Minimum value must be a whole number.'],
      ['string', 'minLength', '-1', 'Minimum length cannot be negative.'],
      ['attachment', 'maxSize', '-1 MB', 'Maximum size cannot be negative.'],
      ['attachment', 'maxSize', '  KB', 'Maximum size cannot be empty.'],
      ['attachment', 'maxSize', 'abc GB', 'Maximum size must be numeric.'],
      ['decimal', 'minValue', 'Infinity', 'Minimum value must be a finite number.'],
      ['integer', 'maxValue', '2147483648', 'Maximum value is outside the supported range.'],
      ['attachment', 'maxSize', '1e308 GB', 'Maximum size is outside the supported range.'],
      ['decimal', 'maxValue', '0.1234567890123456789', 'Maximum value exceeds the supported precision.']
    ]) expect(Numeric.issue(type, operator, value)?.message).toBe(message);
  });

  for (const invalid of ['10abc', 'abc', ' ', '1.5', '2147483648', '-2147483649', 'Infinity', 'NaN', '1e2']) {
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
});
