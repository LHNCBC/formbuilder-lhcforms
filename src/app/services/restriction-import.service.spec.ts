import {TestBed} from '@angular/core/testing';
import {of} from 'rxjs';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import fhir from 'fhir/r4';
import {RestrictionImportService} from './restriction-import.service';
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

  for (const {url, field, first, second} of [
    {url: EXTENSION_URL_MAX_SIZE, field: 'valueDecimal', first: 5242880, second: 10485760},
    {url: EXTENSION_URL_MAX_VALUE, field: 'valueInteger', first: 5, second: 10},
    {url: EXTENSION_URL_MIN_VALUE, field: 'valueDecimal', first: -1.5, second: 0},
    {url: EXTENSION_URL_MIN_LENGTH, field: 'valueInteger', first: 1, second: 2},
    {url: EXTENSION_URL_REGEX, field: 'valueString', first: '[a-z]+', second: '[A-Z]+'}
  ]) {
    it(`should warn and keep the first ${url.split('/').pop()} on a nested item`, async () => {
      const extensions = [
        {url, [field]: first, id: 'keep-first'}, {url, [field]: second},
        {url: 'http://example.org/unrelated', valueString: 'keep'}
      ] as fhir.Extension[];
      const input = questionnaire(extensions);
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
});
