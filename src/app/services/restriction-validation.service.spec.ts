import {RestrictionValidationService} from './restriction-validation.service';
import {EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_REGEX, EXTENSION_URL_MIME_TYPE} from '../lib/constants/constants';

describe('RestrictionValidationService', () => {
  const service = new RestrictionValidationService();
  const rows = (minimum: unknown, maximum: unknown, length = false) => [
    {operator: length ? 'minLength' : 'minValue', value: minimum},
    {operator: length ? 'maxLength' : 'maxValue', value: maximum}
  ];

  it('should report numeric field mismatches consistently without comparing mismatched bounds', () => {
    const item: any = {linkId: 'decimal', type: 'decimal', extension: [
      {url: EXTENSION_URL_MIN_VALUE, valueInteger: 20, id: 'keep'},
      {url: EXTENSION_URL_MAX_VALUE, valueDecimal: 10}
    ]};
    const before = JSON.stringify(item);
    const editable = service.rowsInItem(item);
    expect(editable.find(row => row.operator === 'minValue')).toEqual({operator: 'minValue', value: 20, __$valueField: 'valueInteger'});
    expect(service.fieldErrors('decimal', editable)).toEqual([
      {operator: 'minValue', code: 'RESTRICTION_NUMBER_INVALID', message: 'Minimum value uses integer, but this question requires decimal.'}
    ]);
    expect(service.findAllInQuestionnaire({item: [item]} as any).map(issue => issue.message))
      .toEqual(['Minimum value uses integer, but this question requires decimal.']);
    expect(JSON.stringify(item)).toBe(before);
    delete editable.find(row => row.operator === 'minValue').__$valueField;
    expect(service.findPairs('decimal', editable).length).toBe(1);
  });

  it('should validate all imported value-field mismatches before their editors are opened', () => {
    const cases = [
      {type: 'attachment', operator: 'maxSize', field: 'valueInteger', value: 1024,
        message: 'Maximum size uses integer, but this restriction requires decimal.'},
      {type: 'string', operator: 'minLength', field: 'valueDecimal', value: 2,
        message: 'Minimum length uses decimal, but this restriction requires integer.'},
      {type: 'string', operator: 'regex', field: 'valueCode', value: '[abc',
        message: 'Regex pattern uses code, but this restriction requires string.'},
      {type: 'attachment', operator: 'mimeType', field: 'valueString', value: 'application/pdf',
        message: 'MIME type uses string, but this restriction requires code.'}
    ];
    const questionnaire: any = {item: cases.map((entry, index) => ({
      linkId: String(index), type: entry.type,
      extension: [{url: `http://hl7.org/fhir/StructureDefinition/${entry.operator}`, [entry.field]: entry.value}]
    }))};
    const before = JSON.stringify(questionnaire);
    expect(service.findAllInQuestionnaire(questionnaire).map(issue => issue.message)).toEqual(cases.map(entry => entry.message));
    cases.forEach((entry, index) => {
      const rows = service.rowsInItem(questionnaire.item[index]);
      const row = rows.find(candidate => candidate.operator === entry.operator);
      expect(row).toEqual({operator: entry.operator, value: entry.value, __$valueField: entry.field});
      expect(service.fieldErrors(entry.type, rows).map(error => error.message)).toEqual([entry.message]);
      // Editing the value corrects its field; the original malformed pattern still needs a syntax fix.
      delete row.__$valueField;
      expect(service.fieldErrors(entry.type, rows).map(error => error.message))
        .toEqual(entry.operator === 'regex' ? ['Regex pattern is invalid.'] : []);
    });
    expect(JSON.stringify(questionnaire)).toBe(before);
  });

  it('should keep a mismatched repeatable MIME occurrence separate from valid neighbors', () => {
    const rows = [
      {operator: 'mimeType', value: 'application/pdf'},
      {operator: 'mimeType', value: 'image/png', __$valueField: 'valueString'},
      {operator: 'mimeType', value: 'application/pdf'}
    ];
    expect(service.fieldErrors('attachment', rows)).toEqual([{
      operator: 'mimeType', code: RestrictionValidationService.MIME_ERROR_CODE, rowIndex: 1,
      message: 'MIME type uses string, but this restriction requires code.'
    }]);
  });

  it('should flag only malformed MIME occurrences and preserve repeatable values and metadata', () => {
    const item: any = {linkId: 'report', type: 'attachment', extension: [
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'not-a-mime-type', id: 'bad'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', id: 'good'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'text/plain; missing-value'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', id: 'repeat'}
    ]};
    const questionnaire: any = {item: [{linkId: 'group', type: 'group', item: [item]}]};
    const before = JSON.stringify(questionnaire);
    const editable = service.rowsInItem(item).filter(row => row.operator === 'mimeType');
    expect(editable.length).toBe(4);
    const errors = service.fieldErrors('attachment', editable);
    expect(errors.map(error => error.rowIndex)).toEqual([0, 2]);
    expect(errors.every(error => error.code === RestrictionValidationService.MIME_ERROR_CODE)).toBeTrue();
    expect(service.findAllInQuestionnaire(questionnaire).map(issue => [issue.name, issue.message])).toEqual([
      ['Mime type', 'Enter a valid MIME type, such as application/pdf or image/png.'],
      ['Mime type', 'Enter a valid MIME type, such as application/pdf or image/png.']
    ]);
    expect(service.findMime('string', editable)).toEqual([]);
    expect(JSON.stringify(questionnaire)).toBe(before);
  });

  it('should accept valid MIME parameters and empty-field removal while flagging unregistered or blank text', () => {
    const values = ['text/plain; charset="utf-8"', ' application/pdf ', '', null, undefined, 'text/xxxx', ' ', '\t', ' \t\r\n'];
    const errors = service.findMime('attachment', values.map(value => ({operator: 'mimeType', value})));
    expect(errors.map(error => error.rowIndex)).toEqual([5, 6, 7, 8]);
    expect(errors.map(error => error.message)).toEqual([
      'Enter a valid MIME type, such as application/pdf or image/png.',
      ...Array(3).fill('MIME type cannot contain only whitespace.')
    ]);
  });

  for (const pattern of ['[abc', '(test', 'a{2,1}', '*abc', '\\', '/[abc/i', '/test/zz', '/test/ii']) {
    it(`should flag malformed regex ${JSON.stringify(pattern)} without changing it`, () => {
      const row = {operator: 'regex', value: pattern};
      expect(service.findRegex('string', [row])).toEqual([{kind: 'regex', operator: 'regex', message: 'Regex pattern is invalid.'}]);
      expect(service.findRegex('text', [row]).length).toBe(1);
      expect(service.fieldErrors('string', [row])[0].code).toBe(RestrictionValidationService.REGEX_ERROR_CODE);
      expect(row.value).toBe(pattern);
    });
  }

  for (const pattern of ['[a-z]+', '^(test|exam)$', '^\\d{2}\\.\\d{2}$', '\\[abc\\]', '/^[a-z]+$/i', '/a\\/b/i', 'a/b', ' [a-z]+ ', '', null, undefined]) {
    it(`should accept regex ${JSON.stringify(pattern)} or an empty field`, () => {
      expect(service.findRegex('string', [{operator: 'regex', value: pattern}])).toEqual([]);
    });
  }

  it('should scan nested unvisited regex restrictions and report numeric and pair errors independently', () => {
    const item: any = {linkId: 'name', type: 'string', maxLength: 2, extension: [
      {url: EXTENSION_URL_MIN_LENGTH, valueInteger: 5},
      {url: EXTENSION_URL_REGEX, valueString: '[abc', id: 'preserve-id'},
      {url: EXTENSION_URL_REGEX, valueString: 'valid'}
    ]};
    const questionnaire: any = {item: [{type: 'group', linkId: 'group', item: [item]}]};
    const before = JSON.stringify(questionnaire);
    const issues = service.findAllInQuestionnaire(questionnaire);
    expect(issues.map(issue => issue.kind)).toEqual(['pair', 'pair', 'regex']);
    expect(issues.map(issue => [issue.operator, issue.name, issue.message])).toEqual([
      ['maxLength', 'Maximum length', 'Maximum length must be greater than or equal to minimum length.'],
      ['minLength', 'Minimum length', 'Minimum length must be less than or equal to maximum length.'],
      ['regex', 'Regex pattern', 'Regex pattern is invalid.']
    ]);
    const editable = service.rowsInItem(item);
    editable[0].value = '10abc';
    expect(service.fieldErrors('string', editable).map(error => error.code)).toEqual(['RESTRICTION_NUMBER_INVALID', RestrictionValidationService.REGEX_ERROR_CODE]);
    expect(JSON.stringify(questionnaire)).toBe(before);
    for (const type of ['integer', 'decimal', 'url', 'attachment']) {
      expect(service.findRegex(type, [{operator: 'regex', value: '[abc'}])).toEqual([]);
    }
  });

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
