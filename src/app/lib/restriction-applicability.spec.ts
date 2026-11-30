import {RestrictionApplicability} from './restriction-applicability';
import {Util} from './util';
import {RestrictionValidationService} from '../services/restriction-validation.service';
import {EXTENSION_URL_ANSWER_EXPRESSION, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_MIN_LENGTH} from './constants/constants';

describe('Inactive answer-list restrictions', () => {
  const unrelated = {url: 'http://example.org/metadata', valueString: 'keep'};
  const service = new RestrictionValidationService();

  for (const type of ['integer', 'string', 'text']) {
    for (const answerConstraint of [undefined, 'optionsOnly']) {
      it(`should preserve ${type} draft values but omit inactive bounds with ${answerConstraint || 'no answer constraint'}`, () => {
        const item: any = {
          type, linkId: 'q', answerOption: type === 'integer' ? [{valueInteger: 5}] : [{valueString: 'a'}],
          maxLength: 'bad', extension: [unrelated,
            {url: type === 'integer' ? EXTENSION_URL_MIN_VALUE : EXTENSION_URL_MIN_LENGTH, valueInteger: 20, id: 'bound'}]
        };
        if (type === 'integer') item.extension.push({url: EXTENSION_URL_MAX_VALUE, valueInteger: 10});
        if (answerConstraint) item.answerConstraint = answerConstraint;
        const source: any = {resourceType: 'Questionnaire', status: 'draft', item: [
          {type: 'group', linkId: 'group', item: [item, {type: 'integer', linkId: 'active', maxLength: 4}]}
        ]};
        const original = structuredClone(source);

        const output = Util.convertToQuestionnaireJSON(source);

        expect(output.item[0].item[0].extension).toEqual([unrelated]);
        expect(output.item[0].item[0].maxLength).toBeUndefined();
        expect(output.item[0].item[0].answerOption).toEqual(item.answerOption);
        expect(output.item[0].item[1].maxLength).toBe(4);
        expect(Util.convertToQuestionnaireJSON(source, true)).toEqual(original);
        expect(source).toEqual(original);
        expect(service.findAllInQuestionnaire(source)).toEqual([]);

        item.answerConstraint = 'optionsOrType';
        expect(Util.convertToQuestionnaireJSON(source).item[0].item[0]).toEqual(item);
        expect(service.findAllInQuestionnaire(source).length).toBeGreaterThan(0);
        item.answerConstraint = 'optionsOrString';
        expect(Util.convertToQuestionnaireJSON(source).item[0].item[0]).toEqual(item);
        expect(service.findAllInQuestionnaire(source).length).toBeGreaterThan(0);
      });
    }
  }

  for (const listSource of [
    {answerOption: [{valueInteger: 1}]}, {answerValueSet: 'http://example.org/answers'},
    {extension: [{url: EXTENSION_URL_ANSWER_EXPRESSION, valueExpression: {language: 'text/fhirpath', expression: '(1 | 2)'}}]},
    {__$isAnswerList: true}
  ]) {
    it(`should recognize a fixed answer list using ${Object.keys(listSource)[0]}`, () => {
      const item = {type: 'integer', ...listSource};
      expect(RestrictionApplicability.isActive(item)).toBeFalse();
      expect(RestrictionApplicability.isActive({...item, answerConstraint: 'optionsOrType'})).toBeTrue();
      expect(RestrictionApplicability.isActive({...item, __$isAnswerList: false})).toBeTrue();
    });
  }

  it('should omit bounds for a newly enabled empty list before removing the internal list flag', () => {
    const source: any = {resourceType: 'Questionnaire', item: [
      {type: 'integer', linkId: 'q', __$isAnswerList: true, maxLength: 5,
        extension: [{url: EXTENSION_URL_MIN_VALUE, valueInteger: 1}]}
    ]};
    expect(Util.convertToQuestionnaireJSON(source).item[0]).toEqual({type: 'integer', linkId: 'q'});
    expect(Util.convertToQuestionnaireJSON(source, true).item[0].maxLength).toBe(5);
  });

  it('should keep bounds active without an answer list and leave other question types unchanged', () => {
    expect(RestrictionApplicability.isActive({type: 'integer', answerOption: [], answerConstraint: 'optionsOnly'})).toBeTrue();
    for (const type of ['date', 'time', 'dateTime', 'url', 'decimal', 'attachment']) {
      expect(RestrictionApplicability.isActive({type, answerOption: [{valueString: 'a'}]})).toBeTrue();
    }
  });
});
