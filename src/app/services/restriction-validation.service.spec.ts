import {RestrictionValidationService} from './restriction-validation.service';
import {EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MIN_LENGTH} from '../lib/constants/constants';

describe('RestrictionValidationService', () => {
  const service = new RestrictionValidationService();
  const rows = (minimum: unknown, maximum: unknown, length = false) => [
    {operator: length ? 'minLength' : 'minValue', value: minimum},
    {operator: length ? 'maxLength' : 'maxValue', value: maximum}
  ];

  it('should report numeric and pair errors together without comparing malformed values', () => {
    const errors = service.fieldErrors('integer', [
      ...rows('10abc', '5'), ...rows('5', '2', true)
    ]);
    expect(errors.map(error => error.operator)).toEqual(['minValue', 'minLength', 'maxLength']);
    expect(errors[0].code).toBe('RESTRICTION_NUMBER_INVALID');
    expect(errors.slice(1).every(error => error.code === RestrictionValidationService.ERROR_CODE)).toBeTrue();
  });

  it('should find malformed numbers in unvisited nested questions without changing them', () => {
    const questionnaire: any = {item: [{type: 'group', linkId: 'group', item: [
      {type: 'integer', linkId: 'score', maxLength: -1, extension: [{url: EXTENSION_URL_MAX_VALUE, valueInteger: '10abc'}]}
    ]}]};
    const before = JSON.stringify(questionnaire);
    expect(service.findAllInQuestionnaire(questionnaire).map(issue => issue.kind)).toEqual(['numeric', 'numeric']);
    expect(JSON.stringify(questionnaire)).toBe(before);
  });

  for (const type of ['string', 'text', 'integer', 'decimal']) {
    it(`should compare ${type} length restrictions in either order and allow equality or one side alone`, () => {
      const pair = rows('5', '2', true);
      expect(service.findPairs(type, pair)).toEqual(service.findPairs(type, [...pair].reverse()));
      expect(service.findPairs(type, pair).length).toBe(1);
      expect(service.findPairs(type, rows('2', '2', true))).toEqual([]);
      expect(service.findPairs(type, rows('0', '0', true))).toEqual([]);
      expect(service.findPairs(type, rows('1', '5', true))).toEqual([]);
      expect(service.findPairs(type, [pair[0]])).toEqual([]);
      expect(service.findPairs(type, [pair[1]])).toEqual([]);
    });
  }

  for (const type of ['integer', 'decimal']) {
    it(`should compare negative ${type} bounds and leave the rows unchanged`, () => {
      const pair = rows('-1', '-5');
      const before = JSON.stringify(pair);
      expect(service.findPairs(type, pair).length).toBe(1);
      expect(service.findPairs(type, [...pair].reverse()).length).toBe(1);
      expect(service.findPairs(type, rows('-5', '-5'))).toEqual([]);
      expect(service.findPairs(type, rows('-10', '0'))).toEqual([]);
      expect(JSON.stringify(pair)).toBe(before);
    });
  }

  it('should compare decimal fractions and exponent notation without truncating', () => {
    expect(service.findPairs('decimal', rows('-1.25', '-1.5')).length).toBe(1);
    expect(service.findPairs('decimal', rows('2e1', '10')).length).toBe(1);
    expect(service.findPairs('decimal', rows('1.25', '1.5'))).toEqual([]);
    expect(service.findPairs('integer', rows('1.5', '1'))).toEqual([]);
  });

  it('should compare an imported zero maximum length with a positive minimum', () => {
    expect(service.findInItem({type: 'string', linkId: 'name', maxLength: 0, extension: [
      {url: EXTENSION_URL_MIN_LENGTH, valueInteger: 1}
    ]}).length).toBe(1);
  });

  for (const invalid of [null, undefined, '', ' ', 'abc', '10abc', 'NaN', 'Infinity', '1e999', NaN, Infinity]) {
    it(`should leave malformed input (${String(invalid)}) to numeric validation`, () => {
      expect(service.findPairs('decimal', rows(invalid, '-100'))).toEqual([]);
      expect(service.findPairs('decimal', rows('100', invalid))).toEqual([]);
      expect(service.findPairs('integer', rows(invalid, '-100'))).toEqual([]);
    });
  }

  it('should exclude unsupported pairs when the data type changes', () => {
    expect(service.findPairs('string', rows('20', '10'))).toEqual([]);
    expect(service.findPairs('attachment', rows('20', '10', true))).toEqual([]);
    expect(service.findPairs('url', rows('20', '10', true))).toEqual([]);
    expect(service.findPairs('string', rows('-1', '-2', true))).toEqual([]);
  });

  it('should scan nested unvisited questions, use first occurrences, and preserve all input', () => {
    const item: any = {linkId: 'score', text: 'Score', type: 'decimal', maxLength: 2, extension: [
      {url: EXTENSION_URL_MIN_VALUE, valueDecimal: 2.5},
      {url: EXTENSION_URL_MIN_VALUE, valueDecimal: 0},
      {url: EXTENSION_URL_MAX_VALUE, valueDecimal: 1.5},
      {url: EXTENSION_URL_MIN_LENGTH, valueInteger: 5}
    ]};
    const questionnaire: any = {item: [{linkId: 'group', type: 'group', item: [item]}]};
    const before = JSON.stringify(questionnaire);
    const conflicts = service.findInQuestionnaire(questionnaire);
    expect(conflicts.length).toBe(2);
    expect(conflicts.every(conflict => conflict.item === item)).toBeTrue();
    expect(conflicts[0].minimum).toBe(2.5);
    expect(JSON.stringify(questionnaire)).toBe(before);
    expect(service.findInQuestionnaire(null)).toEqual([]);
  });
});
