import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';

import { FormService } from './form.service';
import sampleJson from '../../../tests/fixtures/help-text-sample1.json';
import traverse from 'traverse';
import {HttpErrorResponse, HttpHeaders, HttpResponse, provideHttpClient, withXhr} from '@angular/common/http';
import {of, Subject, throwError} from 'rxjs';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {CommonTestingModule} from '../testing/common-testing.module';
import fhir from "fhir/r4";
import {MessageType} from '../lib/widgets/message-dlg/message-dlg.component';
import {ISchema, PropertyGroup, SchemaPreprocessor} from '@lhncbc/ngx-schema-form';
import {ContainedResourceService} from './contained-resource.service';
import {AUTOSAVE_DB_NAME, AutosaveStorageService} from './autosave-storage.service';
import {Util} from '../lib/util';

describe('FormService', () => {
  let service: FormService;

  CommonTestingModule.setUpTestBedConfig({providers: [NgbModal, provideHttpClient(withXhr())]});

  /**
   * Delete the IndexedDB database of the test's autosaved form, which src/test.ts names.
   */
  const deleteAutosaveDb = (): Promise<void> => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(TestBed.inject(AUTOSAVE_DB_NAME));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  beforeEach(async () => {
    service = TestBed.inject(FormService);
    await service.initialize();
    expect(window['LForms']).toBeDefined();
  });

  it('should be created', async () => {
    expect(service).toBeTruthy();
    expect(service.lformsVersion).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/);
  });

  it('should autosave inactive bounds but omit them from host draft messages', () => {
    const input: any = {resourceType: 'Questionnaire', status: 'draft', item: [{
      type: 'integer', linkId: 'q', answerOption: [{valueInteger: 5}], maxLength: 3,
      extension: [{url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 20}]
    }]};
    const original = structuredClone(input);
    const save = spyOn(service, 'autoSaveItems');
    const notify = spyOn(service, 'notifyWindowOpener');

    service.autoSaveForm(input);

    expect(save).toHaveBeenCalledWith(jasmine.objectContaining({fhirQuestionnaire: original}));
    expect(notify).toHaveBeenCalledOnceWith({type: 'updateQuestionnaire', questionnaire: {
      resourceType: 'Questionnaire', status: 'draft', item: [{type: 'integer', linkId: 'q', answerOption: [{valueInteger: 5}]}]
    }});
    expect(input).toEqual(original);
  });

  it('notifies subscribers when a tree node is moved', () => {
    let count = 0;
    const subscription = service.treeNodeMoved$.subscribe(() => count++);
    service.notifyTreeNodeMoved();
    service.notifyTreeNodeMoved();
    subscription.unsubscribe();
    service.notifyTreeNodeMoved();
    expect(count).toBe(2);
  });

  it('autosaves clean Questionnaire JSON and contained-resource version provenance separately', () => {
    const containedResourceService = TestBed.inject(ContainedResourceService);
    const patient = {resourceType: 'Patient', id: 'patient-1'} as fhir.Resource;
    containedResourceService.annotateContainedResources({
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [patient]
    } as fhir.Questionnaire, 'R4');
    const questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [patient]
    } as fhir.Questionnaire;
    const autoSaveItemsSpy = spyOn(service, 'autoSaveItems');
    spyOn(service, 'notifyWindowOpener').and.returnValue(false);

    service.autoSaveForm(questionnaire);

    expect(autoSaveItemsSpy).toHaveBeenCalledTimes(1);
    const items = autoSaveItemsSpy.calls.argsFor(0)[0];
    expect(Object.keys(items)).toEqual(['fhirQuestionnaire', 'containedResourceVersions']);
    expect((items.fhirQuestionnaire.contained[0] as any).__$fhirVersionInfo).toBeUndefined();
    expect(items.containedResourceVersions).toEqual([{
      resourceType: 'Patient',
      id: 'patient-1',
      info: {version: 'R4', confidence: 'inferred', source: 'questionnaire'}
    }]);
  });

  it('autosaves and loads items through the autosave storage', () => {
    const storage = TestBed.inject(AutosaveStorageService);
    const revision = service.autoSaveRevision;

    service.autoSave('state', 'fl-editor');
    service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'saved'});

    expect(storage.get('state')).toBe('fl-editor');
    expect(service.autoLoad('fhirQuestionnaire')).toEqual({resourceType: 'Questionnaire', id: 'saved'});
    expect(service.isAutoSaved()).toBeTrue();
    expect(service.autoSaveRevision).toBeGreaterThan(revision);

    service.autoSave('fhirQuestionnaire', null);

    expect(service.autoLoad('fhirQuestionnaire')).toBeNull();
    expect(service.isAutoSaved()).toBeFalse();
    service.autoSave('state', '');
    expect(storage.has('state')).toBeFalse();
  });

  describe('autosave failures', () => {
    let failingKeys: Set<string>;
    let failure: unknown;
    let showMessage: jasmine.Spy;

    beforeEach(() => {
      failingKeys = new Set(['fhirQuestionnaire']);
      failure = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      spyOn(TestBed.inject(AutosaveStorageService), 'setItems').and.callFake((changes: {[key: string]: any}) =>
        Object.keys(changes).some((key) => failingKeys.has(key)) ? Promise.reject(failure) : Promise.resolve());
      spyOn(console, 'error');
      showMessage = spyOn(service, 'showMessage');
    });

    it('warns once until a later save of the questionnaire succeeds', fakeAsync(() => {
      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'new'});
      service.autoSaveItems({fhirQuestionnaire: {resourceType: 'Questionnaire', id: 'newer'}, state: 'fl-editor'});
      flushMicrotasks();

      expect(showMessage).toHaveBeenCalledOnceWith(
        'Form not saved automatically',
        jasmine.stringContaining('too large for the browser\'s storage'),
        MessageType.WARNING
      );
      expect(console.error).toHaveBeenCalledWith(
        'Unable to autosave "fhirQuestionnaire", "state" in browser storage.', failure);

      // A successful save of another item does not reset the warning.
      service.autoSave('state', 'item-editor');
      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'still-too-large'});
      flushMicrotasks();
      expect(showMessage).toHaveBeenCalledTimes(1);

      failingKeys.clear();
      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'saved'});
      flushMicrotasks();
      failingKeys.add('fhirQuestionnaire');
      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'too-large'});
      flushMicrotasks();

      expect(showMessage).toHaveBeenCalledTimes(2);
    }));

    it('escapes the message of other storage errors', fakeAsync(() => {
      failure = new Error('<b>denied</b>');

      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire'});
      flushMicrotasks();

      expect(showMessage.calls.mostRecent().args[1]).toContain('reported an error: &lt;b&gt;denied&lt;/b&gt;');
    }));
  });

  describe('contained Binary resources', () => {
    /**
     * Create a Questionnaire with a contained Binary.
     *
     * @param content - Binary content, in the field of the Questionnaire's FHIR version.
     * @returns Questionnaire.
     */
    const questionnaireWithBinary = (content: Record<string, string>): fhir.Questionnaire => ({
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'logo', contentType: 'image/png', ...content} as fhir.Binary],
      item: [{linkId: 'q1', type: 'display', text: 'Logo'}]
    });

    it('converts STU3 Binary.content to data on import and back on STU3 export', () => {
      const stu3 = {
        ...questionnaireWithBinary({content: 'AQID'}),
        meta: {profile: ['http://hl7.org/fhir/3.0/StructureDefinition/Questionnaire']}
      };

      const imported = service.convertToR5(stu3);

      expect(imported.contained[0]).toEqual(jasmine.objectContaining({data: 'AQID'}));
      expect((imported.contained[0] as any).content).toBeUndefined();
      const originalR5 = JSON.stringify(imported);
      const exported = service.convertFromR5(imported, 'STU3');
      expect(exported.contained[0]).toEqual(jasmine.objectContaining({content: 'AQID'}));
      expect((exported.contained[0] as any).data).toBeUndefined();
      expect(service.convertFromR5(imported, 'R4').contained[0]).toEqual(jasmine.objectContaining({data: 'AQID'}));
      expect(JSON.stringify(imported)).toBe(originalR5);
    });
  });

  it('should restore draft restrictions and contained-resource versions while keeping host messages clean', () => {
    const containedResourceService = TestBed.inject(ContainedResourceService);
    const questionnaire: any = {
      resourceType: 'Questionnaire', status: 'draft',
      contained: [{resourceType: 'Patient', id: 'patient-1'}],
      item: [{
        linkId: 'inactive', type: 'integer', answerOption: [{valueInteger: 5}], maxLength: 3,
        extension: [{url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 20}]
      }, {
        linkId: 'active', type: 'integer', extension: [{
          url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: '2.1', __$numericInput: '2.1'
        }]
      }]
    };
    containedResourceService.annotateContainedResources(questionnaire, 'R4');
    const original = structuredClone(questionnaire);
    const stored = new Map<string, any>();
    spyOn(service, 'autoSaveItems').and.callFake((items) => Object.entries(items)
      .forEach(([key, value]) => stored.set(key, JSON.parse(JSON.stringify(value)))));
    spyOn(service, 'autoLoad').and.callFake(key => structuredClone(stored.get(key)));
    const notify = spyOn(service, 'notifyWindowOpener').and.returnValue(false);

    service.autoSaveForm(questionnaire);
    const loaded = service.autoLoadForm();
    const hostQuestionnaire = notify.calls.mostRecent().args[0].questionnaire;

    expect(stored.get('fhirQuestionnaire').item).toEqual(original.item);
    expect(stored.get('fhirQuestionnaire').contained[0].__$fhirVersionInfo).toBeUndefined();
    expect(containedResourceService.getVersionInfo(loaded.contained[0]))
      .toEqual({version: 'R4', confidence: 'inferred', source: 'questionnaire'});
    expect(loaded.item).toEqual(original.item);
    expect(hostQuestionnaire.item[0].maxLength).toBeUndefined();
    expect(hostQuestionnaire.item[0].extension).toBeUndefined();
    expect(hostQuestionnaire.item[1].extension[0].valueInteger).toBe('2.1');
    expect(hostQuestionnaire.item[1].extension[0].__$numericInput).toBeUndefined();
    expect(hostQuestionnaire.contained[0].__$fhirVersionInfo).toBeUndefined();
    expect(questionnaire).toEqual(original);
  });

  describe('contained-resource versions on import', () => {
    /**
     * Create an R4 Questionnaire with an unprofiled contained Patient.
     *
     * @returns A Questionnaire whose FHIR version is detectable only from its own profile.
     */
    const r4QuestionnaireWithUnprofiledResource = (): fhir.Questionnaire => ({
      resourceType: 'Questionnaire',
      status: 'draft',
      meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire']},
      contained: [{resourceType: 'Patient', id: 'patient-1'}],
      item: [{linkId: 'q1', type: 'string', text: 'Question 1'}]
    });

    it('records the source version when an R4 file is parsed', () => {
      const containedResourceService = TestBed.inject(ContainedResourceService);

      const imported = service.parseQuestionnaire(JSON.stringify(r4QuestionnaireWithUnprofiledResource()));

      expect(imported.meta.profile).toEqual([Util.R5_PROFILE_URL]);
      expect(containedResourceService.getVersionInfo(imported.contained[0])).toEqual(
        {version: 'R4', confidence: 'inferred', source: 'questionnaire'}
      );
    });

    it('keeps the source version when the converted Questionnaire is converted again', () => {
      const containedResourceService = TestBed.inject(ContainedResourceService);

      // Server import converts once, then setQuestionnaire() converts the R5 result again.
      const imported = service.convertToR5(service.convertToR5(r4QuestionnaireWithUnprofiledResource()));

      expect(containedResourceService.getVersionInfo(imported.contained[0])?.version).toBe('R4');
    });

    it('does not replace version information that is already present', () => {
      const containedResourceService = TestBed.inject(ContainedResourceService);
      const questionnaire = r4QuestionnaireWithUnprofiledResource();
      containedResourceService.annotateEditorResource(questionnaire.contained[0]);

      const imported = service.convertToR5(questionnaire);

      expect(containedResourceService.getVersionInfo(imported.contained[0])?.source).toBe('editor');
    });
  });

  describe('contained-resource versions of a legacy autosave', () => {
    let containedResourceService: ContainedResourceService;

    beforeEach(() => {
      containedResourceService = TestBed.inject(ContainedResourceService);
    });

    it('uses only resource evidence, not the autosaved R5 Questionnaire, when no records are stored', () => {
      // Autosaved before version records were stored: an R5 Questionnaire and no records.
      spyOn(service, 'autoLoad').and.callFake((key: string) => key === 'fhirQuestionnaire'
        ? {
          resourceType: 'Questionnaire',
          status: 'draft',
          meta: {profile: [Util.R5_PROFILE_URL]},
          contained: [
            {resourceType: 'Patient', id: 'unprofiled'},
            {
              resourceType: 'Patient',
              id: 'profiled',
              meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Patient']}
            }
          ]
        }
        : null);

      const loaded = service.convertToR5(service.autoLoadForm());

      expect(containedResourceService.getVersionInfo(loaded.contained[0]))
        .toEqual({version: null, confidence: 'unknown', source: 'unknown'});
      expect(containedResourceService.getVersionInfo(loaded.contained[1]))
        .toEqual({version: 'R4', confidence: 'inferred', source: 'meta.profile'});
    });
  });

  it('should apply explicitly requested widget presets without sharing mutable objects', () => {
    const layout: any = {
      widgetPresetMap: {
        string: 'dialogStringField',
        locallyCustomized: 'dialogStringField'
      },
      widgets: {
        locallyCustomized: {id: 'custom-string'}
      }
    };
    const presets = {
      dialogStringField: {
        id: 'string',
        controlClasses: 'col-sm-10'
      }
    };

    service.applyWidgetPresets(layout, presets);

    expect(layout.widgets.string).toEqual(presets.dialogStringField);
    expect(layout.widgets.string).not.toBe(presets.dialogStringField);
    expect(layout.widgets.locallyCustomized).toEqual({id: 'custom-string'});
  });

  it('should reject an unknown widget preset', () => {
    const layout: any = {
      widgetPresetMap: {string: 'missingPreset'},
      widgets: {}
    };

    expect(() => service.applyWidgetPresets(layout, {}))
      .toThrowError('Unknown widget preset "missingPreset" requested for "string".');
  });

  it('should scope empty Select invalid-style suppression to the configured dialog fields', () => {
    const usageContextSchema = service.cloneUsageContextSchema() as any;
    const identifierSchema = service.cloneIdentifierSchema() as any;

    expect(usageContextSchema.properties.__$valueType.widget.suppressEmptyInvalidStyle)
      .withContext('Usage Context value type')
      .toBeTrue();
    expect(usageContextSchema.properties.valueQuantity.properties.comparator.widget.suppressEmptyInvalidStyle)
      .withContext('Usage Context quantity comparator')
      .toBeTrue();
    expect(usageContextSchema.properties.valueQuantity.properties.comparator.enum)
      .withContext('R5 Usage Context quantity comparators')
      .toContain('ad');
    expect(identifierSchema.properties.use.widget.suppressEmptyInvalidStyle)
      .withContext('Identifier use')
      .toBeTrue();
  });

  it('should remove invalid comparator fields from UsageContext Range endpoints', () => {
    const usageContextSchema = service.cloneUsageContextSchema() as any;

    expect(usageContextSchema.properties.valueRange.properties.low.properties.comparator)
      .toBeUndefined();
    expect(usageContextSchema.properties.valueRange.properties.high.properties.comparator)
      .toBeUndefined();
  });

  it('should use the extensible UsageContextType editor for UsageContext.code', () => {
    const usageContextSchema = service.cloneUsageContextSchema() as any;

    expect(usageContextSchema.properties.code.widget.id).toBe('usage-context-code');
  });

  it('should configure question and help text as multiline string-with-css fields', () => {
    expect(service.itemSchema.properties.text.widget).toEqual(jasmine.objectContaining({
      id: 'string-with-css',
      rows: 1
    }));
    expect(service.itemSchema.properties.__$helpText.properties.text.widget).toEqual(jasmine.objectContaining({
      id: 'string-with-css',
      rows: 1
    }));
    expect(service.itemSchema.properties.prefix.widget.id).toBe('string-with-css');
    expect(service.itemSchema.properties.prefix.widget.rows).toBeUndefined();
  });

  it('should configure questionnaire description and purpose as multiline fields', () => {
    expect(service.flSchema.properties.description.widget).toEqual(jasmine.objectContaining({
      id: 'textarea',
      rows: 1
    }));
    expect(service.flSchema.properties.purpose.widget).toEqual(jasmine.objectContaining({
      id: 'textarea',
      rows: 1
    }));
    expect(service.flSchema.properties.implicitRules.widget.id).toBe('string');
    expect(service.flSchema.properties.copyright.widget.rows).toBeUndefined();
  });

  it('should configure ValueSet description and purpose as multiline fields', () => {
    expect(service.valueSetSchema.properties.description.widget).toEqual(jasmine.objectContaining({
      id: 'textarea',
      rows: 1
    }));
    expect(service.valueSetSchema.properties.purpose.widget).toEqual(jasmine.objectContaining({
      id: 'textarea',
      rows: 1
    }));
    expect(service.valueSetSchema.properties.implicitRules.widget.id).toBe('string');
    expect(service.valueSetSchema.properties.copyright.widget.rows).toBeUndefined();
  });

  it('should preserve the R5 ad Quantity comparator and reject older-version conversion', () => {
    const questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      useContext: [{
        code: {code: 'age'},
        valueQuantity: {
          value: 10,
          comparator: 'ad',
          unit: 'mL'
        }
      }]
    } as unknown as fhir.Questionnaire;

    expect(service.convertFromR5(questionnaire, 'R5')).toBe(questionnaire);
    expect(() => service.convertFromR5(questionnaire, 'R4'))
      .toThrowError(FormService.R5_QUANTITY_COMPARATOR_ERROR);
    expect(() => service.convertFromR5(questionnaire, 'STU3'))
      .toThrowError(FormService.R5_QUANTITY_COMPARATOR_ERROR);
  });

  it('should reject older-version conversion when a contained resource has an ad Quantity comparator', () => {
    const questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{
        resourceType: 'ValueSet',
        id: 'contained-valueset',
        status: 'active',
        useContext: [{
          code: {code: 'age'},
          valueQuantity: {
            value: 10,
            comparator: 'ad',
            unit: 'a'
          }
        }]
      }]
    } as unknown as fhir.Questionnaire;

    expect(service.convertFromR5(questionnaire, 'R5')).toBe(questionnaire);
    expect(() => service.convertFromR5(questionnaire, 'R4'))
      .toThrowError(FormService.R5_QUANTITY_COMPARATOR_ERROR);
    expect(() => service.convertFromR5(questionnaire, 'STU3'))
      .toThrowError(FormService.R5_QUANTITY_COMPARATOR_ERROR);
  });

  ['R4', 'R5'].forEach(version => {
    for (const nested of [false, true]) {
      it(`should normalize ${version} ${nested ? 'nested' : 'root'} null item properties before import`, () => {
        const question: any = {linkId: 'q', type: 'string', text: 'Keep this question', maxLength: 'bad'};
        const source: any = {
          resourceType: 'Questionnaire', status: 'draft',
          meta: {profile: [`http://hl7.org/fhir/${version === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]},
          item: nested ? [{...question, item: null}] : null
        };
        const original = structuredClone(source);

        const imported = service.convertToR5(source);

        expect(imported.item).toEqual(nested ? [question] : undefined);
        expect(source).toEqual(original);
      });
    }

    it(`should remove null items before ${version} import without changing other values or the source`, () => {
      const question: any = {
        id: 'original-id', linkId: 'q', type: 'string', text: 'Question', maxLength: 'bad'
      };
      const questionnaire: any = {
        resourceType: 'Questionnaire', status: 'draft',
        meta: {profile: [`http://hl7.org/fhir/${version === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]},
        item: [null, question, null, {
          linkId: 'group', type: 'group', item: [null, {
            linkId: 'nested', type: 'integer', extension: [{
              url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: '10abc', id: 'restriction-id'
            }]
          }, null, {linkId: 'empty-group', type: 'group', item: [null]}]
        }, null]
      };
      const before = JSON.stringify(questionnaire);

      const imported = service.convertToR5(questionnaire);

      expect(Util.detectFHIRVersion(imported)).toBe('R5');
      expect(imported.item).toEqual([question, {
        linkId: 'group', type: 'group', item: [questionnaire.item[3].item[1], {
          linkId: 'empty-group', type: 'group', item: []
        }]
      }]);
      expect(JSON.stringify(questionnaire)).toBe(before);
    });
  });

  it('should normalize root and nested initial attachments after STU3 conversion without changing the R5 form', () => {
    const sizeMetadata: fhir.Element = {id: 'size-note'};
    const url = 'https://example.org/image.png';
    const questionnaire: fhir.Questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      item: [{
        linkId: 'attachment',
        type: 'attachment',
        initial: [{valueAttachment: {url, size: 5}}]
      }, {
        linkId: 'group',
        type: 'group',
        item: [{
          linkId: 'nested-attachment',
          type: 'attachment',
          initial: [{valueAttachment: {url, size: 2147483647}}]
        }]
      }]
    };
    const imported = service.convertToR5(questionnaire);
    const rootItem = imported.item[0];
    const nestedItem = imported.item[1].item[0];
    for(const item of [rootItem, nestedItem]) {
      const attachment = {
        ...item.initial[0].valueAttachment,
        _size: sizeMetadata,
        height: 480,
        _height: {id: 'height-note'},
        width: 640,
        _width: {id: 'width-note'},
        frames: 2,
        _frames: {id: 'frames-note'},
        duration: 1.5,
        _duration: {id: 'duration-note'},
        pages: 3,
        _pages: {id: 'pages-note'}
      };
      item.initial[0].valueAttachment = attachment;
    }
    expect(rootItem.initial[0].valueAttachment).toEqual(jasmine.objectContaining({size: '5'}));
    expect(nestedItem.initial[0].valueAttachment).toEqual(jasmine.objectContaining({size: '2147483647'}));
    const originalR5 = JSON.stringify(imported);

    const exported = service.convertFromR5(imported, 'STU3');

    expect(exported).toEqual(jasmine.objectContaining({
      item: [{
        linkId: 'attachment',
        type: 'attachment',
        initialAttachment: {url, size: 5, _size: sizeMetadata}
      }, {
        linkId: 'group',
        type: 'group',
        item: [{
          linkId: 'nested-attachment',
          type: 'attachment',
          initialAttachment: {url, size: 2147483647, _size: sizeMetadata}
        }]
      }]
    }));
    expect(JSON.stringify(imported)).toBe(originalR5);
  });

  ['R5', 'R4', 'STU3'].forEach((version) => {
    it(`should preserve extension-only Attachment.size metadata through import and ${version} export`, () => {
      const sizeMetadata: fhir.Element = {
        id: 'size-note',
        extension: [{
          url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason',
          valueCode: 'unknown'
        }]
      };
      const expectedAttachment = {
        url: 'https://example.org/report.pdf',
        _size: sizeMetadata
      };
      const questionnaire: fhir.Questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        item: [{
          linkId: 'attachment',
          type: 'attachment',
          initial: [{
            valueAttachment: {...expectedAttachment}
          }]
        }]
      };

      const imported = service.convertToR5(questionnaire);
      expect(imported.item[0].initial[0].valueAttachment).toEqual(expectedAttachment);
      expect(imported.item[0].initial[0].valueAttachment.size).toBeUndefined();

      const exported = service.convertFromR5(imported, version);
      if(version === 'STU3') {
        expect(exported).toEqual(jasmine.objectContaining({
          item: [{
            linkId: 'attachment',
            type: 'attachment',
            initialAttachment: expectedAttachment
          }]
        }));
      }
      else {
        expect(exported.item[0].initial[0].valueAttachment).toEqual(expectedAttachment);
        expect(exported.item[0].initial[0].valueAttachment.size).toBeUndefined();
      }
    });
  });

  for (const field of ['valueBase64Binary', 'valueCanonical', 'valueCode', 'valueDate', 'valueDateTime',
    'valueId', 'valueInstant', 'valueMarkdown', 'valueOid', 'valueString', 'valueTime', 'valueUri', 'valueUrl', 'valueUuid']) {
    it(`should distinguish imported empty Extension ${field} from absent and null values in schema-form models`, () => {
      const schema: ISchema = JSON.parse(JSON.stringify(service.getExtensionSchema()));
      SchemaPreprocessor.preprocess(schema);
      const choice = {url: 'http://hl7.org/fhir/StructureDefinition/mimeType', id: 'keep',
        __$isValueX: true, __$valueType: field, __$valueTypeCategory: '__$valueTypePrimitive',
        __$valueTypePrimitive: field, [`_${field}`]: {id: 'metadata'}};
      const empty = CommonTestingModule.createProperty(schema, {...choice, [field]: ''});
      expect(empty.value[field]).toBe('');
      expect(empty.value[`_${field}`].id).toBe('metadata');
      // Parent emissions during unrelated edits must also retain the empty primitive.
      empty.searchProperty('/id').setValue('edited', false);
      expect(empty.value[field]).toBe('');
      for (const input of [choice, {...choice, [field]: null}]) {
        const absent = CommonTestingModule.createProperty(schema, input);
        expect(field in absent.value).toBeFalse();
      }
    });
  }

  it('should show the element field of a value[x] only with its value type', () => {
    const extensionSchema = service.getExtensionSchema();
    expect(extensionSchema.properties._valueString.visibleIf)
      .toEqual(extensionSchema.properties.valueString.visibleIf);
    expect(extensionSchema.properties._valueString.visibleIf.allOf[0]).toEqual({__$valueType: ['valueString']});

    const schema: ISchema = JSON.parse(JSON.stringify(extensionSchema));
    SchemaPreprocessor.preprocess(schema);
    const property = CommonTestingModule.createProperty(schema, {
      url: 'https://example.org/StructureDefinition/string',
      __$isValueX: true,
      __$valueType: 'valueString',
      __$valueTypeCategory: '__$valueTypePrimitive',
      __$valueTypePrimitive: 'valueString',
      valueString: 'a',
      _valueString: {id: 'note'}
    }) as PropertyGroup;
    expect(property.value._valueString.id).toBe('note');

    property.getProperty('__$valueType').setValue('valueInteger', false);
    property.getProperty('__$valueTypePrimitive').setValue('valueInteger', false);
    property.getProperty('valueInteger').setValue(1, false);
    expect(property.getProperty('_valueString').visible).toBeFalse();
    expect(property.value._valueString).toBeUndefined();
    expect(property.value.valueInteger).toBe(1);
  });

  it('should retain primitive metadata in inline and referenced Attachment schema-form models', () => {
    const extensionSchema = service.getExtensionSchema();
    const attachment = {
      url: 'https://example.org/report',
      _url: {id: 'url-note'},
      _data: {
        extension: [{
          url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason',
          valueCode: 'unknown'
        }]
      },
      _contentType: {
        id: 'content-type-note',
        extension: [{
          url: 'https://example.org/StructureDefinition/note',
          valueString: 'Preserve this note'
        }]
      }
    };
    for(const referenced of [false, true]) {
      const schema: ISchema = JSON.parse(JSON.stringify(extensionSchema));
      if(referenced) {
        schema.properties.valueAttachment = {$ref: '#/definitions/Attachment'};
      }
      SchemaPreprocessor.preprocess(schema);
      const property = CommonTestingModule.createProperty(schema, {
        url: 'https://example.org/StructureDefinition/attachment',
        __$isValueX: true,
        __$valueType: 'valueAttachment',
        __$valueTypeCategory: '__$valueGeneralPurposeDatatype',
        __$valueGeneralPurposeDatatype: 'valueAttachment',
        valueAttachment: attachment
      });

      expect(property.value.valueAttachment._url.id).toBe('url-note');
      expect(property.value.valueAttachment._data.extension).toEqual(attachment._data.extension);
      expect(property.value.valueAttachment._contentType).toEqual(attachment._contentType);
    }
  });

  it('should retain ids and nested extensions on every Extension primitive value in schema-form models', () => {
    const values = {
      valueBase64Binary: 'Zg==', valueBoolean: false, valueCanonical: 'https://example.org/Questionnaire/example',
      valueCode: 'example', valueDate: '2026-01-01', valueDateTime: '2026-01-01T00:00:00Z',
      valueDecimal: 2.1, valueId: 'example', valueInstant: '2026-01-01T00:00:00Z', valueInteger: 0,
      valueMarkdown: 'Example', valueOid: 'urn:oid:1.2.3', valuePositiveInt: 1, valueString: 'Example',
      valueTime: '12:00:00', valueUnsignedInt: 0, valueUri: 'https://example.org/uri',
      valueUrl: 'https://example.org/url', valueUuid: 'urn:uuid:12345678-1234-1234-1234-123456789abc'
    };
    const schema: ISchema = JSON.parse(JSON.stringify(service.getExtensionSchema()));
    SchemaPreprocessor.preprocess(schema);
    for (const [field, value] of Object.entries(values)) {
      const metadata = {id: `${field}-metadata`, extension: [{
        url: 'https://example.org/StructureDefinition/note', valueString: 'Keep this note',
        _valueString: {id: 'nested-primitive-metadata'}
      }]};
      const property = CommonTestingModule.createProperty(schema, {
        url: 'https://example.org/StructureDefinition/example',
        __$isValueX: true, __$valueType: field, __$valueTypeCategory: '__$valueTypePrimitive',
        __$valueTypePrimitive: field, [field]: value, [`_${field}`]: metadata
      });
      expect(property.value[field]).withContext(field).toEqual(value);
      const cleaned = JSON.parse(JSON.stringify(property.value));
      Util.eliminateEmptyFields(cleaned);
      expect(cleaned[`_${field}`]).withContext(field).toEqual(metadata);
      expect(property.searchProperty(`/_${field}`).schema.widget.id).withContext(field).toBe('hidden');
    }
  });

  it('should retain primitive metadata when the scalar value is absent', () => {
    const schema: ISchema = JSON.parse(JSON.stringify(service.getExtensionSchema()));
    SchemaPreprocessor.preprocess(schema);
    const metadata = {extension: [{
      url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'unknown'
    }]};
    const property = CommonTestingModule.createProperty(schema, {
      url: 'https://example.org/StructureDefinition/example',
      __$isValueX: true, __$valueType: 'valueString', __$valueTypeCategory: '__$valueTypePrimitive',
      __$valueTypePrimitive: 'valueString', _valueString: metadata
    });
    expect(property.value._valueString).toEqual(metadata);
  });

  describe('LHC-Forms configuration file', () => {
    it('should return the trimmed source and version', () => {
      expect(FormService.parseLFormsConfig(JSON.stringify({
        source: ' /fhir/r4/forms/lforms-44.1.0/ ',
        version: ' 44.1.0 ',
        comment: 'Other keys are ignored.'
      }))).toEqual({source: '/fhir/r4/forms/lforms-44.1.0', version: '44.1.0'});
    });

    it('should return null for the default configuration', () => {
      for (const content of [null, '', ' \n', '{}', '{"source": "", "version": ""}', '{"source": " ", "version": null}']) {
        expect(FormService.parseLFormsConfig(content)).withContext(String(content)).toBeNull();
      }
    });

    it('should accept JSON5 with comments, unquoted keys, and trailing commas', () => {
      const content = `{
        // Self-hosted LHC-Forms.
        source: '/lforms-44.1.0', /* relative to the base href */
        version: "44.1.0",
      }`;
      expect(FormService.parseLFormsConfig(content)).toEqual({source: '/lforms-44.1.0', version: '44.1.0'});
    });

    it('should ship a configuration file that selects the default LHC-Forms', async () => {
      const content = await service.fetchLFormsConfig();
      expect(content).toContain('// Optional: choose the LHC-Forms version and the server it is loaded from.');
      expect(FormService.parseLFormsConfig(content)).toBeNull();
    });

    it('should accept X.Y.Z versions from 37.0.0, with an optional pre-release suffix', () => {
      for (const version of ['37.0.0', '44.1.0', '44.1.0-beta.1']) {
        expect(FormService.parseLFormsConfig(JSON.stringify({source: '/lforms', version})))
          .withContext(version)
          .toEqual({source: '/lforms', version});
      }
    });

    it('should throw an error naming the file if the version is invalid or too old', () => {
      for (const version of ['v44.1.0', 'latest', '44', '44.1', '44.1.0.1', '33.0.0', '36.20.3']) {
        expect(() => FormService.parseLFormsConfig(JSON.stringify({source: '/lforms', version})))
          .withContext(version)
          .toThrowError(`Invalid assets/lforms-config.json5: "version" "${version}" must be the X.Y.Z version ` +
            '(37.0.0 or later) of the LHC-Forms copy at /lforms.');
      }
      expect(() => FormService.parseLFormsConfig('{version: "36.20.3"}'))
        .toThrowError('Invalid assets/lforms-config.json5: "version" "36.20.3" must be the X.Y.Z version ' +
          '(37.0.0 or later) of the LHC-Forms release on the NLM server.');
    });

    it('should keep the root source "/" while removing trailing slashes', () => {
      for (const source of ['/', ' // ']) {
        expect(FormService.parseLFormsConfig(JSON.stringify({source, version: '44.1.0'})))
          .withContext(source)
          .toEqual({source: '/', version: '44.1.0'});
      }
    });

    it('should return only the version if the source is not set', () => {
      for (const config of [{version: ' 44.0.0 '}, {source: '', version: '44.0.0'}, {source: ' ', version: '44.0.0'},
        {source: null, version: '44.0.0'}]) {
        expect(FormService.parseLFormsConfig(JSON.stringify(config)))
          .withContext(JSON.stringify(config))
          .toEqual({source: null, version: '44.0.0'});
      }
    });

    it('should throw an error naming the file if the source is set without the version', () => {
      for (const config of [{source: '/lforms'}, {source: '/lforms', version: ''}, {source: '/lforms', version: null}]) {
        expect(() => FormService.parseLFormsConfig(JSON.stringify(config)))
          .withContext(JSON.stringify(config))
          .toThrowError('Invalid assets/lforms-config.json5: "version" must be set when "source" is set.');
      }
    });

    it('should throw an error naming the file if the content is not a JSON5 object of strings', () => {
      expect(() => FormService.parseLFormsConfig('{source: "/lforms", version: }'))
        .toThrowError(/^Invalid assets\/lforms-config\.json5: JSON5: .+\.$/);
      for (const content of ['[]', '"44.1.0"', 'null', '42']) {
        expect(() => FormService.parseLFormsConfig(content))
          .withContext(content)
          .toThrowError('Invalid assets/lforms-config.json5: expected a JSON5 object with "source" and "version".');
      }
      expect(() => FormService.parseLFormsConfig('{"source": "/lforms", "version": 44}'))
        .toThrowError('Invalid assets/lforms-config.json5: "version" must be a string.');
      expect(() => FormService.parseLFormsConfig('{"source": ["/lforms"], "version": "44.1.0"}'))
        .toThrowError('Invalid assets/lforms-config.json5: "source" must be a string.');
    });

    describe('fetchLFormsConfig()', () => {
      it('should return the content of the file', async () => {
        const get = spyOn(service['http'], 'get').and.returnValue(of(new HttpResponse({
          body: '{"source": "/lforms", "version": "44.1.0"}',
          headers: new HttpHeaders({'Content-Type': 'application/json5'})
        })));
        await expectAsync(service.fetchLFormsConfig()).toBeResolvedTo('{"source": "/lforms", "version": "44.1.0"}');
        expect(get).toHaveBeenCalledOnceWith('assets/lforms-config.json5',
          jasmine.objectContaining({observe: 'response', responseType: 'text'}));
      });

      it('should return null for the HTML fallback page of a single-page application server', async () => {
        spyOn(service['http'], 'get').and.returnValue(of(new HttpResponse({
          body: '<!doctype html><html></html>',
          headers: new HttpHeaders({'Content-Type': 'text/html; charset=UTF-8'})
        })));
        await expectAsync(service.fetchLFormsConfig()).toBeResolvedTo(null);
      });

      it('should return null without a warning if the file is missing', async () => {
        spyOn(service['http'], 'get').and.returnValue(throwError(() => new HttpErrorResponse({status: 404})));
        spyOn(console, 'warn');
        await expectAsync(service.fetchLFormsConfig()).toBeResolvedTo(null);
        expect(console.warn).not.toHaveBeenCalled();
      });

      it('should return null with a warning if the file cannot be read', async () => {
        const error = new HttpErrorResponse({status: 500});
        spyOn(service['http'], 'get').and.returnValue(throwError(() => error));
        spyOn(console, 'warn');
        await expectAsync(service.fetchLFormsConfig()).toBeResolvedTo(null);
        expect(console.warn).toHaveBeenCalledOnceWith(
          'Unable to read assets/lforms-config.json5; loading the default LHC-Forms.', error);
      });
    });

    describe('loadLFormsLib()', () => {
      let fetchLFormsConfig: jasmine.Spy;
      let loadLForms: jasmine.Spy;
      let getSupportedLFormsVersions: jasmine.Spy;

      beforeEach(() => {
        // The common testing setup stubs loadLFormsLib(); exercise the real method with a stubbed loader.
        (service.loadLFormsLib as jasmine.Spy).and.callThrough();
        fetchLFormsConfig = spyOn(service, 'fetchLFormsConfig').and.resolveTo(null);
        loadLForms = spyOn(FormService.lformsLoader, 'loadLForms').and.resolveTo('44.1.0');
        getSupportedLFormsVersions = spyOn(FormService.lformsLoader, 'getSupportedLFormsVersions')
          .and.resolveTo(['45.0.0', '44.1.0']);
      });

      it('should load the configured copy without querying the NLM version list', async () => {
        fetchLFormsConfig.and.resolveTo('{"source": "/lforms-44.1.0/", "version": "44.1.0"}');
        spyOn(console, 'warn');
        await expectAsync(service.loadLFormsLib()).toBeResolvedTo('44.1.0');
        expect(loadLForms).toHaveBeenCalledOnceWith('44.1.0', undefined, '/lforms-44.1.0');
        expect(getSupportedLFormsVersions).not.toHaveBeenCalled();
        expect(console.warn).not.toHaveBeenCalled();
      });

      it('should load the copy at the server root from the page origin, not from the NLM server', async () => {
        fetchLFormsConfig.and.resolveTo('{source: "/", version: "44.1.0"}');
        await expectAsync(service.loadLFormsLib()).toBeResolvedTo('44.1.0');
        // Not "/", which lforms-loader would turn into the protocol-relative "//webcomponent/...".
        expect(loadLForms).toHaveBeenCalledOnceWith('44.1.0', undefined, window.location.origin);
        expect(getSupportedLFormsVersions).not.toHaveBeenCalled();
      });

      it('should warn and resolve to the loaded version if it differs from the configured one', async () => {
        fetchLFormsConfig.and.resolveTo('{source: "/lforms", version: "44.1.0"}');
        loadLForms.and.resolveTo('45.0.0');
        spyOn(console, 'warn');
        await expectAsync(service.loadLFormsLib()).toBeResolvedTo('45.0.0');
        expect(console.warn).toHaveBeenCalledOnceWith(
          'Loaded LHC-Forms version 45.0.0 from /lforms, but assets/lforms-config.json5 sets version 44.1.0.');
      });

      it('should reject with an error naming the configured source if it fails to load', async () => {
        fetchLFormsConfig.and.resolveTo('{"source": "/no-such-dir", "version": "44.1.0"}');
        loadLForms.and.rejectWith(new Event('error'));
        spyOn(console, 'error');
        await expectAsync(service.loadLFormsLib()).toBeRejectedWithError('Unable to retrieve the files from /no-such-dir');
        expect(console.error).toHaveBeenCalledWith(
          'lforms-loader.loadLForms() failed to load LHC-Forms from /no-such-dir');
      });

      it('should reject an invalid configuration without loading LHC-Forms', async () => {
        fetchLFormsConfig.and.resolveTo('{"source": "/lforms-44.1.0", "version": "v44.1.0"}');
        await expectAsync(service.loadLFormsLib())
          .toBeRejectedWithError(/^Invalid assets\/lforms-config\.json5: "version" "v44\.1\.0"/);
        expect(loadLForms).not.toHaveBeenCalled();
        expect(getSupportedLFormsVersions).not.toHaveBeenCalled();
      });

      it('should load the configured version from the NLM server without querying the version list', async () => {
        fetchLFormsConfig.and.resolveTo('{version: "44.0.0"}');
        loadLForms.and.resolveTo('44.0.0');
        await expectAsync(service.loadLFormsLib()).toBeResolvedTo('44.0.0');
        expect(loadLForms).toHaveBeenCalledOnceWith('44.0.0');
        expect(getSupportedLFormsVersions).not.toHaveBeenCalled();
      });

      it('should reject with an error naming the configured version if it fails to load from the NLM server',
        async () => {
          fetchLFormsConfig.and.resolveTo('{version: "99.0.0"}');
          loadLForms.and.rejectWith(new Event('error'));
          spyOn(console, 'error');
          await expectAsync(service.loadLFormsLib())
            .toBeRejectedWithError('Unable to retrieve version 99.0.0 from the NLM server');
          expect(console.error).toHaveBeenCalledWith(
            'lforms-loader.loadLForms() failed to load LHC-Forms version 99.0.0');
          expect(getSupportedLFormsVersions).not.toHaveBeenCalled();
        });

      for (const [description, content] of [
        ['is not available', null],
        ['has empty values', '{"source": "", "version": ""}']
      ]) {
        it(`should load the latest NLM version if the configuration file ${description}`, async () => {
          fetchLFormsConfig.and.resolveTo(content);
          await expectAsync(service.loadLFormsLib()).toBeResolvedTo('45.0.0');
          expect(getSupportedLFormsVersions).toHaveBeenCalledTimes(1);
          expect(loadLForms).toHaveBeenCalledOnceWith('45.0.0');
        });
      }
    });

    describe('initialize()', () => {
      let originalLFormsLoaded$: typeof FormService._lformsLoaded$;

      beforeEach(() => {
        // Erroring the shared subject would affect later tests; use a fresh one.
        originalLFormsLoaded$ = FormService._lformsLoaded$;
        FormService._lformsLoaded$ = new Subject<string>();
      });

      afterEach(() => {
        FormService._lformsLoaded$ = originalLFormsLoaded$;
      });

      it('should report an invalid configuration as an LHC-Forms loading failure, not a JSON5 one', async () => {
        const configError = 'Invalid assets/lforms-config.json5: "version" must be set when "source" is set.';
        (service.loadLFormsLib as jasmine.Spy).and.rejectWith(new Error(configError));
        spyOn(console, 'error');
        let reportedError: Error;
        FormService.lformsLoaded$.subscribe({error: (error) => reportedError = error});

        await expectAsync(service.initialize()).toBeResolvedTo(false);
        expect(reportedError?.message).toBe(`Failed to load LHC-Forms: ${configError}`);
        expect(service.lformsVersion).toBe('ERROR');
      });

      it('should report the configured files that fail to load without repeating the prefix', async () => {
        // The common testing setup stubs loadLFormsLib(); exercise the real method with a failing loader.
        (service.loadLFormsLib as jasmine.Spy).and.callThrough();
        spyOn(service, 'fetchLFormsConfig').and.resolveTo('{source: "/no-such-dir", version: "44.1.0"}');
        spyOn(FormService.lformsLoader, 'loadLForms').and.rejectWith(new Event('error'));
        spyOn(console, 'error');
        let reportedError: Error;
        FormService.lformsLoaded$.subscribe({error: (error) => reportedError = error});

        await expectAsync(service.initialize()).toBeResolvedTo(false);
        expect(reportedError?.message).toBe('Failed to load LHC-Forms: Unable to retrieve the files from /no-such-dir');
      });
    });
  });

  describe('host window of the window-open API', () => {
    afterEach(() => {
      service.windowOpenerUrl = null;
    });

    it('should use the opener window if opened with window.open()', () => {
      const opener = {postMessage: jasmine.createSpy('postMessage')};
      const originalOpener = window.opener;
      window.opener = opener;
      try {
        expect(service.getHostWindow()).toBe(opener as any);
        expect(service.isEmbedded()).toBeFalse();
      } finally {
        window.opener = originalOpener;
      }
    });

    it('should use the parent window if embedded in an iframe', () => {
      // Karma runs the specs in an iframe, unless debug.html is used.
      const embedded = window.parent !== window;
      expect(service.isEmbedded()).toBe(embedded);
      expect(service.getHostWindow()).toBe(embedded ? window.parent : null);
    });

    it('should post messages to the host window with the referrer origin as target origin', () => {
      const host = {postMessage: jasmine.createSpy('postMessage')};
      spyOn(service, 'getHostWindow').and.returnValue(host as any);
      service.windowOpenerUrl = 'https://parent.example.com/app?x=1#y';

      expect(service.windowOpenerUrl).toBe('https://parent.example.com/app?x=1#y');
      expect(service.windowOpenerOrigin).toBe('https://parent.example.com');
      expect(service.notifyWindowOpener({type: 'initialized'})).toBeTrue();
      expect(host.postMessage).toHaveBeenCalledOnceWith({type: 'initialized'}, 'https://parent.example.com');
    });

    it('should not use a referrer that is not an absolute http or https URL', () => {
      const host = {postMessage: jasmine.createSpy('postMessage')};
      spyOn(service, 'getHostWindow').and.returnValue(host as any);
      spyOn(console, 'error');
      service.windowOpenerUrl = 'https://parent.example.com/app';

      service.windowOpenerUrl = 'not-a-url';

      expect(service.windowOpenerUrl).toBeNull();
      expect(service.windowOpenerOrigin).toBeNull();
      expect(console.error).toHaveBeenCalledOnceWith(jasmine.stringContaining('"not-a-url"'));
      expect(service.notifyWindowOpener({type: 'initialized'})).toBeFalse();
      expect(host.postMessage).not.toHaveBeenCalled();
    });

    it('should reset the referrer without an error', () => {
      spyOn(console, 'error');
      service.windowOpenerUrl = 'https://parent.example.com/app';

      service.windowOpenerUrl = null;

      expect(service.windowOpenerUrl).toBeNull();
      expect(service.windowOpenerOrigin).toBeNull();
      expect(console.error).not.toHaveBeenCalled();
    });

    it('should guard pending autosaves unless a window-open host receives the updates', () => {
      const autosaveStorage = TestBed.inject(AutosaveStorageService);
      const host = spyOn(service, 'getHostWindow').and.returnValue(null);
      expect(autosaveStorage.isUnloadGuardEnabled()).toBeTrue();

      service.windowOpenerUrl = 'https://parent.example.com/app';
      expect(autosaveStorage.isUnloadGuardEnabled()).toBeTrue();

      host.and.returnValue(window);
      expect(autosaveStorage.isUnloadGuardEnabled()).toBeFalse();

      service.windowOpenerUrl = null;
      expect(autosaveStorage.isUnloadGuardEnabled()).toBeTrue();
    });

    it('should not post messages without a host window', () => {
      spyOn(service, 'getHostWindow').and.returnValue(null);
      service.windowOpenerUrl = 'https://parent.example.com/app';

      expect(service.notifyWindowOpener({type: 'initialized'})).toBeFalse();
    });

    it('should not post messages or report errors after the session ended', () => {
      const host = {postMessage: jasmine.createSpy('postMessage')};
      spyOn(service, 'getHostWindow').and.returnValue(host as any);
      const convertSpy = spyOn(service, 'convertFromR5').and.throwError('not convertible');
      const showMessage = spyOn(service, 'showMessage');
      service.windowOpenerUrl = 'https://parent.example.com/app';

      expect(service.isWindowOpenerSessionEnded()).toBeFalse();
      service.endWindowOpenerSession();
      expect(service.isWindowOpenerSessionEnded()).toBeTrue();

      expect(service.notifyWindowOpener({type: 'canceled'})).toBeFalse();
      expect(service.notifyWindowOpener({
        type: 'updateQuestionnaire',
        questionnaire: {resourceType: 'Questionnaire', status: 'draft'}
      }, true)).toBeFalse();
      expect(host.postMessage).not.toHaveBeenCalled();
      expect(convertSpy).not.toHaveBeenCalled();
      expect(showMessage).not.toHaveBeenCalled();
    });
  });

  describe('incompatible opener notification', () => {
    let showMessage: jasmine.Spy;
    let hostWindow: {postMessage: jasmine.Spy};
    /**
     * Send an updateQuestionnaire message with a questionnaire that uses the R5-only Quantity comparator "ad",
     * so that it cannot be converted to the requested R4.
     *
     * @param alwaysReportError - Passed to notifyWindowOpener().
     * @returns Return value of notifyWindowOpener().
     */
    const notifyWithIncompatibleQuestionnaire = (alwaysReportError?: boolean): boolean => {
      const questionnaire = {
        resourceType: 'Questionnaire',
        status: 'draft',
        useContext: [{
          code: {code: 'age'},
          valueQuantity: {
            value: 10,
            comparator: 'ad',
            unit: 'mL'
          }
        }]
      } as unknown as fhir.Questionnaire;
      return service.notifyWindowOpener({type: 'updateQuestionnaire', questionnaire}, alwaysReportError);
    };
    const expectedMessage = [
      'Questionnaire update not sent',
      FormService.R5_QUANTITY_COMPARATOR_ERROR +
        ' The parent application has not received the latest Questionnaire.',
      MessageType.DANGER
    ] as const;

    beforeEach(() => {
      // Independent of whether Karma runs the specs in an iframe (window.parent) or not (debug.html).
      hostWindow = {postMessage: jasmine.createSpy('postMessage')};
      spyOn(service, 'getHostWindow').and.returnValue(hostWindow as any);
      service.windowOpenerUrl = 'https://parent.example.com';
      service['_windowOpenerFhirVersion'] = 'R4';
      spyOn(console, 'error');
      showMessage = spyOn(service, 'showMessage');
    });

    afterEach(() => {
      service.windowOpenerUrl = null;
    });

    it('should report an incompatible opener notification without repeating the dialog', () => {
      expect(notifyWithIncompatibleQuestionnaire()).toBeFalse();
      expect(notifyWithIncompatibleQuestionnaire()).toBeFalse();
      expect(console.error).toHaveBeenCalledWith(
        'Unable to send the questionnaire to the parent window.',
        jasmine.any(Error)
      );
      expect(showMessage).toHaveBeenCalledOnceWith(...expectedMessage);
      expect(hostWindow.postMessage).not.toHaveBeenCalled();
    });

    it('should repeat the dialog when alwaysReportError is set', () => {
      expect(notifyWithIncompatibleQuestionnaire()).toBeFalse();
      expect(notifyWithIncompatibleQuestionnaire(true)).toBeFalse();
      expect(showMessage).toHaveBeenCalledTimes(2);
      expect(showMessage.calls.mostRecent().args).toEqual([...expectedMessage]);
      expect(hostWindow.postMessage).not.toHaveBeenCalled();
    });

    it('should keep the conversion error until a questionnaire is sent', () => {
      expect(service.getWindowOpenerNotificationError()).toBe('');
      notifyWithIncompatibleQuestionnaire();
      expect(service.getWindowOpenerNotificationError()).toBe(FormService.R5_QUANTITY_COMPARATOR_ERROR);

      expect(service.notifyWindowOpener({
        type: 'updateQuestionnaire',
        questionnaire: {resourceType: 'Questionnaire', status: 'draft'}
      })).toBeTrue();
      expect(service.getWindowOpenerNotificationError()).toBe('');
    });

    it('should withhold an STU3 update if a Binary lacks required content', () => {
      service.windowOpenerFhirVersion = 'STU3';
      const binary: fhir.Binary = {resourceType: 'Binary', id: 'document', contentType: 'application/pdf'};
      const questionnaire: fhir.Questionnaire = {resourceType: 'Questionnaire', status: 'draft', contained: [binary]};

      expect(service.notifyWindowOpener({type: 'updateQuestionnaire', questionnaire})).toBeFalse();
      expect(hostWindow.postMessage).not.toHaveBeenCalled();
      expect(showMessage).toHaveBeenCalledOnceWith(
        'Questionnaire update not sent', jasmine.stringContaining('<li>Binary #document</li>'), MessageType.DANGER
      );

      binary.data = 'AQID';
      expect(service.notifyWindowOpener({type: 'updateQuestionnaire', questionnaire})).toBeTrue();
      expect(hostWindow.postMessage.calls.mostRecent().args[0].questionnaire.contained).toEqual([
        {resourceType: 'Binary', id: 'document', contentType: 'application/pdf', content: 'AQID'}
      ]);
    });
  });

  describe('when localStorage is not accessible, but IndexedDB is', () => {
    let autosaveStorage: AutosaveStorageService;

    beforeEach(async () => {
      const securityError = new DOMException('Access is denied', 'SecurityError');
      spyOnProperty(window, 'localStorage', 'get').and.throwError(securityError);
      spyOnProperty(window, 'sessionStorage', 'get').and.throwError(securityError);
      spyOn(console, 'error');
      autosaveStorage = TestBed.inject(AutosaveStorageService);
      // src/test.ts stubs init() for the other tests; it uses the database of the test.
      (AutosaveStorageService.prototype.init as jasmine.Spy).and.callThrough();
      await autosaveStorage.init();
    });

    afterEach(async () => {
      await autosaveStorage.whenIdle();
      autosaveStorage.ngOnDestroy();
      await deleteAutosaveDb();
    });

    it('should autosave the form in IndexedDB', async () => {
      const questionnaire = {resourceType: 'Questionnaire', status: 'draft', title: 'Saved'} as fhir.Questionnaire;
      spyOn(service, 'notifyWindowOpener').and.returnValue(false);

      service.autoSaveForm(questionnaire);
      await autosaveStorage.whenIdle();

      expect(autosaveStorage.backend).toBe('indexedDB');
      expect(service.isAutoSaved()).toBeTrue();
      const otherTab = TestBed.runInInjectionContext(() => new AutosaveStorageService());
      try {
        await otherTab.init();
        expect(otherTab.get('fhirQuestionnaire')).toEqual(jasmine.objectContaining({title: 'Saved'}));
      }
      finally {
        otherTab.ngOnDestroy();
      }
    });
  });

  describe('when the browser storage is not accessible', () => {
    beforeEach(async () => {
      const securityError = new DOMException('Access is denied', 'SecurityError');
      spyOn(indexedDB, 'open').and.throwError(securityError);
      spyOnProperty(window, 'localStorage', 'get').and.throwError(securityError);
      spyOnProperty(window, 'sessionStorage', 'get').and.throwError(securityError);
      spyOn(console, 'warn');
      spyOn(console, 'error');
      // src/test.ts stubs init() for the other tests.
      (AutosaveStorageService.prototype.init as jasmine.Spy).and.callThrough();
      await TestBed.inject(AutosaveStorageService).init();
      (console.error as jasmine.Spy).calls.reset();
    });

    afterEach(async () => {
      TestBed.inject(AutosaveStorageService).ngOnDestroy();
      await deleteAutosaveDb();
    });

    it('should read, store, and remove items without throwing', () => {
      expect(service.getStorageItem('localStorage', 'key')).toBeNull();
      expect(() => service.setStorageItem('sessionStorage', 'key', 'value')).not.toThrow();
      expect(() => service.removeStorageItem('localStorage', 'key')).not.toThrow();
      expect(console.error).toHaveBeenCalledTimes(3);
      expect(console.error).toHaveBeenCalledWith('Unable to read "key" from localStorage.', jasmine.any(DOMException));
    });

    it('should neither autosave nor restore the form', () => {
      spyOn(service, 'notifyWindowOpener').and.returnValue(false);
      spyOn(service, 'showMessage');

      service.autoSaveForm({resourceType: 'Questionnaire', status: 'draft', title: 'Unsaved'} as fhir.Questionnaire);

      expect(TestBed.inject(AutosaveStorageService).backend).toBe('none');
      expect(service.isAutoSaved()).toBeFalse();
    });

    it('should warn once that the form is not saved automatically', () => {
      const showMessage = spyOn(service, 'showMessage');

      service.autoSave('state', 'fl-editor');
      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'unsaved'});

      expect(showMessage).toHaveBeenCalledOnceWith(
        'Form not saved automatically',
        jasmine.stringContaining('storage is not accessible'),
        MessageType.WARNING
      );
    });

    it('should not warn while a window-open host receives the changes', () => {
      const showMessage = spyOn(service, 'showMessage');
      spyOn(service, 'getHostWindow').and.returnValue(window);
      service.windowOpenerUrl = 'https://parent.example.com/app';

      service.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', id: 'unsaved'});

      expect(showMessage).not.toHaveBeenCalled();
    });

    it('should clear the tree node status map', () => {
      service.treeNodeStatusMap = {node1: {treeNodeId: 'node1', linkId: 'q1'}};
      expect(() => service.clearAutoSavedTreeNodeStatusMap()).not.toThrow();
      expect(service.treeNodeStatusMap).toEqual({});
    });
  });

  describe('browser storage items', () => {
    afterEach(() => {
      localStorage.removeItem('formServiceSpecKey');
    });

    it('should read, store, and remove an item', () => {
      service.setStorageItem('localStorage', 'formServiceSpecKey', 'value');
      expect(localStorage.getItem('formServiceSpecKey')).toBe('value');
      expect(service.getStorageItem('localStorage', 'formServiceSpecKey')).toBe('value');
      service.removeStorageItem('localStorage', 'formServiceSpecKey');
      expect(service.getStorageItem('localStorage', 'formServiceSpecKey')).toBeNull();
    });
  });

  it('should update __$helpText', () => {
    const clonedSample = traverse(sampleJson).clone();
    service.updateFhirQuestionnaire(clonedSample);
    expect(clonedSample.item[0].__$helpText).toEqual(sampleJson.item[0].item[2]);
    expect(clonedSample.item[0].item[2]).toBeUndefined();
  });

  it('should remove lforms code from meta.tag[].code', () => {
    const q: fhir.Questionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      meta: {
        tag: [
          { code: 'c1', system: 's1', display: 'd1' },
          { code: 'lformsVersion:xxxxx', system: 's2', display: 'd2' },
          { code: 'c3', system: 's3', display: 'd3' },
        ]
      }
    };

    const updatedQ = service.updateFhirQuestionnaire(q);
    expect(updatedQ.meta.tag).toEqual([
      {code: 'c1', system: 's1', display: 'd1'},
      {code: 'c3', system: 's3', display: 'd3'}
    ]);
  });

  it('should handle deleting an enableWhen row when the node has no errors', () => {
    service.treeNodeStatusMap = {
      node1: {
        treeNodeId: 'node1',
        linkId: 'q1'
      }
    };

    expect(() => service.deleteErrorAndAdjustEnableWhenIndexes('node1', 0)).not.toThrow();
    expect(service.treeNodeStatusMap.node1.hasError).toBeFalse();
    expect(service.treeNodeStatusMap.node1.errors).toEqual({});
  });

  it('should remove deleted enableWhen errors and shift later enableWhen error indexes', () => {
    service.treeNodeStatusMap = {
      node1: {
        treeNodeId: 'node1',
        linkId: 'q1',
        hasError: true,
        errors: {
          enableWhen_0: [{message: 'first'}],
          enableWhen_2: [{message: 'third'}],
          linkId: [{message: 'duplicate'}]
        }
      }
    };

    service.deleteErrorAndAdjustEnableWhenIndexes('node1', 1);

    expect(service.treeNodeStatusMap.node1.errors.enableWhen_0).toEqual([{message: 'first'}]);
    expect(service.treeNodeStatusMap.node1.errors.enableWhen_1).toEqual([{message: 'third'}]);
    expect(service.treeNodeStatusMap.node1.errors.enableWhen_2).toBeUndefined();
    expect(service.treeNodeStatusMap.node1.errors.linkId).toEqual([{message: 'duplicate'}]);
    expect(service.treeNodeStatusMap.node1.hasError).toBeTrue();
  });

  it('should limit Attachment enableWhen operators to existence checks', () => {
    expect(service.getEnableWhenOperatorListByAnswerType('attachment').map((option) => option.option))
      .toEqual(['exists', 'notexists']);
  });

  it('should restore lazy Identifier.assigner.identifier schema', () => {
    const identifierItems = service.getFormLevelSchema()?.properties?.identifier?.items as any;
    const firstLevelIdentifier = identifierItems?.properties?.assigner?.properties?.identifier;
    expect(firstLevelIdentifier)
      .withContext('Identifier.assigner.identifier should be an object in the form-level schema')
      .toBeDefined();
    expect(firstLevelIdentifier?.type).toBe('object', 'Should keep FHIR object shape');
    expect(firstLevelIdentifier?.properties?.assigner?.properties?.identifier)
      .withContext('Form-level schema should not pre-expand nested identifier levels')
      .toBeUndefined();
    expect(firstLevelIdentifier?.properties?.assigner?.additionalProperties)
      .withContext('Form-level child assigner should preserve deeper identifiers returned from dialogs')
      .toBeTrue();

    const dialogIdentifier = service.cloneIdentifierSchema() as any;
    const firstLevelArray = dialogIdentifier?.properties?.assigner?.properties?.identifier;
    expect(firstLevelArray)
      .withContext('Identifier.assigner.identifier should be an array in the dialog schema')
      .toBeDefined();
    expect(firstLevelArray?.type).toBe('array', 'Dialog schema should use array type for table editing');
    expect(firstLevelArray?.maxItems).toBe(1, 'Dialog schema should have maxItems: 1 for 0..1 cardinality');

    expect(firstLevelArray?.items?.properties?.assigner?.properties?.identifier)
      .withContext('Dialog schema should add only the next editable level; nested dialogs get a fresh schema')
      .toBeUndefined();
    expect(firstLevelArray?.items?.properties?.assigner?.additionalProperties)
      .withContext('Dialog child assigner should preserve deeper identifiers returned from nested dialogs')
      .toBeTrue();
  });

  it('should restore Reference.identifier only in cycle-safe scoped schemas', () => {
    const valueSetSchema = service.getResourceSchema('ValueSet') as any;
    expect(valueSetSchema?.definitions?.Reference?.properties?.identifier)
      .withContext('Contained ValueSet References should preserve imported identifiers')
      .toBeDefined();
    expect(valueSetSchema?.definitions?.Reference?.properties?.identifier?.properties?.assigner?.$ref)
      .withContext('The scoped Identifier assigner must not point back to the shared Reference')
      .toBeUndefined();
    expect(valueSetSchema?.definitions?.Reference?.properties?.identifier?.properties?.assigner?.additionalProperties)
      .withContext('Deeper imported assigner identifiers should remain preserved')
      .toBeTrue();

    const formUsageContext = service.getFormLevelSchema()?.properties?.useContext?.items as any;
    expect(formUsageContext?.properties?.valueReference?.properties?.identifier)
      .withContext('Form-level Usage Context should retain Reference.identifier')
      .toBeDefined();

    const dialogUsageContext = service.cloneUsageContextSchema() as any;
    const dialogIdentifier = dialogUsageContext?.properties?.valueReference?.properties?.identifier;
    expect(dialogIdentifier)
      .withContext('Usage Context dialog should retain Reference.identifier')
      .toBeDefined();
    expect(dialogIdentifier?.type).toBe('array');
    expect(dialogIdentifier?.maxItems).toBe(1);

    const importedValueSet = {
      resourceType: 'ValueSet',
      status: 'active',
      identifier: [{
        system: 'http://example.org/identifier',
        value: 'example',
        assigner: {
          identifier: {
            system: 'http://example.org/assigner-identifier',
            value: 'nested-example',
            assigner: {
              identifier: {value: 'deep-example'}
            }
          }
        }
      }],
      useContext: [{
        code: {
          system: 'http://terminology.hl7.org/CodeSystem/usage-context-type',
          code: 'focus'
        },
        valueReference: {
          reference: 'PlanDefinition/example',
          identifier: {value: 'reference-identifier'}
        }
      }]
    };
    const valueSetProperty = CommonTestingModule.createProperty(valueSetSchema, importedValueSet);
    expect(valueSetProperty.value.identifier[0].assigner.identifier.value)
      .withContext('Imported ValueSet Identifier.assigner.identifier should be preserved')
      .toBe('nested-example');
    expect(valueSetProperty.value.identifier[0].assigner.identifier.assigner.identifier.value)
      .withContext('Identifier descendants beyond the scoped schema should be preserved')
      .toBe('deep-example');
    expect(valueSetProperty.value.useContext[0].valueReference.identifier.value)
      .withContext('Imported ValueSet UsageContext Reference.identifier should be preserved')
      .toBe('reference-identifier');
  });

});
