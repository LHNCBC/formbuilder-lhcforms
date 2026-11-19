import {TestBed} from '@angular/core/testing';
import {of} from 'rxjs';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import fhir from 'fhir/r4';
import {RestrictionImportService} from './restriction-import.service';
import {RestrictionNumericUtil} from '../lib/restriction-numeric-util';
import {Util} from '../lib/util';
import {
  EXTENSION_URL_MAX_SIZE, EXTENSION_URL_MAX_VALUE, EXTENSION_URL_MIME_TYPE,
  EXTENSION_URL_MIN_LENGTH, EXTENSION_URL_MIN_VALUE, EXTENSION_URL_REGEX
} from '../lib/constants/constants';

describe('RestrictionImportService', () => {
  let service: RestrictionImportService;
  let modal: jasmine.SpyObj<NgbModal>;
  let instance: any;

  beforeEach(() => {
    modal = jasmine.createSpyObj('NgbModal', ['open']);
    instance = {};
    modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(true), hidden: of(undefined)} as any);
    TestBed.configureTestingModule({providers: [{provide: NgbModal, useValue: modal}]});
    service = TestBed.inject(RestrictionImportService);
  });

  function questionnaire(extensions: fhir.Extension[]): fhir.Questionnaire {
    return {
      resourceType: 'Questionnaire', status: 'draft', item: [{
        linkId: 'section', text: 'Section', type: 'group', item: [{
          linkId: 'upload', text: 'Upload your report', type: 'attachment', extension: extensions
        }]
      }]
    };
  }

  it('should restore ordinary invalid draft values without import validation or clearing editor origin', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MIN_VALUE, valueInteger: '1e3', [RestrictionNumericUtil.EDITOR_INPUT]: '1e3'},
      {url: EXTENSION_URL_REGEX, valueString: 'Keep unsupported draft content'}
    ] as any);
    input.item[0].item[0].type = 'integer';
    input.item[0].item[0].maxLength = 'bad' as any;
    const original = structuredClone(input);
    expect(await service.resolve(input, 'restore')).toEqual(original);
    expect(modal.open).not.toHaveBeenCalled();
    expect(input).toEqual(original);
  });

  for (const answerConstraint of [undefined, 'optionsOnly', 'optionsOrType']) {
    for (const includeScalar of [true, false]) {
      for (const accept of [true, false]) {
        it(`should review saved competing values (${answerConstraint}, scalar=${includeScalar}, accept=${accept}) before restoring`, async () => {
          let confirm: (result: boolean) => void;
          modal.open.and.returnValue({componentInstance: instance,
            result: new Promise<boolean>(resolve => confirm = resolve), hidden: of(undefined)} as any);
          const extension: any = {url: EXTENSION_URL_MIN_VALUE, valueInteger: 1,
            _valueInteger: {id: 'keep'}, _valueString: {id: 'competing-note', extension: [
              {url: 'http://example.org/note', valueString: 'Keep until reviewed'}
            ]}};
          if (includeScalar) extension.valueString = 'retain competing';
          const input = questionnaire([extension, {url: EXTENSION_URL_MAX_VALUE, valueInteger: '1e3',
            [RestrictionNumericUtil.EDITOR_INPUT]: '1e3'} as any]);
          const item = input.item[0].item[0];
          item.type = 'integer';
          item.answerOption = [{valueInteger: 5}];
          item.maxLength = 'bad' as any;
          if (answerConstraint) item['answerConstraint'] = answerConstraint;
          const original = structuredClone(input);

          const pending = service.resolve(input, 'restore');
          expect(modal.open).toHaveBeenCalledTimes(1);
          expect(instance.restoringDraft).toBeTrue();
          expect(instance.issues.length).toBe(1);
          expect(instance.issues[0].valueFields.keepField).toBe('valueInteger');
          expect(instance.issues[0].valueFields.removeFields).toEqual(['valueString']);
          expect(instance.issues[0].valueFields.extension).toEqual(extension);
          expect(instance.issues[0].messages).toEqual([]);
          confirm(accept);
          const expected = structuredClone(original);
          delete expected.item[0].item[0].extension[0]['valueString'];
          delete expected.item[0].item[0].extension[0]['_valueString'];
          expect(await pending).toEqual(accept ? expected : null);
          expect(input).toEqual(original);
        });
      }
    }
  }

  it('should review imported numeric strings even when the file includes an editor input marker', async () => {
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueDecimal: '2.1',
      [RestrictionNumericUtil.EDITOR_INPUT]: '2.1'} as any]);
    input.item[0].item[0].type = 'decimal';
    const original = structuredClone(input);
    const resolved = await service.resolve(input);
    expect(modal.open).toHaveBeenCalledTimes(1);
    expect(instance.issues[0].messages[0]).toContain('imported value is text');
    expect(resolved.item[0].item[0].extension[0].valueDecimal as unknown).toBe('2.1');
    expect(resolved.item[0].item[0].extension[0][RestrictionNumericUtil.EDITOR_INPUT]).toBeUndefined();
    expect(input).toEqual(original);
  });

  for (const accept of [true, false]) {
    it(`should review an empty MIME code and ${accept ? 'preserve it on continuing' : 'leave the source intact on canceling'}`, async () => {
      modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(accept), hidden: of(undefined)} as any);
      const input = questionnaire([
        {url: EXTENSION_URL_MIME_TYPE, valueCode: '', id: 'empty', _valueCode: {id: 'keep'}},
        {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', id: 'neighbor'}
      ]);
      const original = structuredClone(input);
      const resolved = await service.resolve(input);
      expect(modal.open).toHaveBeenCalledTimes(1);
      expect(instance.issues.length).toBe(1);
      expect(instance.issues[0].messages).toEqual(['MIME type cannot be empty.']);
      expect(resolved).toEqual(accept ? original : null);
      expect(input).toEqual(original);
    });
  }

  it('should review an extra primitive represented only by its companion metadata', async () => {
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 2,
      _valueInteger: {id: 'keep'}, _valueDecimal: {id: 'remove'}} as any]);
    input.item[0].item[0].type = 'integer';
    const original = structuredClone(input);
    const resolved = await service.resolve(input);
    expect(modal.open).toHaveBeenCalledTimes(1);
    expect(instance.issues[0].valueFields.keepField).toBe('valueInteger');
    expect(instance.issues[0].valueFields.removeFields).toEqual(['valueDecimal']);
    expect(resolved.item[0].item[0].extension).toEqual([
      {url: EXTENSION_URL_MAX_VALUE, valueInteger: 2, _valueInteger: {id: 'keep'}} as any
    ]);
    expect(input).toEqual(original);
  });

  it('should prefer the expected primitive even when only its metadata is present', async () => {
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueDecimal: 2, _valueInteger: {id: 'keep'}} as any]);
    input.item[0].item[0].type = 'integer';
    const resolved = await service.resolve(input);
    expect(instance.issues[0].valueFields.keepField).toBe('valueInteger');
    expect(instance.issues[0].valueFields.removeFields).toEqual(['valueDecimal']);
    expect(instance.issues[0].messages).toEqual([]);
    expect(resolved.item[0].item[0].extension).toEqual([{url: EXTENSION_URL_MAX_VALUE, _valueInteger: {id: 'keep'}} as any]);
  });

  it('should leave conflicting companion metadata intact when the review is canceled', async () => {
    modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(false), hidden: of(undefined)} as any);
    const input = questionnaire([{url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', _valueString: {id: 'keep-on-cancel'}} as any]);
    const original = structuredClone(input);
    expect(await service.resolve(input)).toBeNull();
    expect(instance.issues[0].valueFields.extension._valueString).toEqual({id: 'keep-on-cancel'});
    expect(input).toEqual(original);
  });

  for (const {type, url, field, value, extraField, extraValue} of [
    {type: 'integer', url: EXTENSION_URL_MAX_VALUE, field: 'valueInteger', value: 10, extraField: 'valueDecimal', extraValue: 20},
    {type: 'decimal', url: EXTENSION_URL_MIN_VALUE, field: 'valueDecimal', value: 2.1, extraField: 'valueInteger', extraValue: 2},
    {type: 'attachment', url: EXTENSION_URL_MAX_SIZE, field: 'valueDecimal', value: 1024, extraField: 'valueInteger', extraValue: 2048},
    {type: 'string', url: EXTENSION_URL_MIN_LENGTH, field: 'valueInteger', value: 2, extraField: 'valueDecimal', extraValue: 3},
    {type: 'text', url: EXTENSION_URL_REGEX, field: 'valueString', value: '[A-Z]+', extraField: 'valueCode', extraValue: '[a-z]+'},
    {type: 'attachment', url: EXTENSION_URL_MIME_TYPE, field: 'valueCode', value: 'application/pdf', extraField: 'valueString', extraValue: 'image/png'}
  ]) {
    for (const expectedFirst of [false, true]) {
      it(`should review and retain ${field} for ${type} ${url.split('/').pop()} regardless of field order (${expectedFirst})`, async () => {
        const values = expectedFirst ? {[field]: value, [extraField]: extraValue} : {[extraField]: extraValue, [field]: value};
        const extension = {url, ...values, id: 'keep',
          [`_${field}`]: {id: 'keep-companion'}, [`_${extraField}`]: {id: 'remove-companion'},
          extension: [{url: 'http://example.org/nested', valueString: 'keep'}]};
        const unrelated = {url: 'http://example.org/unrelated', valueInteger: 1, valueDecimal: 2};
        const input = questionnaire([extension, unrelated] as fhir.Extension[]);
        input.item[0].item[0].type = type as fhir.QuestionnaireItem['type'];
        const original = structuredClone(input);
        const resolved = await service.resolve(input);

        expect(modal.open).toHaveBeenCalledTimes(1);
        expect(instance.issues.length).toBe(1);
        expect(instance.issues[0].valueFields.keepField).toBe(field);
        expect(instance.issues[0].valueFields.removeFields).toEqual([extraField]);
        expect(instance.issues[0].messages).toEqual([]);
        expect(resolved.item[0].item[0].extension).toEqual([
          {url, [field]: value, id: 'keep', [`_${field}`]: {id: 'keep-companion'}, extension: extension.extension}, unrelated
        ] as fhir.Extension[]);
        expect(input).toEqual(original);
      });
    }
  }

  it('should leave all fields intact until the user accepts review', async () => {
    let accept: (value: boolean) => void;
    modal.open.and.returnValue({componentInstance: instance,
      result: new Promise<boolean>(resolve => accept = resolve), hidden: of(undefined)} as any);
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 10, valueDecimal: 20}]);
    input.item[0].item[0].type = 'integer';
    const pending = service.resolve(input);
    expect(instance.issues[0].valueFields.extension.valueDecimal).toBe(20);
    accept(true);
    expect((await pending).item[0].item[0].extension).toEqual([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 10}]);
    expect(input.item[0].item[0].extension[0].valueDecimal).toBe(20);
  });

  it('should cancel conflicting value fields without modifying the imported questionnaire', async () => {
    modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(false), hidden: of(undefined)} as any);
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 10, valueDecimal: 20}]);
    input.item[0].item[0].type = 'integer';
    const original = structuredClone(input);
    expect(await service.resolve(input)).toBeNull();
    expect(instance.issues[0].valueFields.extension.valueDecimal).toBe(20);
    expect(input).toEqual(original);
  });

  it('should show the retained field mismatch when no expected value field is present', async () => {
    const input = questionnaire([{url: EXTENSION_URL_MAX_VALUE, valueDecimal: 20, valueString: '10', id: 'keep'}]);
    input.item[0].item[0].type = 'integer';
    const resolved = await service.resolve(input);
    expect(instance.issues[0].valueFields.keepField).toBe('valueDecimal');
    expect(instance.issues[0].valueFields.removeFields).toEqual(['valueString']);
    expect(instance.issues[0].messages).toEqual(['Maximum value uses decimal, but this question requires integer.']);
    expect(resolved.item[0].item[0].extension).toEqual([{url: EXTENSION_URL_MAX_VALUE, valueDecimal: 20, id: 'keep'}]);
  });

  it('should keep an invalid expected value for correction after removing extra fields', async () => {
    const input = questionnaire([{url: EXTENSION_URL_REGEX, valueString: [], valueCode: 'abc'} as any]);
    input.item[0].item[0].type = 'string';
    const resolved = await service.resolve(input);
    expect(instance.issues[0].valueFields.keepField).toBe('valueString');
    expect(instance.issues[0].messages[0]).toContain('Regex pattern must be text');
    expect(resolved.item[0].item[0].extension).toEqual([{url: EXTENSION_URL_REGEX, valueString: []}] as any);
  });

  it('should combine duplicate and value-field review while inspecting only the retained singular extension', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MAX_VALUE, valueDecimal: 20, valueInteger: 10, id: 'first'},
      {url: EXTENSION_URL_MAX_VALUE, valueInteger: 30, valueDecimal: 40, id: 'second'}
    ]);
    input.item[0].item[0].type = 'integer';
    const resolved = await service.resolve(input);
    expect(instance.issues.length).toBe(1);
    expect(instance.issues[0].duplicate.valueField).toBe('valueInteger');
    expect(instance.issues[0].valueFields.keepField).toBe('valueInteger');
    expect(resolved.item[0].item[0].extension).toEqual([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 10, id: 'first'}]);
  });

  it('should review repeatable MIME conflicts independently alongside other restriction errors', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 1024},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', valueString: 'remove', id: 'first'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'image/png', id: 'valid'},
      {url: EXTENSION_URL_MIME_TYPE, valueString: 'remove', valueCode: 'invalid', id: 'last'}
    ]);
    const resolved = await service.resolve(input);
    expect(instance.issues.length).toBe(2);
    expect(instance.issues[0].valueFields.extension.id).toBe('first');
    expect(instance.issues[0].messages).toEqual([]);
    expect(instance.issues[1].valueFields.extension.id).toBe('last');
    expect(instance.issues[1].messages).toEqual(['Enter a valid MIME type, such as application/pdf or image/png.']);
    expect(resolved.item[0].item[0].extension).toEqual([
      input.item[0].item[0].extension[0],
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf', id: 'first'},
      input.item[0].item[0].extension[2],
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'invalid', id: 'last'}
    ]);
  });

  for (const answerConstraint of [undefined, 'optionsOnly']) {
    for (const includeScalar of [true, false]) {
      for (const accept of [true, false]) {
        it(`should review inactive competing choices (${answerConstraint}, scalar=${includeScalar}, accept=${accept}) before cleanup`, async () => {
          let confirm: (result: boolean) => void;
          modal.open.and.returnValue({componentInstance: instance,
            result: new Promise<boolean>(resolve => confirm = resolve), hidden: of(undefined)} as any);
          const extension: any = {url: EXTENSION_URL_MIN_VALUE, valueInteger: 1,
            _valueInteger: {id: 'keep'}, _valueString: {id: 'remove', extension: [
              {url: 'http://example.org/note', valueString: 'Retain until reviewed'}
            ]}};
          if (includeScalar) extension.valueString = 'retain competing';
          const input = questionnaire([extension, {url: EXTENSION_URL_MAX_VALUE, valueInteger: 0}]);
          const item = input.item[0].item[0];
          item.type = 'integer';
          item.answerOption = [{valueInteger: 5}];
          if (answerConstraint) item['answerConstraint'] = answerConstraint;
          const original = structuredClone(input);
          const pending = service.resolve(input);
          expect(modal.open).toHaveBeenCalledTimes(1);
          expect(instance.issues.length).toBe(1);
          expect(instance.issues[0].valueFields.keepField).toBe('valueInteger');
          expect(instance.issues[0].valueFields.removeFields).toEqual(['valueString']);
          expect(instance.issues[0].valueFields.extension).toEqual(extension);
          // Even contradictory bounds stay inactive; only destructive cleanup requires review.
          expect(instance.issues[0].messages).toEqual([]);
          expect(instance.hasNumericErrors).toBeFalse();
          confirm(accept);
          const expected = structuredClone(original);
          delete expected.item[0].item[0].extension[0]['valueString'];
          delete expected.item[0].item[0].extension[0]['_valueString'];
          expect(await pending).toEqual(accept ? expected : null);
          expect(input).toEqual(original);
        });
      }
    }
  }

  it('should leave multiple value fields on unvalidated question types unchanged', async () => {
    const input: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      linkId: 'unsupported-type', type: 'date',
      extension: [{url: EXTENSION_URL_MAX_VALUE, valueDate: '2026-01-01', valueInteger: 10}]
    }]};
    const original = structuredClone(input);
    expect(await service.resolve(input)).toEqual(original);
    expect(input).toEqual(original);
    expect(modal.open).not.toHaveBeenCalled();
  });

  it('should tolerate null root and nested item collections without changing the input', async () => {
    for (const item of [null, [{linkId: 'q', type: 'string', item: null}]]) {
      const input: any = {resourceType: 'Questionnaire', status: 'draft', item};
      const original = structuredClone(input);
      expect(await service.resolve(input)).toEqual(original);
      expect(input).toEqual(original);
    }
    expect(modal.open).not.toHaveBeenCalled();
  });

  it('should retain inactive imported bounds without reviewing their conflicts or primitive types', async () => {
    for (const answerConstraint of [undefined, 'optionsOnly']) {
      const input: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
        type: 'integer', linkId: 'q', answerConstraint, answerOption: [{valueInteger: 5}],
        extension: [
          {url: EXTENSION_URL_MIN_VALUE, valueInteger: '20abc', id: 'minimum'},
          {url: EXTENSION_URL_MAX_VALUE, valueInteger: 10, id: 'maximum'}
        ]
      }]};
      const original = structuredClone(input);
      expect(await service.resolve(input)).toEqual(original);
      expect(input).toEqual(original);
    }
    expect(modal.open).not.toHaveBeenCalled();
  });

  for (const {type, url, field, first, second} of [
    {type: 'attachment', url: EXTENSION_URL_MAX_SIZE, field: 'valueDecimal', first: 5242880, second: 10485760},
    {type: 'integer', url: EXTENSION_URL_MAX_VALUE, field: 'valueInteger', first: 5, second: 10},
    {type: 'decimal', url: EXTENSION_URL_MIN_VALUE, field: 'valueDecimal', first: -1.5, second: 0},
    {type: 'string', url: EXTENSION_URL_MIN_LENGTH, field: 'valueInteger', first: 1, second: 2},
    {type: 'string', url: EXTENSION_URL_REGEX, field: 'valueString', first: '[a-z]+', second: '[A-Z]+'}
  ]) {
    it(`should warn and keep the first ${url.split('/').pop()} on a nested item`, async () => {
      const extensions = [
        {url, [field]: first, id: 'keep-first'}, {url, [field]: second},
        {url: 'http://example.org/unrelated', valueString: 'keep'}
      ] as fhir.Extension[];
      const input = questionnaire(extensions);
      input.item[0].item[0].type = type as fhir.QuestionnaireItem['type'];
      const original = JSON.stringify(input);

      const resolved = await service.resolve(input);

      expect(instance.issues.filter(issue => issue.duplicate).length).toBe(1);
      expect(instance.issues.filter(issue => issue.duplicate)[0].item.linkId).toBe('upload');
      expect(resolved.item[0].item[0].extension).toEqual([extensions[0], extensions[2]]);
      expect(JSON.stringify(input)).toBe(original);
    });
  }

  it('should keep the first occurrence independently across different items', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5}, {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 10}
    ]);
    input.item.push({linkId: 'number', type: 'integer', extension: [
      {url: EXTENSION_URL_MAX_VALUE, valueInteger: 20}, {url: EXTENSION_URL_MAX_VALUE, valueInteger: 30}
    ]});

    const resolved = await service.resolve(input);

    expect(instance.issues.filter(issue => issue.duplicate).map((duplicate) => duplicate.item.linkId)).toEqual(['upload', 'number']);
    expect(resolved.item[0].item[0].extension).toEqual([{url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5}]);
    expect(resolved.item[1].extension).toEqual([{url: EXTENSION_URL_MAX_VALUE, valueInteger: 20}]);
  });

  for (const {first, second, hasOtherErrors} of [
    {first: '[a-z]+', second: '[abc', hasOtherErrors: false},
    {first: '[abc', second: '[a-z]+', hasOtherErrors: true}
  ]) {
    it(`should ${hasOtherErrors ? 'show' : 'omit'} validation messages alongside the duplicated regex based on the retained value`, async () => {
      const input = questionnaire([
        {url: EXTENSION_URL_REGEX, valueString: first},
        {url: EXTENSION_URL_REGEX, valueString: second}
      ]);
      input.item[0].item[0].type = 'string';
      const original = JSON.stringify(input);

      const resolved = await service.resolve(input);

      expect(instance.issues.length).toBe(1);
      expect(instance.issues[0].messages.length > 0).toBe(hasOtherErrors);
      expect(instance.issues[0].duplicate.count).toBe(2);
      expect(modal.open).toHaveBeenCalledTimes(1);
      expect(resolved.item[0].item[0].extension).toEqual([
        {url: EXTENSION_URL_REGEX, valueString: first}
      ]);
      expect(JSON.stringify(input)).toBe(original);
    });
  }

  it('should warn about identical singular duplicates and preserve all repeatable MIME extensions', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5}, {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'image/png'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'image/png', id: 'different-metadata'}
    ]);

    const resolved = await service.resolve(input);

    expect(instance.issues.filter(issue => issue.duplicate).length).toBe(1);
    expect(resolved.item[0].item[0].extension).toEqual([
      input.item[0].item[0].extension[0], input.item[0].item[0].extension[2],
      input.item[0].item[0].extension[3], input.item[0].item[0].extension[4], input.item[0].item[0].extension[5]
    ]);
    expect(input.item[0].item[0].extension.length).toBe(6);
  });

  it('should retain the first extension metadata when duplicate values match', async () => {
    const resolved = await service.resolve(questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5, id: 'one'},
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5, id: 'two'}
    ]));
    expect(instance.issues.filter(issue => issue.duplicate).length).toBe(1);
    expect(resolved.item[0].item[0].extension).toEqual([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5, id: 'one'}
    ]);
  });

  it('should review invalid values without duplicates and preserve their text', async () => {
    const input = questionnaire([{url: EXTENSION_URL_MAX_SIZE, valueDecimal: '-1 MB' as any, id: 'keep'}]);
    const original = JSON.stringify(input);
    const resolved = await service.resolve(input);
    expect(modal.open).toHaveBeenCalledTimes(1);
    expect(instance.hasNumericErrors).toBeTrue();
    expect(instance.issues.length).toBe(1);
    expect(instance.issues[0].duplicate).toBeUndefined();
    expect(instance.issues[0].messages).toEqual(['Maximum size cannot be negative.']);
    expect(resolved).toEqual(input);
    expect(JSON.stringify(input)).toBe(original);
  });

  it('should not warn when only repeatable MIME restrictions are present', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'image/png'}
    ]);
    expect(await service.resolve(input)).toEqual(input);
    expect(modal.open).not.toHaveBeenCalled();
  });

  it('should cancel without mutating the incoming questionnaire', async () => {
    // Reject only when the modal is opened, so the rejection is handled immediately.
    modal.open.and.callFake(() => ({componentInstance: instance, result: Promise.reject('cancel'), hidden: of(undefined)} as any));
    const input = questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5}, {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 10}
    ]);
    const original = JSON.stringify(input);

    expect(await service.resolve(input)).toBeNull();
    expect(JSON.stringify(input)).toBe(original);
  });

  it('should not load the questionnaire when the user declines to continue', async () => {
    modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(false), hidden: of(undefined)} as any);
    expect(await service.resolve(questionnaire([
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 5}, {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 10}
    ]))).toBeNull();
  });

  it('should review unsupported attachment restrictions and remove them only after confirmation', async () => {
    const input = questionnaire([
      {url: EXTENSION_URL_MIN_LENGTH, valueInteger: 2},
      {url: EXTENSION_URL_MIN_VALUE, valueInteger: 0},
      {url: EXTENSION_URL_MAX_VALUE, valueInteger: 10},
      {url: EXTENSION_URL_REGEX, valueString: '[a-z]+'},
      {url: EXTENSION_URL_REGEX, valueString: '[A-Z]+'},
      {url: EXTENSION_URL_MAX_SIZE, valueDecimal: '-1 MB' as any, id: 'preserve'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
      {url: 'http://example.org/metadata', valueString: 'keep'}
    ]);
    input.item[0].item[0].maxLength = 0;
    const before = JSON.stringify(input);

    // Inspection and cleanup must wait for the user's decision.
    let confirm: (result: boolean) => void;
    modal.open.and.returnValue({componentInstance: instance,
      result: new Promise<boolean>(resolve => confirm = resolve), hidden: of(undefined)} as any);
    const pending = service.resolve(input);
    expect(instance.issues.filter(issue => issue.unsupported).map(issue => issue.operator)).toEqual([
      'maxValue', 'minValue', 'maxLength', 'minLength', 'regex'
    ]);
    expect(instance.issues.some(issue => issue.duplicate)).toBeFalse();
    expect(instance.issues[0].item.maxLength).toBe(0);
    expect(instance.issues[0].item.extension.length).toBe(9);
    confirm(true);
    const resolved = await pending;

    expect(resolved.item[0].item[0].maxLength).toBeUndefined();
    expect(resolved.item[0].item[0].extension).toEqual(input.item[0].item[0].extension.slice(5));
    expect(instance.hasNumericErrors).toBeTrue();
    expect(instance.issues.find(issue => issue.operator === 'maxSize').messages).toEqual(['Maximum size cannot be negative.']);
    expect(JSON.stringify(input)).toBe(before);
  });

  for (const includeValue of [true, false]) {
    for (const accept of [true, false]) {
      it(`should review unsupported attachment maxLength ${includeValue ? 'with scalar and metadata' : 'metadata alone'} and ${accept ? 'remove both fields on confirmation' : 'preserve the source on canceling'}`, async () => {
        const input = questionnaire([{url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'}]);
        const item = input.item[0].item[0];
        item['_maxLength'] = {id: 'length-metadata', extension: [
          {url: 'http://example.org/length-note', valueString: 'Review before removing'}
        ]};
        if (includeValue) item.maxLength = 8;
        const original = structuredClone(input);
        let confirm: (result: boolean) => void;
        modal.open.and.returnValue({componentInstance: instance,
          result: new Promise<boolean>(resolve => confirm = resolve), hidden: of(undefined)} as any);

        const pending = service.resolve(input);
        expect(modal.open).toHaveBeenCalledTimes(1);
        expect(instance.issues.length).toBe(1);
        expect(instance.issues[0].operator).toBe('maxLength');
        expect(instance.issues[0].unsupported).toBeTrue();
        expect(instance.issues[0].item).toEqual(original.item[0].item[0]);
        confirm(accept);
        const resolved = await pending;

        if (accept) {
          const expected = structuredClone(original);
          delete expected.item[0].item[0].maxLength;
          delete expected.item[0].item[0]['_maxLength'];
          expect(resolved).toEqual(expected);
          const exported = Util.convertToQuestionnaireJSON(resolved).item[0].item[0];
          expect('maxLength' in exported).toBeFalse();
          expect('_maxLength' in exported).toBeFalse();
        } else {
          expect(resolved).toBeNull();
        }
        expect(input).toEqual(original);
      });
    }
  }

  for (const type of ['string', 'text', 'integer', 'decimal'] as const) {
    for (const includeValue of [true, false]) {
      it(`should retain supported ${type} maxLength ${includeValue ? 'with scalar and metadata' : 'metadata alone'} without import review`, async () => {
        const input = questionnaire([]);
        const item = input.item[0].item[0];
        item.type = type;
        item['_maxLength'] = {id: 'keep-length-metadata'};
        if (includeValue) item.maxLength = 8;
        const original = structuredClone(input);

        expect(await service.resolve(input)).toEqual(original);
        expect(modal.open).not.toHaveBeenCalled();
        expect(input).toEqual(original);
      });
    }

    it(`should remove only restrictions unsupported by ${type} questions`, async () => {
      const input = questionnaire([
        {url: EXTENSION_URL_MAX_SIZE, valueDecimal: 100},
        {url: EXTENSION_URL_MIME_TYPE, valueCode: 'application/pdf'},
        {url: EXTENSION_URL_REGEX, valueString: '[a-z]+'},
        {url: EXTENSION_URL_MIN_LENGTH, valueInteger: 1},
        {url: EXTENSION_URL_MAX_VALUE, valueInteger: 10},
        {url: 'http://example.org/metadata', valueString: 'keep'}
      ]);
      const item = input.item[0].item[0];
      item.type = type;
      item.maxLength = 20;
      // Keep numeric field validation separate from unsupported-operator validation.
      if (type === 'decimal') item.extension[4] = {url: EXTENSION_URL_MAX_VALUE, valueDecimal: 10};
      const resolved = await service.resolve(input);
      const number = ['integer', 'decimal'].includes(type);
      expect(instance.issues.filter(issue => issue.unsupported).map(issue => issue.operator)).toEqual(
        number ? ['maxSize', 'regex', 'mimeType'] : ['maxSize', 'maxValue', 'mimeType']);
      expect(resolved.item[0].item[0]).toEqual({...item, extension: [
        ...(number ? [] : [item.extension[2]]), item.extension[3],
        ...(number ? [item.extension[4]] : []), item.extension[5]
      ]});
    });
  }

  it('should leave other item types unchanged pending their restriction support decisions', async () => {
    for (const type of ['url', 'date', 'dateTime', 'time', 'coding', 'boolean', 'group', 'display'] as const) {
      const input = questionnaire([{url: EXTENSION_URL_REGEX, valueString: '[a-z]+'}]);
      input.item[0].item[0].type = type as fhir.QuestionnaireItem['type'];
      input.item[0].item[0].maxLength = 10;
      expect(await service.resolve(input)).toEqual(input);
    }
    expect(modal.open).not.toHaveBeenCalled();
  });

  it('should cancel unsupported-only import without removing any incoming values', async () => {
    modal.open.and.returnValue({componentInstance: instance, result: Promise.resolve(false), hidden: of(undefined)} as any);
    const input = questionnaire([{url: EXTENSION_URL_REGEX, valueString: '[a-z]+'}]);
    input.item[0].item[0].maxLength = 10;
    const before = JSON.stringify(input);
    expect(await service.resolve(input)).toBeNull();
    expect(instance.issues.every(issue => issue.unsupported && !issue.duplicate && !issue.messages.length)).toBeTrue();
    expect(JSON.stringify(input)).toBe(before);
  });

  it('should omit the extension array if all imported extensions are removed', async () => {
    const resolved = await service.resolve(questionnaire([{url: EXTENSION_URL_REGEX, valueString: '[a-z]+'}]));
    expect(resolved.item[0].item[0].extension).toBeUndefined();
  });
});
