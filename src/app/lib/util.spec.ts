import {Util} from './util';
import {TestBed} from "@angular/core/testing";
import {HttpClient, provideHttpClient, withXhr} from "@angular/common/http";

declare var LForms: any;

describe('Util', () => {
  it('should traverse to ancestors', () => {
    const e = 'x';
    const d: any = {e};
    const c: any = {d};
    const b: any = {c};
    const a: any = {b};
    b.parent = a;
    c.parent = b;
    d.parent = c;

    let reply = Util.traverseAncestors(d, (n) => {return true});
    expect(reply).toEqual([d, c, b, a]);
    reply = Util.traverseAncestors(d, (n) => {return n !== c});
    expect(reply).toEqual([d, c]);
    reply = Util.traverseAncestors(b, (n) => {return true});
    expect(reply).toEqual([b, a]);
  });

  it('should reject file names', () => {
    expect(Util.validateFile(<File>null)).toBeNull();
    expect(Util.validateFile(<File>{name: null})).toBeNull();
    expect(Util.validateFile(<File>{name: '~a.a'})).toBeNull();
    expect(Util.validateFile(<File>{name: '.a.a'})).toBeNull();
    expect(Util.validateFile(<File>{name: '/a.a'})).toBeNull();
    expect(Util.validateFile(<File>{name: 'a\\a'})).toBeNull();
  });

  it('should accept file names', () => {
    expect(Util.validateFile(<File>{name: 'a.a'})).toBeDefined();
    expect(Util.validateFile(<File>{name: 'aa'})).toBeDefined();
    expect(Util.validateFile(<File>{name: 'a a'})).toBeDefined();
    expect(Util.validateFile(<File>{name: 'A b.c'})).toBeDefined();
  });

  it('should replace anchor tags with replaceWith text', () => {
    const str = `See the <a class="lfb-ngb-tooltip-link" target="_blank" (click)="eclTooltipClose($event)" ` +
                `href="https://confluence.ihtsdotools.org/display/DOCECL">ECL documentation</a> for more information, or ` +
                `try the ECL Builder in the <a class="lfb-ngb-tooltip-link" target="_blank" (click)="eclTooltipClose($event)" ` +
                `href="https://browser.ihtsdotools.org/?perspective=full&languages=en">SNOMED CT Browser</a>. ` +
                `In the browser, under the 'Expression Constraint Queries' tab, click the 'ECL Builder' button.`
    const strNoAnchors = `Questions with the group should be listed sequentially`;

    const replaceWith1 = 'Link:';
    const replaceWith2 = ' link';
    const target1 = `See the Link:ECL documentation for more information, or try the ECL Builder in the Link:SNOMED CT Browser. ` +
                    `In the browser, under the 'Expression Constraint Queries' tab, click the 'ECL Builder' button.`;
    const target2 = `See the ECL documentation link for more information, or try the ECL Builder in the SNOMED CT Browser link. ` +
                    `In the browser, under the 'Expression Constraint Queries' tab, click the 'ECL Builder' button.`;

    expect(Util.removeAnchorTagFromString(str, replaceWith1, 'before')).toBe(target1);
    expect(Util.removeAnchorTagFromString(str, replaceWith2, 'after')).toBe(target2);
    expect(Util.removeAnchorTagFromString(strNoAnchors, replaceWith1, 'before')).toBe(strNoAnchors);

  });

  it('should convert lforms units to FHIR extensions', () => {
    const testCases = [{
      dataType: 'quantity',
      lformsUnits: [{unit: 'kg'}, {unit: '[lb_av]'}],
      fhirExtensions: [{
        url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-unitOption',
        valueCoding: {
          code: 'kg',
          system: 'http://unitsofmeasure.org',
          display: 'kilogram'
        }
      }, {
        url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-unitOption',
        valueCoding: {
          code: '[lb_av]',
          system: 'http://unitsofmeasure.org',
          display: 'pound'
        }
      }]
    }, {
      dataType: 'decimal',
      lformsUnits: [{unit: 'kg'}, {unit: '[lb_av]'}],
      fhirExtensions: [{
        url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-unit',
        valueCoding: {
          code: 'kg',
          system: 'http://unitsofmeasure.org',
          display: 'kilogram'
        }
      }]
    }, {
      dataType: 'integer',
      lformsUnits: [{unit: '[lb_av]'}, {unit: 'kg'}],
      fhirExtensions: [{
        url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-unit',
        valueCoding: {
          code: '[lb_av]',
          system: 'http://unitsofmeasure.org',
          display: 'pound'
        }
      }]
    }];

    testCases.forEach((tCase) => {
      expect(Util.convertUnitsToExtensions(tCase.lformsUnits, tCase.dataType)).toEqual(tCase.fhirExtensions);
    });
  });

  it('should convert R5 features to R4', () => {
    const testCases: any [] = [
      {
        convertTo: 'R4',
        questionnaire: {
          resourceType: 'Questionnaire',
          status: 'draft',
          meta: {
            tag: [
              {
                code: 'should-exist'
              }
            ]
          },
          item: [
            {
              linkId: '1',
              type: 'coding',
              answerOption: [
                {valueCoding: {code: 'c1', display: 'd1', system: 's1'}}
              ],
              answerConstraint: 'optionsOrType'
            }
          ]
        },
        assertions: {
          type: 'open-choice',
        }
      }
    ];

    testCases.forEach((tCase) => {
      const convertedQ = Util.convertQuestionnaire(tCase.questionnaire, tCase.convertTo);
      const assertions = Object.keys(tCase.assertions);
      assertions.forEach(assertion => {
        expect(convertedQ.item[0][assertion]).toEqual(tCase.assertions[assertion]);
      });

      expect(convertedQ.meta.tag.length).toEqual(1);
      expect(convertedQ.meta.tag[0].code).toEqual('should-exist');
    });
  });

  it('should preserve template extraction resources and annotations during version conversion', () => {
    const templateExtractUrl = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-templateExtract';
    const templateValueUrl = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-templateExtractValue';
    const questionnaire: any = {
      resourceType: 'Questionnaire',
      status: 'draft',
      meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire']},
      contained: [{
        resourceType: 'Observation',
        id: 'observation-template',
        status: 'final',
        code: {text: 'Measurement'},
        _valueString: {
          extension: [{url: templateValueUrl, valueString: 'answer.value.first()'}]
        }
      }],
      item: [{
        linkId: 'measurement',
        text: 'Measurement',
        type: 'string',
        extension: [{
          url: templateExtractUrl,
          extension: [{url: 'template', valueReference: {reference: '#observation-template'}}]
        }]
      }]
    };

    const convertedToR5: any = Util.convertQuestionnaire(questionnaire, 'R5');
    const convertedBackToR4: any = Util.convertQuestionnaire(convertedToR5, 'R4');

    [convertedToR5, convertedBackToR4].forEach(converted => {
      expect(converted.item[0].extension[0]).toEqual(questionnaire.item[0].extension[0]);
      expect(converted.contained[0]._valueString.extension[0]).toEqual({
        url: templateValueUrl,
        valueString: 'answer.value.first()'
      });
    });
  });

  it('should apply R4/STU3 choice-layout compatibility without changing the source', () => {
    const choiceOrientation = {
      url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-choiceOrientation',
      valueCode: 'horizontal'
    };
    const columnCount = {
      url: 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-columnCount',
      valuePositiveInt: 3
    };
    const legacyColumnCount = {
      url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-columnCount',
      valuePositiveInt: 2
    };
    const questionnaire: any = {
      resourceType: 'Questionnaire',
      status: 'draft',
      item: [
        {
          linkId: 'choice',
          type: 'choice',
          extension: [choiceOrientation, columnCount]
        },
        {
          linkId: 'string',
          type: 'string',
          extension: [choiceOrientation, columnCount, legacyColumnCount],
          item: [{
            linkId: 'nested-integer',
            type: 'integer',
            extension: [choiceOrientation]
          }]
        }
      ]
    };

    const cleanedR4 = Util.removeInvalidChoiceLayoutExtensions(questionnaire, 'R4');
    const cleanedStu3 = Util.removeInvalidChoiceLayoutExtensions(questionnaire, 'STU3');

    expect(cleanedR4.item[0].extension).toEqual([choiceOrientation, columnCount]);
    expect(cleanedR4.item[1].extension).toEqual([columnCount, legacyColumnCount]);
    expect(cleanedR4.item[1].item[0].extension).toBeUndefined();
    expect(cleanedStu3.item[0].extension).toEqual([choiceOrientation, columnCount]);
    expect(cleanedStu3.item[1].extension).toBeUndefined();
    expect(cleanedStu3.item[1].item[0].extension).toBeUndefined();
    expect(questionnaire.item[1].extension).toEqual([choiceOrientation, columnCount, legacyColumnCount]);
    expect(questionnaire.item[1].item[0].extension).toEqual([choiceOrientation]);
  });

  it('should check for empty answer options', () => {

    const answerOption = [
      {
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/itemWeight",
            "valueDecimal": 1
          }
        ],
        "valueCoding": {
          "system": "1",
          "code": "1",
          "display": "a1"
        }
      },
      {
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/itemWeight",
            "valueDecimal": 2
          }
        ],
        "valueCoding": {
          "system": "2",
          "code": "2",
          "display": "a2"
        }
      },
      {
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/itemWeight",
            "valueDecimal": 3
          }
        ],
        "valueCoding": {
          "system": "3",
          "code": "3",
          "display": "a3"
        }
      }
    ];
    const emptyAnswerOption = [
      {
        "extension": [],
      }
    ];
    const emptyAnswerOption2 = [
      {
        "extension": [],
        "valueCoding": {}
      },
    ];
    const emptyAnswerOption3 = [
      {
        "extension": [],
        "valueCoding": {}
      },
      {
        "extension": [],
        "valueCoding": {}
      }
    ];
    const emptyAnswerOption4 = [
      {
        "extension": [],
        "valueCoding": {}
      },
      {
        "extension": [
          {
            "url": "http://hl7.org/fhir/StructureDefinition/itemWeight",
            "valueDecimal": 3
          }
        ],
        "valueCoding": {
          "system": "3",
          "code": "3",
          "display": "a3"
        }
      }
    ];
    expect(Util.isEmptyAnswerOptionForType(null, "coding")).toBe(true);
    expect(Util.isEmptyAnswerOptionForType([], "coding")).toBe(true);

    expect(Util.isEmptyAnswerOptionForType(answerOption, "coding")).toBe(false);
    expect(Util.isEmptyAnswerOptionForType(emptyAnswerOption, "coding")).toBe(true);
    expect(Util.isEmptyAnswerOptionForType(emptyAnswerOption2, "coding")).toBe(true);
    expect(Util.isEmptyAnswerOptionForType(emptyAnswerOption3, "coding")).toBe(true);
    expect(Util.isEmptyAnswerOptionForType(emptyAnswerOption4, "coding")).toBe(false);
  });

  it('should map attachment enableWhen answers to answerBoolean', () => {
    expect(Util.getValueFieldName('attachment')).toBe('valueAttachment');
    expect(Util.getValueDataTypeName('attachment')).toBe('valueAttachment');
    expect(Util.getAnswerFieldName('attachment')).toBe('answerBoolean');
  });

  it('should detect empty/non-empty attachment initial values', () => {
    expect(Util.isEmptyInitialForType(null, 'attachment')).toBe(true);
    expect(Util.isEmptyInitialForType([], 'attachment')).toBe(true);
    expect(Util.isEmptyInitialForType([{}], 'attachment')).toBe(true);
    expect(Util.isEmptyInitialForType(
      [{valueAttachment: {url: 'http://example.org/file.pdf'}}], 'attachment')).toBe(false);
  });

  it('should extract FHIR type from field name', () => {
    const testCases = [
      {prefix: 'value', primitive: true, fieldName: 'valueString', expectedType: 'string'},
      {prefix: 'answer', primitive: true, fieldName: 'answerDate', expectedType: 'date'},
      {prefix: 'answer', primitive: false, fieldName: 'answerCoding', expectedType: 'Coding'},
      {prefix: 'value', primitive: false, fieldName: 'valueAddress', expectedType: 'Address'},
      {prefix: '', primitive: false, fieldName: 'SomeType', expectedType: 'SomeType'},
      {prefix: '', primitive: true, fieldName: 'SomeType', expectedType: 'someType'},
      {prefix: '', primitive: true, fieldName: '', expectedType: ''},
      {prefix: 'xxx', primitive: true, fieldName: 'Xyz', expectedType: null},
      {prefix: 'xxx', primitive: false, fieldName: 'abc', expectedType: null},
      {prefix: '', primitive: true, fieldName: null, expectedType: null},
    ];

    testCases.forEach((testCase) => {
      expect(Util.extractFhirType(testCase.prefix, testCase.fieldName, testCase.primitive)).toBe(testCase.expectedType);
    });
  });

  it('should load JSON5 files', async () => {
    TestBed.configureTestingModule({providers: [provideHttpClient(withXhr())]});
    const httpClient = TestBed.inject(HttpClient);
    const json5Files = ['assets/ngx-item.schema.json5', 'assets/ngx-fl.schema.json5'];

    const results = await Util.loadJson5Assets(httpClient, json5Files);
    const itemSchema = results[json5Files[0]];
    const flSchema = results[json5Files[1]];
    expect(itemSchema.properties.linkId.type).toBe('string');
    expect(flSchema.properties.resourceType.enum).toEqual(['Questionnaire']);
  });

  describe('Contained resources in questionnaire JSON', () => {
    const templateExtractValue = {
      extension: [{
        url: 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-templateExtractValue',
        valueString: "item.where(linkId='g').answer.value"
      }]
    };

    it('should keep null placeholders and remove only __$ fields in opaque resources', () => {
      const patient = {
        resourceType: 'Patient',
        id: 'pt',
        __$fhirVersionInfo: {version: 'R5'},
        name: [{given: ['Fixed', null], _given: [null, templateExtractValue], family: ''}]
      };
      const questionnaire = {resourceType: 'Questionnaire', status: 'draft', contained: [patient]};

      const result = Util.convertToQuestionnaireJSON(questionnaire);

      expect(result.contained).toEqual([{
        resourceType: 'Patient',
        id: 'pt',
        name: [{given: ['Fixed', null], _given: [null, templateExtractValue], family: ''}]
      }]);
      expect(patient.__$fhirVersionInfo).toEqual({version: 'R5'}); // Source is unchanged.
    });

    it('should prune contained ValueSets and drop empty resources, keeping the order', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        contained: [
          {resourceType: 'ValueSet', id: 'vs1', status: '', compose: {include: [{system: 'http://x', concept: [null, {code: 'a'}]}]}},
          {},
          null,
          {resourceType: 'Observation', id: 'obs', note: [null, {text: 'n'}]}
        ]
      };

      const result = Util.convertToQuestionnaireJSON(questionnaire);

      expect(result.contained).toEqual([
        {resourceType: 'ValueSet', id: 'vs1', compose: {include: [{system: 'http://x', concept: [{code: 'a'}]}]}},
        {resourceType: 'Observation', id: 'obs', note: [null, {text: 'n'}]}
      ]);
    });

    it('should omit contained when no resource remains', () => {
      const result = Util.convertToQuestionnaireJSON({resourceType: 'Questionnaire', status: 'draft', contained: [{}]});
      expect(result.contained).toBeUndefined();
    });

    it('should apply restriction cleanup only to the edited Questionnaire while keeping contained content opaque', () => {
      const restriction = {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: '10abc'};
      const item = {
        linkId: 'q', type: 'integer', answerOption: [{valueInteger: 5}],
        maxLength: 3, extension: [restriction]
      };
      const contained = {
        resourceType: 'Questionnaire', id: 'template', status: 'draft',
        __$fhirVersionInfo: {version: 'R4'},
        item: [{...item, __$isAnswerList: true}],
        derivedFrom: [null, 'http://example.org/base'],
        _derivedFrom: [{id: 'note'}, null]
      };
      const source = {resourceType: 'Questionnaire', status: 'draft', item: [item], contained: [contained]};
      const original = structuredClone(source);
      const expectedContained = structuredClone(contained);
      delete expectedContained.__$fhirVersionInfo;
      delete expectedContained.item[0].__$isAnswerList;

      for(const includeInactive of [false, true]) {
        const result = Util.convertToQuestionnaireJSON(source, includeInactive);

        expect(result.contained).toEqual([expectedContained]);
        expect(result.item[0]).toEqual(includeInactive ? item : {
          linkId: 'q', type: 'integer', answerOption: [{valueInteger: 5}]
        });
        expect(source).toEqual(original);
      }
    });

    it('should convert a single contained resource for display', () => {
      expect(Util.convertContainedResourceToJSON(
        {resourceType: 'Patient', id: 'pt', __$resourceDisplay: 'x', name: [{given: [null, 'Alice']}]}
      )).toEqual({resourceType: 'Patient', id: 'pt', name: [{given: [null, 'Alice']}]});
      expect(Util.convertContainedResourceToJSON(
        {resourceType: 'ValueSet', id: 'vs', status: '', __$fhirVersionInfo: {version: 'R5'}}
      )).toEqual({resourceType: 'ValueSet', id: 'vs'});
    });
  });

  describe('disabledDisplay in questionnaire JSON', () => {
    const ewExpressionUrl = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-enableWhenExpression';
    const exportItem = (item) => Util.convertToQuestionnaireJSON(
      {resourceType: 'Questionnaire', status: 'draft', item: [{linkId: '1', text: 'Item', type: 'string', ...item}]}
    ).item[0];

    it('should keep disabledDisplay with a valid enableWhen', () => {
      const result = exportItem({
        enableWhen: [{question: '0', operator: 'exists', answerBoolean: true}],
        disabledDisplay: 'hidden'
      });
      expect(result.disabledDisplay).toBe('hidden');
    });

    it('should keep disabledDisplay with an enableWhen expression', () => {
      const result = exportItem({
        extension: [{url: ewExpressionUrl, valueExpression: {language: 'text/fhirpath', expression: '%a > 1'}}],
        disabledDisplay: 'protected'
      });
      expect(result.disabledDisplay).toBe('protected');
    });

    it('should remove disabledDisplay without a condition', () => {
      expect(exportItem({disabledDisplay: 'hidden'}).disabledDisplay).toBeUndefined();
      // Incomplete enableWhen entries are removed, which leaves no condition.
      expect(exportItem({
        enableWhen: [{question: '0', operator: '='}],
        disabledDisplay: 'hidden'
      }).disabledDisplay).toBeUndefined();
      // An enableWhen expression without expression text is not a condition.
      expect(exportItem({
        extension: [{url: ewExpressionUrl, valueExpression: {language: 'text/fhirpath', expression: ' '}}],
        disabledDisplay: 'hidden'
      }).disabledDisplay).toBeUndefined();
    });
  });

  describe('Null placeholders in repeating primitive fields', () => {
    const note = (text: string) => ({extension: [{url: 'http://example.org/note', valueString: text}]});

    it('should keep nulls that align primitive values with their extensions', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: [null, 'http://example.org/Questionnaire/base'],
        _derivedFrom: [note('first'), null],
        item: [{
          linkId: 'q1',
          type: 'string',
          extension: [{
            url: 'http://example.org/name',
            valueHumanName: {given: ['Fixed', null], _given: [null, note('second')]}
          }]
        }],
        contained: [{
          resourceType: 'ValueSet',
          id: 'vs',
          compose: {include: [{valueSet: ['http://example.org/vs1', null], _valueSet: [null, note('third')]}]}
        }]
      };

      const result = Util.convertToQuestionnaireJSON(questionnaire);

      expect(result.derivedFrom).toEqual(questionnaire.derivedFrom);
      expect(result._derivedFrom).toEqual(questionnaire._derivedFrom);
      expect(result.item[0].extension[0].valueHumanName)
        .toEqual({given: ['Fixed', null], _given: [null, note('second')]});
      expect(result.contained[0].compose.include[0])
        .toEqual({valueSet: ['http://example.org/vs1', null], _valueSet: [null, note('third')]});
    });

    it('should remove only the entries that are empty in both arrays', () => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: ['http://example.org/a', null, '', 'http://example.org/b'],
        _derivedFrom: [null, {}, null, note('b')]
      };

      const result = Util.convertToQuestionnaireJSON(questionnaire);

      expect(result.derivedFrom).toEqual(['http://example.org/a', 'http://example.org/b']);
      expect(result._derivedFrom).toEqual([null, note('b')]);
    });

    it('should keep an all-null value array that has extensions', () => {
      const result = Util.convertToQuestionnaireJSON({
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: [null],
        _derivedFrom: [note('only')]
      });

      expect(result.derivedFrom).toEqual([null]);
      expect(result._derivedFrom).toEqual([note('only')]);
    });

    it('should remove an extension array without extensions, and pad a shorter one', () => {
      const result = Util.convertToQuestionnaireJSON({
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: ['http://example.org/a', 'http://example.org/b'],
        _derivedFrom: [null, {extension: []}],
        subjectType: ['Patient', 'Group'],
        _subjectType: [note('patient')]
      });

      expect(result.derivedFrom).toEqual(['http://example.org/a', 'http://example.org/b']);
      expect(result._derivedFrom).toBeUndefined();
      expect(result.subjectType).toEqual(['Patient', 'Group']);
      expect(result._subjectType).toEqual([note('patient'), null]);
    });

    it('should still remove nulls from arrays without an extension array', () => {
      const result = Util.convertToQuestionnaireJSON({
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: ['http://example.org/a', null, 'http://example.org/b']
      });

      expect(result.derivedFrom).toEqual(['http://example.org/a', 'http://example.org/b']);
    });

    it('should keep nulls aligned with elements that have an id, with or without extensions', () => {
      const result = Util.convertToQuestionnaireJSON({
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: [null, 'http://example.org/a', null],
        _derivedFrom: [{id: 'd1'}, null, {id: 'd3', ...note('third')}],
        subjectType: ['Patient', null],
        _subjectType: [null, {id: 's2'}]
      });

      expect(result.derivedFrom).toEqual([null, 'http://example.org/a', null]);
      expect(result._derivedFrom).toEqual([{id: 'd1'}, null, {id: 'd3', ...note('third')}]);
      expect(result.subjectType).toEqual(['Patient', null]);
      expect(result._subjectType).toEqual([null, {id: 's2'}]);
    });

    it('should treat an element with an empty id and no extensions as empty', () => {
      const result = Util.convertToQuestionnaireJSON({
        resourceType: 'Questionnaire',
        status: 'draft',
        derivedFrom: [null, 'http://example.org/a'],
        _derivedFrom: [{id: ''}, {id: '', extension: []}]
      });

      expect(result.derivedFrom).toEqual(['http://example.org/a']);
      expect(result._derivedFrom).toBeUndefined();
    });

    it('should keep aligned nulls when eliminating empty fields of an extension', () => {
      const extension = {
        url: 'http://example.org/name',
        valueHumanName: {family: '', given: [null, 'Alice', null], _given: [note('first'), null, null]}
      };

      Util.eliminateEmptyFields(extension);

      expect(extension).toEqual({
        url: 'http://example.org/name',
        valueHumanName: {given: [null, 'Alice'], _given: [note('first'), null]}
      } as any);
    });

    it('should keep nulls aligned with id-only elements when eliminating empty fields', () => {
      const extension = {
        url: 'http://example.org/name',
        valueHumanName: {given: ['Alice', null], _given: [null, {id: 'g2'}]}
      };

      Util.eliminateEmptyFields(extension);

      expect(extension).toEqual({
        url: 'http://example.org/name',
        valueHumanName: {given: ['Alice', null], _given: [null, {id: 'g2'}]}
      } as any);
    });

    it('should detect the FHIR version of a questionnaire with null placeholders and no profile', () => {
      const questionnaire: any = {
        resourceType: 'Questionnaire',
        status: 'draft',
        subjectType: ['Patient', null],
        _subjectType: [null, {id: 's2'}],
        item: [{
          linkId: 'q1',
          type: 'string',
          extension: [{
            url: 'http://example.org/name',
            valueHumanName: {given: ['Alice', null], _given: [null, note('second')]}
          }]
        }]
      };
      const original = structuredClone(questionnaire);

      // LForms.Util.guessFHIRVersion() fails on nulls.
      expect(() => LForms.Util.guessFHIRVersion(structuredClone(questionnaire))).toThrowError(TypeError);
      expect(Util.detectFHIRVersion(questionnaire)).toBe(LForms.Util.guessFHIRVersion(Util.copyWithoutNulls(original)));
      expect(questionnaire).toEqual(original);
    });

    it('should copy a JSON value without nulls', () => {
      expect(Util.copyWithoutNulls({a: [null, 'x', {b: null, c: [1, null]}], d: null, e: 0, f: false}))
        .toEqual({a: ['x', {c: [1]}], e: 0, f: false});
    });
  });

  describe('removeValueChoices', () => {
    const metadata = {id: 'm1'};

    it('should remove the other value[x] fields with their element fields', () => {
      const extension: any = {
        url: 'http://example.org/x', id: 'ext',
        valueString: 'a', _valueString: metadata, valueInteger: 1, _valueInteger: {id: 'm2'}, _valueCode: metadata
      };

      expect(Util.removeValueChoices(extension, 'valueInteger'))
        .toEqual({url: 'http://example.org/x', id: 'ext', valueInteger: 1, _valueInteger: {id: 'm2'}});
    });

    it('should remove all value[x] fields and element fields when no value[x] is kept', () => {
      expect(Util.removeValueChoices({url: 'u', valueString: 'a', _valueString: metadata, extension: []} as any))
        .toEqual({url: 'u', extension: []});
    });
  });

  describe('FHIR Field Ordering', () => {
    it('should order root Questionnaire fields according to FHIR canonical order', () => {
      const unorderedQ = {
        item: [],
        title: 'Test Form',
        id: 'test-123',
        resourceType: 'Questionnaire',
        status: 'draft',
        version: '1.0.0',
        url: 'http://example.com/questionnaire',
        name: 'TestQuestionnaire',
        description: 'A test questionnaire'
      };

      const ordered = Util.orderQuestionnaireFields(unorderedQ);

      const keys = Object.keys(ordered);
      const expectedOrder = ['resourceType', 'id', 'url', 'version', 'name', 'title', 'status', 'description', 'item'];

      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should order nested QuestionnaireItem fields according to canonical order', () => {
      const item = {
        item: [],
        initial: [],
        text: 'Question 1',
        linkId: 'q1',
        type: 'string',
        id: 'item-1',
        required: false,
        readOnly: false
      };

      const ordered = Util.orderQuestionnaireFields(item, 'QuestionnaireItem');

      const keys = Object.keys(ordered);
      const expectedOrder = ['id', 'linkId', 'text', 'type', 'required', 'readOnly', 'initial', 'item'];
      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should order EnableWhen fields according to canonical order', () => {
      const enableWhen = {
        question: 'q1',
        operator: '=',
        answerString: 'yes',
        id: 'ew-1',
        extension: []
      };

      const ordered = Util.orderQuestionnaireFields(enableWhen, 'EnableWhen');

      const keys = Object.keys(ordered);
      const expectedOrder = ['id', 'extension', 'question', 'operator', 'answerString'];
      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should order AnswerOption fields according to canonical order', () => {
      const answerOption = {
        valueCoding: { code: 'A', system: 'http://example.com', display: 'Option A' },
        initialSelected: true,
        id: 'ao-1',
        extension: []
      };

      const ordered = Util.orderQuestionnaireFields(answerOption, 'AnswerOption');

      const keys = Object.keys(ordered);
      const expectedOrder = ['id', 'extension', 'valueCoding', 'initialSelected'];
      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should order Initial fields according to canonical order', () => {
      const initial = {
        valueString: 'default value',
        id: 'init-1',
        extension: []
      };

      const ordered = Util.orderQuestionnaireFields(initial, 'Initial');

      const keys = Object.keys(ordered);
      const expectedOrder = ['id', 'extension', 'valueString'];
      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should append unknown fields at the end after known fields in alphabetical order', () => {
      const item = {
        'unknownField2': 'unknown',
        'customExtension': { url: 'http://custom.com', valueString: 'custom' },
        'linkId': 'q1',
        'unknownField1': 'unknown',
        'type': 'string',
        'text': 'Question 1'
      };

      const ordered = Util.orderQuestionnaireFields(item, 'QuestionnaireItem');

      const keys = Object.keys(ordered);
      const expectedOrder = ['linkId', 'text', 'type', 'customExtension', 'unknownField1', 'unknownField2'];
      expectedOrder.forEach((key, index) => {
        expect(keys[index]).toBe(key);
      });
    });

    it('should recursively order nested items in a Questionnaire', () => {
      const q = {
        resourceType: 'Questionnaire',
        title: 'Test',
        status: 'draft',
        item: [
          {
            type: 'group',
            text: 'Group 1',
            linkId: 'g1',
            item: [
              {
                type: 'string',
                text: 'Item 1.1',
                linkId: 'i1.1'
              }
            ]
          }
        ]
      };

      const ordered = Util.orderQuestionnaireFields(q);

      // Check root level ordering
      const rootKeys = Object.keys(ordered);
      ['resourceType', 'title', 'status', 'item'].forEach((key, index) => {
        expect(rootKeys[index]).toBe(key);
      });

      // Check nested item ordering
      const nestedKeys = Object.keys(ordered.item[0]);
      ['linkId', 'text', 'type', 'item'].forEach((key, index) => {
        expect(nestedKeys[index]).toBe(key);
      });

      // Check deeply nested item
      const deepKeys = Object.keys(ordered.item[0].item[0]);
      ['linkId', 'text', 'type'].forEach((key, index) => {
        expect(deepKeys[index]).toBe(key);
      });
    });

    it('should recursively order enableWhen in nested items', () => {
      const q = {
        resourceType: 'Questionnaire',
        title: 'Test',
        status: 'draft',
        item: [
          {
            linkId: 'q1',
            type: 'choice',
            text: 'Question 1',
            enableWhen: [
              {
                operator: '=',
                question: 'q0',
                answerString: 'yes',
                id: 'ew-1'
              }
            ]
          }
        ]
      };

      const ordered = Util.orderQuestionnaireFields(q);
      const ewKeys = Object.keys(ordered.item[0].enableWhen[0]);
      ['id', 'question', 'operator', 'answerString'].forEach((key, index) => {
        expect(ewKeys[index]).toBe(key);
      });
    });

    it('should recursively order answerOption in items', () => {
      const q = {
        resourceType: 'Questionnaire',
        title: 'Test',
        status: 'draft',
        item: [
          {
            linkId: 'q1',
            type: 'choice',
            text: 'Question 1',
            answerOption: [
              {
                initialSelected: true,
                valueCoding: { code: 'A', system: 'http://example.com' },
                id: 'ao-1'
              }
            ]
          }
        ]
      };

      const ordered = Util.orderQuestionnaireFields(q);
      const aoKeys = Object.keys(ordered.item[0].answerOption[0]);
      ['id', 'valueCoding', 'initialSelected'].forEach((key, index) => {
        expect(aoKeys[index]).toBe(key);
      });
    });

    it('should recursively order initial in items', () => {
      const q = {
        resourceType: 'Questionnaire',
        title: 'Test',
        status: 'draft',
        item: [
          {
            linkId: 'q1',
            type: 'string',
            text: 'Question 1',
            initial: [
              {
                valueString: 'default',
                id: 'init-1'
              }
            ]
          }
        ]
      };

      const ordered = Util.orderQuestionnaireFields(q);
      const initKeys = Object.keys(ordered.item[0].initial[0]);
      ['id', 'valueString'].forEach((key, index) => {
        expect(initKeys[index]).toBe(key);
      });
    });

    it('should handle empty objects gracefully', () => {
      const empty = {};
      const ordered = Util.orderQuestionnaireFields(empty);
      expect(ordered).toEqual({});
    });

    it('should handle null and non-object inputs gracefully', () => {
      expect(Util.orderQuestionnaireFields(null)).toBeNull();
      expect(Util.orderQuestionnaireFields(undefined)).toBeUndefined();
      expect(Util.orderQuestionnaireFields('string')).toBe('string');
      expect(Util.orderQuestionnaireFields(123)).toBe(123);
    });

    it('should handle unknown element types gracefully', () => {
      const obj = { field1: 'value1', field2: 'value2' };
      const ordered = Util.orderQuestionnaireFields(obj, 'UnknownType');
      expect(ordered).toEqual(obj);
    });
  });

  describe('getItemsMissingPreferredTerminologyServer', () => {
    const TS_URL = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-preferredTerminologyServer';
    const tsExt = { url: TS_URL, valueUrl: 'https://example.org/fhir' };

    it('returns no linkIds when there are no items', () => {
      expect(Util.getItemsMissingPreferredTerminologyServer({} as any)).toEqual([]);
      expect(Util.getItemsMissingPreferredTerminologyServer({ item: [] } as any)).toEqual([]);
    });

    it('returns no linkIds when no item uses an answerValueSet', () => {
      const q: any = { item: [{ linkId: '1', type: 'string' }] };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual([]);
    });

    it('returns the linkId when an external answerValueSet has no terminology server', () => {
      const q: any = { item: [{ linkId: '1', type: 'choice', answerValueSet: 'http://example.org' }] };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual(['1']);
    });

    it('returns no linkIds when a contained (#) answerValueSet is used', () => {
      const q: any = { item: [{ linkId: '1', type: 'choice', answerValueSet: '#vs1' }] };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual([]);
    });

    it('returns no linkIds when the questionnaire root provides a terminology server', () => {
      const q: any = { extension: [tsExt], item: [{ linkId: '1', type: 'choice', answerValueSet: 'http://example.org' }] };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual([]);
    });

    it('returns no linkIds when the item itself provides a terminology server', () => {
      const q: any = { item: [{ linkId: '1', type: 'choice', answerValueSet: 'http://example.org', extension: [tsExt] }] };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual([]);
    });

    it('returns no linkIds when an ancestor group provides a terminology server for a nested item', () => {
      const q: any = {
        item: [{
          linkId: 'g', type: 'group', extension: [tsExt],
          item: [{ linkId: '1', type: 'choice', answerValueSet: 'http://example.org' }]
        }]
      };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual([]);
    });

    it('returns the nested linkId when a nested item has an external answerValueSet and no server in scope', () => {
      const q: any = {
        item: [{
          linkId: 'g', type: 'group',
          item: [{ linkId: '1', type: 'choice', answerValueSet: 'http://example.org' }]
        }]
      };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual(['1']);
    });

    it('returns only the uncovered linkId when a sibling has a server but another does not', () => {
      const q: any = {
        item: [
          { linkId: '1', type: 'choice', answerValueSet: 'http://a.org', extension: [tsExt] },
          { linkId: '2', type: 'choice', answerValueSet: 'http://b.org' }
        ]
      };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual(['2']);
    });

    it('returns all uncovered linkIds in document order', () => {
      const q: any = {
        item: [
          { linkId: '1', type: 'choice', answerValueSet: 'http://a.org' },
          { linkId: 'g', type: 'group', item: [{ linkId: '2', type: 'choice', answerValueSet: 'http://b.org' }] }
        ]
      };
      expect(Util.getItemsMissingPreferredTerminologyServer(q)).toEqual(['1', '2']);
    });
  });
});
