import {RestrictionNumericUtil as Numeric} from './restriction-numeric-util';
import {Util} from './util';

const url = (name: string) => `http://hl7.org/fhir/StructureDefinition/${name}`;

describe('numeric restriction input', () => {
  it('should retain editor input origin only in editor/autosave JSON and leave external values unchanged', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      linkId: 'group', type: 'group', item: [{linkId: 'score', type: 'integer', extension: [{
        url: url('maxValue'), valueInteger: '2.1', [Numeric.EDITOR_INPUT]: '2.1', _valueInteger: {id: 'note'}
      }]}]
    }]};
    const original = structuredClone(source);
    const saved = JSON.parse(JSON.stringify(Util.convertToQuestionnaireJSON(source, true)));
    expect(saved.item).toEqual(original.item);
    const external = Util.convertToQuestionnaireJSON(saved);
    const expected = structuredClone(original.item);
    delete expected[0].item[0].extension[0][Numeric.EDITOR_INPUT];
    expect(external.item).toEqual(expected);
    for (const version of ['R4', 'R5'] as const) {
      const converted = Util.convertQuestionnaire(external, version);
      expect(converted.item).toEqual(expected);
      expect(JSON.stringify(converted)).not.toContain(Numeric.EDITOR_INPUT);
    }
    expect(source).toEqual(original);
  });

  for (const [urlValue, field, value, marker] of [
    [url('maxValue'), 'valueInteger', '2.1', 'different'],
    [url('maxValue'), 'valueInteger', '', ''],
    [url('maxValue'), 'valueInteger', 2.1, '2.1'],
    [url('maxValue'), 'valueString', '2.1', '2.1'],
    ['https://example.org/custom', 'valueInteger', '2.1', '2.1']
  ]) {
    it(`should reject an inapplicable editor input origin for ${String(urlValue)} ${String(field)} ${JSON.stringify(value)}`, () => {
      const extension: any = {url: urlValue, [String(field)]: value, [Numeric.EDITOR_INPUT]: marker};
      expect(Numeric.isEditorInput(extension, String(field))).toBeFalse();
      const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
        linkId: 'score', type: 'integer', extension: [extension]
      }]};
      expect(JSON.stringify(Util.convertToQuestionnaireJSON(source, true))).not.toContain(Numeric.EDITOR_INPUT);
    });
  }

  it('should retain empty MIME codes and metadata through cleanup, autosave, and R4/R5 conversion', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      linkId: 'upload', type: 'attachment', extension: [
        {url: url('mimeType'), valueCode: '', id: 'empty', _valueCode: {id: 'keep',
          extension: [{url: 'http://example.org/note', valueString: 'Keep this note'}]}},
        {url: url('mimeType'), valueCode: 'application/pdf', id: 'neighbor'},
        {url: url('mimeType'), valueCode: '', id: 'another-empty'}
      ]
    }]};
    const original = structuredClone(source);
    for (const includeInactive of [false, true]) {
      const cleaned = Util.convertToQuestionnaireJSON(source, includeInactive);
      expect(cleaned.item).toEqual(original.item);
      const r5 = Util.convertQuestionnaire(cleaned, 'R5');
      expect(r5.item).toEqual(original.item);
      expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
      expect(source).toEqual(original);
    }
  });

  it('should count a primitive scalar and its metadata as one value choice', () => {
    const extension: any = {url: url('maxValue'), valueInteger: 2,
      _valueInteger: {id: 'integer'}, _valueDecimal: {id: 'decimal'}};
    expect(Numeric.valueFields(extension)).toEqual(['valueInteger', 'valueDecimal']);
    expect(Numeric.valueField(extension, 'valueDecimal')).toBe('valueDecimal');
  });

  for (const [from, to, value] of [
    ['valueDecimal', 'valueInteger', 2], ['valueInteger', 'valueDecimal', 2.1],
    ['valueString', 'valueCode', 'application/pdf'], ['valueCode', 'valueString', '[A-Z]+']
  ] as const) {
    it(`should migrate primitive metadata from ${from} to ${to} when the value is rewritten`, () => {
      const metadata = {id: 'keep-id', extension: [{url: 'http://example.org/note', valueString: 'Keep this note'}]};
      const extension: any = {url: 'http://example.org/restriction', id: 'extension-id',
        [from]: 2, [`_${from}`]: metadata};
      expect(Numeric.updateValue(extension, to, value)).toBeTrue();
      expect(extension).toEqual({url: 'http://example.org/restriction', id: 'extension-id',
        [to]: value, [`_${to}`]: metadata});
      expect(Numeric.updateValue(extension, to, value)).toBeFalse();
    });
  }

  it('should keep metadata-only primitives without introducing an undefined scalar', () => {
    const extension: any = {url: url('regex'), _valueString: {id: 'keep'}};
    expect(Numeric.updateValue(extension, 'valueString', undefined)).toBeFalse();
    expect(extension).toEqual({url: url('regex'), _valueString: {id: 'keep'}});
  });

  it('should retain competing metadata-only choices until import review, including during R4/R5 conversion', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      linkId: 'q', type: 'integer', extension: [{
        url: url('maxValue'), valueInteger: 2, _valueInteger: {id: 'keep'}, _valueDecimal: {id: 'review-before-removing'}
      }]
    }]};
    const original = structuredClone(source);
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(source, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(source).toEqual(original);
  });

  it('should distinguish an imported empty JSON string from a deliberately cleared numeric textbox', () => {
    for (const [type, operator] of [
      ['integer', 'maxValue'], ['decimal', 'minValue'], ['string', 'maxLength'],
      ['text', 'minLength'], ['attachment', 'maxSize']
    ]) {
      const marker = Numeric.importedNumericType(type, operator, '');
      expect(marker).toBe('string');
      expect(Numeric.issue(type, operator, '', undefined, marker)?.message)
        .toBe(`${Numeric.NAMES[operator]} must be a JSON number, but the imported value is text. Re-enter the value to correct it.`);
      expect(Numeric.issue(type, operator, undefined, undefined, marker)).not.toBeNull();
      expect(Numeric.issue(type, operator, null, undefined, marker)).not.toBeNull();
      expect(Numeric.issue(type, operator, '')).toBeNull();
      expect(Numeric.issue(type, operator, null)).toBeNull();
      expect(Numeric.serialize(type, operator, '')).toBeNull();
      expect(Numeric.importedNumericType(type, operator, undefined)).toBeUndefined();
      expect(Numeric.importedNumericType(type, operator, null)).toBeUndefined();
    }
  });

  it('should retain numeric type errors for arrays whose textbox representation is blank', () => {
    for (const original of [[], [null], ['']]) {
      for (const [type, operator] of [
        ['integer', 'maxValue'], ['decimal', 'minValue'], ['string', 'maxLength'],
        ['text', 'minLength'], ['attachment', 'maxSize']
      ]) {
        const marker = Numeric.importedNumericType(type, operator, original);
        expect(marker).toBe('object');
        for (const display of ['', undefined, null]) {
          expect(Numeric.issue(type, operator, display, undefined, marker)?.message)
            .toBe(`${Numeric.NAMES[operator]} must be a JSON number, but the imported value is an object or list. Re-enter the value to correct it.`);
          expect(Numeric.issue(type, operator, display)).toBeNull();
        }
      }
    }
  });

  it('should leave absent and null numeric values in the normal cleanup path', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'absent', type: 'integer', extension: [{url: url('maxValue'), _valueInteger: {id: 'keep'}}]},
      {linkId: 'null', type: 'integer', maxLength: null, extension: [{url: url('maxValue'), valueInteger: null}]}
    ]};
    const output = Util.convertToQuestionnaireJSON(source);
    expect(output.item).toEqual([
      {linkId: 'absent', type: 'integer', extension: [{url: url('maxValue'), _valueInteger: {id: 'keep'}}]},
      {linkId: 'null', type: 'integer', extension: [{url: url('maxValue')}]}
    ]);
    expect(source.item[1].maxLength).toBeNull();
    expect(source.item[1].extension[0].valueInteger).toBeNull();
  });

  it('should preserve empty numeric JSON strings through cleanup, autosave, and R4/R5 conversion', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'integer', type: 'integer', extension: [{url: url('maxValue'), valueInteger: '', id: 'integer'}]},
      {linkId: 'decimal', type: 'decimal', extension: [{url: url('minValue'), valueDecimal: '', id: 'decimal'}]},
      {linkId: 'length', type: 'string', maxLength: '', extension: [{url: url('minLength'), valueInteger: '', id: 'length'}]},
      {linkId: 'size', type: 'attachment', extension: [{url: url('maxSize'), valueDecimal: '', id: 'size'}]}
    ]};
    const original = structuredClone(source);
    for (const includeInactive of [false, true]) {
      const cleaned = Util.convertToQuestionnaireJSON(source, includeInactive);
      expect(cleaned.item).toEqual(original.item);
      const r5 = Util.convertQuestionnaire(cleaned, 'R5');
      expect(r5.item).toEqual(original.item);
      expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
      expect(source).toEqual(original);
    }
  });

  it('should preserve every competing value field through cleanup and conversion until import review', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'integer', type: 'integer', extension: [{url: url('maxValue'), valueDecimal: 20, valueInteger: 10}]},
      {linkId: 'invalid', type: 'integer', extension: [{url: url('maxValue'), valueInteger: 'bad', valueDecimal: 20}]},
      {linkId: 'missing-expected', type: 'integer', extension: [{url: url('maxValue'), valueDecimal: 20, valueString: '10'}]},
      {linkId: 'regex', type: 'string', extension: [{url: url('regex'), valueString: [], valueCode: 'abc'}]},
      {linkId: 'file', type: 'attachment', extension: [
        {url: url('mimeType'), valueString: 'application/pdf', valueCode: {}},
        {url: url('mimeType'), valueCode: 'image/png', valueString: ''}
      ]}
    ]};
    const original = structuredClone(source);
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual(original.item);
    const r5 = Util.convertQuestionnaire(source, 'R5');
    expect(r5.item).toEqual(original.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
    expect(source).toEqual(original);
  });

  for (const includeInactive of [false, true]) {
    for (const nested of [false, true]) {
      it(`should clean ${nested ? 'nested' : 'root'} null item properties in ${includeInactive ? 'draft' : 'external'} output`, () => {
        const question = {linkId: 'q', text: 'Keep this question', type: 'string', maxLength: 'bad',
          extension: [{url: url('minLength'), valueInteger: '-1', id: 'keep-metadata'}]};
        const source: any = {resourceType: 'Questionnaire', status: 'draft',
          item: nested ? [{...question, item: null}] : null};
        const original = structuredClone(source);
        const expected = nested ? {...source, item: [question]} : {resourceType: 'Questionnaire', status: 'draft'};

        expect(Util.convertToQuestionnaireJSON(source, includeInactive)).toEqual(expected);
        expect(source).toEqual(original);
        // Empty arrays and explicit null have the same cleaned representation.
        const empty = structuredClone(source);
        if (nested) empty.item[0].item = [];
        else empty.item = [];
        expect(Util.convertToQuestionnaireJSON(empty, includeInactive)).toEqual(expected);
      });
    }
  }

  it('should restore retained values when the operation leaves null child collections in its result', () => {
    const source: any = {resourceType: 'Questionnaire', item: [{
      linkId: 'q', type: 'string', maxLength: 'bad', item: null
    }]};
    const original = structuredClone(source);
    expect(Numeric.preserve(source, safe => safe)).toEqual(original);
    expect(source).toEqual(original);
  });

  it('should restore a retained maximum length to its own question after cleanup removes a preceding empty item', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {}, {linkId: 'A', type: 'string', maxLength: 'bad'}, {linkId: 'B', type: 'string', maxLength: 10}
    ]};
    const before = JSON.stringify(source);
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual(source.item.slice(1));
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should restore retained values after sibling reordering without overwriting another question', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'A', type: 'string', maxLength: 'bad'}, {linkId: 'B', type: 'string', maxLength: 10}
    ]};
    const before = JSON.stringify(source);
    const result = Numeric.preserve(source, safe => {
      safe.item.reverse();
      return safe;
    });
    expect(result.item).toEqual([source.item[1], source.item[0]]);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should skip removed and replaced questions instead of restoring their restrictions onto other items', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'A', type: 'string', maxLength: 'bad'}, {linkId: 'B', type: 'string', maxLength: 10}
    ]};
    expect(Numeric.preserve(source, safe => {
      safe.item.shift();
      return safe;
    }).item).toEqual([source.item[1]]);
    expect(Numeric.preserve(source, safe => {
      safe.item[0] = {linkId: 'A', type: 'string', maxLength: 5};
      return safe;
    }).item).toEqual([{linkId: 'A', type: 'string', maxLength: 5}, source.item[1]]);
  });

  it('should restore a retained value to its question after the operation changes its linkId', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'A', type: 'string', maxLength: 'bad'}
    ]};
    expect(Numeric.preserve(source, safe => {
      safe.item[0].linkId = 'renamed';
      return safe;
    }).item).toEqual([{linkId: 'renamed', type: 'string', maxLength: 'bad'}]);
  });

  it('should retain nested values and original FHIR fields after cleanup shifts parent and child positions', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{}, {
      linkId: 'group', type: 'group', item: [{}, {linkId: 'A', type: 'string', maxLength: 'bad', extension: [
        {url: url('minLength'), valueInteger: '-1', id: 'length'},
        {url: url('regex'), valueCode: '[abc', id: 'original-field'}
      ]}]
    }]};
    const before = JSON.stringify(source);
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual([{
      ...source.item[1], item: [source.item[1].item[1]]
    }]);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should restore numeric and repeatable MIME values to a question moved into another group', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'group-a', type: 'group', item: [{linkId: 'A', type: 'attachment', extension: [
        {url: url('maxSize'), valueDecimal: '-1 MB', id: 'size'},
        {url: url('mimeType'), valueCode: ' ', id: 'mime-space'},
        {url: url('mimeType'), valueCode: '\t', id: 'mime-tab'}
      ]}]},
      {linkId: 'group-b', type: 'group', item: [{linkId: 'B', type: 'attachment', extension: [
        {url: url('maxSize'), valueDecimal: 2048, id: 'valid-size'}
      ]}]}
    ]};
    const before = JSON.stringify(source);
    const result = Numeric.preserve(source, safe => {
      safe.item[1].item.unshift(safe.item[0].item.shift());
      safe.item.reverse();
      return safe;
    });
    expect(result.item[0].item).toEqual([source.item[0].item[0], source.item[1].item[0]]);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should not restore a removed question\'s value onto another question with the same linkId', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'duplicate', type: 'string', maxLength: 'bad'}, {linkId: 'duplicate', type: 'string', maxLength: 10}
    ]};
    expect(Numeric.preserve(source, safe => {
      safe.item.shift();
      return safe;
    }).item).toEqual([{linkId: 'duplicate', type: 'string', maxLength: 10}]);
  });

  it('should restore retained values to every copy the operation makes of a question', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'A', type: 'string', maxLength: 'bad'}
    ]};
    expect(Numeric.preserve(source, safe => {
      safe.item.push({...safe.item[0]});
      return safe;
    }).item).toEqual([source.item[0], source.item[0]]);
  });

  it('should restore values to questions without linkIds after reordering', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {type: 'string', maxLength: 'bad'}, {linkId: 'B', type: 'string', maxLength: 10}
    ]};
    expect(Numeric.preserve(source, safe => {
      safe.item.reverse();
      return safe;
    }).item).toEqual([source.item[1], source.item[0]]);
  });

  it('should retain values on questions with duplicate or missing linkIds through cleanup and R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'q1', type: 'integer', extension: [{url: url('maxValue'), valueInteger: '10abc', id: 'max'}]},
      {linkId: 'q1', type: 'string', maxLength: 5},
      {type: 'string', maxLength: 'bad'},
      {linkId: 'group', type: 'group', item: [
        {linkId: 'q1', type: 'string', extension: [{url: url('regex'), valueCode: '[abc'}]},
        {type: 'attachment', extension: [{url: url('mimeType'), valueCode: ' '}]}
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

  it('should keep original item ids and avoid colliding with them', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {id: 'lfb-retained-restriction-0', linkId: 'A', type: 'string', maxLength: 'bad'},
      {linkId: 'B', type: 'string', maxLength: 'bad'},
      {id: 'valid', linkId: 'C', type: 'string', maxLength: 10}
    ]};
    const before = JSON.stringify(source);
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual(source.item);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should let cleanup remove null items and extensions', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      null, {linkId: 'q', type: 'string'},
      {linkId: 'A', type: 'string', maxLength: 'bad', extension: [null, {url: url('regex'), valueCode: '[abc'}]}
    ]};
    expect(Util.convertToQuestionnaireJSON(source).item).toEqual([
      {linkId: 'q', type: 'string'},
      {linkId: 'A', type: 'string', maxLength: 'bad', extension: [{url: url('regex'), valueCode: '[abc'}]}
    ]);
  });

  it('should count signs and find an integer answer anywhere in the allowed range', () => {
    expect(Numeric.fitsLength(100, Numeric.INTEGER_MAX, 2, true)).toBeFalse();
    expect(Numeric.fitsLength(99, Numeric.INTEGER_MAX, 2, true)).toBeTrue();
    expect(Numeric.fitsLength(Numeric.INTEGER_MIN, -100, 3, true)).toBeFalse();
    expect(Numeric.fitsLength(Numeric.INTEGER_MIN, -99, 3, true)).toBeTrue();
    expect(Numeric.fitsLength(-100, -1, 2, true)).toBeTrue();
    expect(Numeric.fitsLength(0, 10, 3, true)).toBeTrue();
    expect(Numeric.fitsLength(Numeric.INTEGER_MIN, Numeric.INTEGER_MAX, 0, true)).toBeFalse();
    expect(Numeric.fitsLength(Numeric.INTEGER_MIN, Numeric.INTEGER_MIN, 11, true)).toBeTrue();
  });

  it('should account for fractional answers, exponent notation, and rounding at length boundaries', () => {
    for (const [minimum, maximum, length, expected] of [
      [100, Number.MAX_VALUE, 2, false],
      [100, Number.MAX_VALUE, 3, true],
      [1000, Number.MAX_VALUE, 3, true], // 1e3
      [1e10, Number.MAX_VALUE, 3, false], // Three characters can reach only 9e9.
      [1e10, Number.MAX_VALUE, 4, true],
      [0.1, 0.9, 1, false],
      [0.1, 0.9, 2, true], // .1
      [1.01, 1.02, 3, false],
      [1.01, 1.02, 4, true],
      [0.07, 0.07, 3, true],
      [0.099, 0.1, 2, true], // .1 fits although the lower bound does not.
      [0.0001, 0.01, 3, true], // A later power of ten (.01) has a shorter spelling.
      [0.0001, 0.0099, 3, false],
      [99.9, 100, 3, true],
      [-100, -100, 3, false],
      [-100, -1, 2, true],
      [-0.9, -0.1, 2, false],
      [-0.9, -0.1, 3, true], // -.1
      [Number.MIN_VALUE, Number.MIN_VALUE, 5, false],
      [Number.MIN_VALUE, Number.MIN_VALUE, 6, true], // 5e-324
      [Number.MAX_VALUE, Number.MAX_VALUE, 21, true],
      [0.0000010000000000000002, 0.0000010000000000000002, 25, true],
      [1.2345, 1.2345, Numeric.INTEGER_MAX, true]
    ] as const) {
      expect(Numeric.fitsLength(minimum, maximum, length, false))
        .withContext(`${minimum} through ${maximum}, length ${length}`).toBe(expected);
    }
  });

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

  it('should retain numeric JSON strings and their metadata through cleanup and R4/R5 conversion', () => {
    const original: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'integer', type: 'integer', extension: [{url: url('maxValue'), valueInteger: '10', id: 'bound'}]},
      {linkId: 'decimal', type: 'decimal', extension: [{url: url('minValue'), valueDecimal: '1.5'}]},
      {linkId: 'length', type: 'string', maxLength: '20', extension: [{url: url('minLength'), valueInteger: '0'}]},
      {linkId: 'size', type: 'attachment', extension: [{url: url('maxSize'), valueDecimal: '1024'}]}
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

  it('should retain whitespace-only regex patterns through cleanup and R4/R5 conversion', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      linkId: 'group', type: 'group', item: [' ', '\t', ' \t\r\n'].flatMap((valueString, index) =>
        ['string', 'text'].map(type => ({
          linkId: `${type}-${index}`, type,
          extension: [{url: url('regex'), valueString, id: `pattern-${index}`}]
        })))
    }]};
    const before = JSON.stringify(source);
    const cleaned = Util.convertToQuestionnaireJSON(source);
    expect(cleaned.item).toEqual(source.item);
    const r5 = Util.convertQuestionnaire(cleaned, 'R5');
    expect(r5.item).toEqual(source.item);
    expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(source.item);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('should retain invalid regex and MIME containers through cleanup and R4/R5 conversion', () => {
    const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      ...[[], {}, {empty: []}].flatMap((value, index) => ['string', 'text'].map(type => ({
        linkId: `${type}-${index}`, type,
        extension: [{url: url('regex'), valueString: value, id: `regex-${type}-${index}`}]
      }))),
      {linkId: 'file', type: 'attachment', extension: [
        {url: url('mimeType'), valueCode: [], id: 'array'},
        {url: url('mimeType'), valueCode: 'application/pdf', id: 'valid'},
        {url: url('mimeType'), valueCode: {}, id: 'object'},
        {url: url('mimeType'), valueCode: {empty: []}, id: 'nested'}
      ]}
    ]};
    const original = structuredClone(source);
    for (const includeInactive of [false, true]) {
      const cleaned = Util.convertToQuestionnaireJSON(source, includeInactive);
      expect(cleaned.item).toEqual(original.item);
      const r5 = Util.convertQuestionnaire(cleaned, 'R5');
      expect(r5.item).toEqual(original.item);
      expect(Util.convertQuestionnaire(r5, 'R4').item).toEqual(original.item);
      expect(source).toEqual(original);
    }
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
