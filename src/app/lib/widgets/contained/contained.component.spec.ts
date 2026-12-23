import {ContainedResourceService} from '../../../services/contained-resource.service';
import {SharedObjectService} from '../../../services/shared-object.service';
import {EXTENSION_URL_RENDERING_XHTML, EXTENSION_URL_TEMPLATE_EXTRACT, EXTENSION_URL_TEMPLATE_EXTRACT_BUNDLE} from '../../constants/constants';
import {TableComponent} from '../table/table.component';
import {ContainedComponent} from './contained.component';
import {getBinaryByteSize, getContainedResourceDisplay} from './contained-resource-display.util';
import fhir from 'fhir/r4';
import type fhir5 from 'fhir/r5';
import {of, Subject} from 'rxjs';

describe('ContainedComponent', () => {
  let component: ContainedComponent;
  let addItem: jasmine.Spy;
  let showDialog: jasmine.Spy;

  beforeEach(() => {
    component = Object.create(ContainedComponent.prototype) as ContainedComponent;
    component.cdr = jasmine.createSpyObj('ChangeDetectorRef', ['markForCheck']);
    addItem = jasmine.createSpy('addItem');
    showDialog = jasmine.createSpy('showDialog');
    Object.defineProperty(component, 'containedResourceService', {
      value: new ContainedResourceService()
    });
    component['dialogService'] = {showDialog} as any;
    component['formProperty'] = {value: [], addItem} as any;
  });

  it('adds one valid arbitrary FHIR resource selected from a local file', async () => {
    const input = {
      files: [new File([JSON.stringify({
        resourceType: 'Patient',
        id: 'patient-1',
        active: true
      })], 'patient.json', {type: 'application/fhir+json; fhirVersion=4.0'})],
      value: 'patient.json'
    };

    await component.onResourceFileSelected({target: input} as unknown as Event);

    expect(addItem).toHaveBeenCalledTimes(1);
    const resource = addItem.calls.mostRecent().args[0];
    expect(resource.active).toBeTrue();
    expect(component['containedResourceService'].getVersionInfo(resource)?.version).toBe('R4');
    expect(input.value).toBe('');
    expect(component.pendingActionMessage).toBe('');
  });

  it('blocks competing actions during a file read and unlocks after a read error', async () => {
    const file = new File(['{}'], 'resource.json');
    let rejectRead: (error: Error) => void;
    spyOn(file, 'text').and.returnValue(new Promise<string>((_, reject) => rejectRead = reject));
    const pending = component.onResourceFileSelected({target: {files: [file]}} as unknown as Event);
    const pick = spyOn(component, 'openBinaryFilePicker');
    const moveUp = spyOn(TableComponent.prototype, 'onMoveUp');
    const moveDown = spyOn(TableComponent.prototype, 'onMoveDown');

    expect(component.pendingActionMessage).toBeTruthy();
    component.onEditProperty(0);
    component.onAddMenuItem('create-value-set', {});
    component.onAddMenuItem('add-binary', {});
    component.onMoveUp(1);
    component.onMoveDown(0);
    component.confirmRemoveProperty(0);
    expect(pick).not.toHaveBeenCalled();
    expect(moveUp).not.toHaveBeenCalled();
    expect(moveDown).not.toHaveBeenCalled();
    expect(showDialog).not.toHaveBeenCalled();

    rejectRead(new Error('Read failed'));
    await pending;
    expect(showDialog).toHaveBeenCalledWith(jasmine.anything(), 'Unable to import contained resource', 'Read failed');
    expect(component.pendingActionMessage).toBe('');
    component.onAddMenuItem('add-binary', {});
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('does not start a file read while a ValueSet editor is open', async () => {
    const closed = new Subject<boolean>();
    spyOn(component, 'openDialog').and.returnValue({afterClosed: () => closed} as any);
    component.addItemWithAlert(null);
    const file = new File(['{"resourceType":"Patient","id":"p1"}'], 'patient.json');
    const read = spyOn(file, 'text').and.callThrough();
    const event = {target: {files: [file]}} as unknown as Event;
    await component.onResourceFileSelected(event);
    expect(read).not.toHaveBeenCalled();

    closed.next(false);
    await component.onResourceFileSelected(event);
    expect(addItem).toHaveBeenCalledTimes(1);
  });

  it('rejects a generated id taken while confirming normalization', async () => {
    showDialog.and.callFake(() => {
      component['formProperty'].value.push({resourceType: 'Binary', id: 'Patient-1'});
      return {result: Promise.resolve('import')};
    });
    const file = new File(['{"resourceType":"Patient"}'], 'patient.json');
    await component.onResourceFileSelected({target: {files: [file]}} as unknown as Event);

    expect(addItem).not.toHaveBeenCalled();
    expect(showDialog).toHaveBeenCalledWith(jasmine.anything(), 'Unable to import contained resource', 'Id must be unique.');
    expect(component.pendingActionMessage).toBe('');
  });

  for (const removedWhile of ['reading the file', 'confirming normalization']) {
    it(`reports a resource file imported after the table was removed while ${removedWhile}`, async () => {
      const destroy = () => {
        component['subscriptions'] = [];
        component.ngOnDestroy();
      };
      const resource = removedWhile === 'reading the file'
        ? {resourceType: 'Patient', id: 'patient-1'}
        : {resourceType: 'Observation', meta: {versionId: '3'}};
      const file = new File([JSON.stringify(resource)], 'resource.json', {type: 'application/json'});
      if (removedWhile === 'reading the file') {
        spyOn(file, 'text').and.callFake(async () => {
          destroy();
          return JSON.stringify(resource);
        });
      }
      else {
        showDialog.and.callFake(() => {
          destroy();
          return {result: Promise.resolve('import')};
        });
      }
      const input = {files: [file], value: 'resource.json'};

      await component.onResourceFileSelected({target: input} as unknown as Event);

      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).toHaveBeenCalledWith(
        jasmine.anything(), jasmine.any(String), jasmine.stringContaining('Add it again.')
      );
      expect(input.value).toBe('');
    });
  }

  it('asks before adding a resource that requires contained-resource normalization', async () => {
    showDialog.and.returnValue({result: Promise.resolve('import')});
    const input = {
      files: [new File([JSON.stringify({
        resourceType: 'Observation',
        meta: {versionId: '3'}
      })], 'observation.json', {type: 'application/json'})],
      value: 'observation.json'
    };

    await component.onResourceFileSelected({target: input} as unknown as Event);

    expect(showDialog).toHaveBeenCalledOnceWith(
      jasmine.anything(),
      'Normalize contained resource',
      '<p>A contained id was generated: <strong>Observation-1</strong>.</p>' +
      '<p>FHIR does not permit these fields on contained resources, so they will be removed: ' +
      '<strong>meta.versionId</strong>.</p>' +
      '<p>The source file will not be changed.</p>',
      jasmine.anything()
    );
    expect(addItem).toHaveBeenCalledTimes(1);
    const resource = addItem.calls.mostRecent().args[0];
    expect(resource.id).toBe('Observation-1');
    expect(resource.meta).toBeUndefined();
  });

  it('asks before adding a Binary with conflicting content and data', async () => {
    showDialog.and.returnValue({result: Promise.resolve('cancel')});
    const input = {
      files: [new File([JSON.stringify({
        resourceType: 'Binary', id: 'b1', contentType: 'image/png', data: 'AQID', content: 'AQIE'
      })], 'binary.json', {type: 'application/json'})],
      value: 'binary.json'
    };

    await component.onResourceFileSelected({target: input} as unknown as Event);

    expect(showDialog).toHaveBeenCalledOnceWith(
      jasmine.anything(),
      'Normalize contained resource',
      jasmine.stringMatching(/^These contained Binary resources .*<li>Binary #b1<\/li>.*The source file will not be changed\.<\/p>$/),
      jasmine.anything()
    );
    expect(addItem).not.toHaveBeenCalled();
  });

  it('escapes imported values in an import error', async () => {
    const input = {
      files: [new File([JSON.stringify({
        resourceType: 'Patient',
        id: '<b>x</b>'
      })], 'patient.json', {type: 'application/json'})],
      value: 'patient.json'
    };

    await component.onResourceFileSelected({target: input} as unknown as Event);

    expect(addItem).not.toHaveBeenCalled();
    expect(showDialog).toHaveBeenCalledOnceWith(
      jasmine.anything(),
      'Unable to import contained resource',
      'The resource id &quot;&lt;b&gt;x&lt;/b&gt;&quot; is not a valid FHIR id.'
    );
  });

  it('does not add an invalid resource and reports the error', async () => {
    const input = {
      files: [new File(['{"not":"fhir"}'], 'invalid.json', {type: 'application/json'})],
      value: 'invalid.json'
    };

    await component.onResourceFileSelected({target: input} as unknown as Event);

    expect(addItem).not.toHaveBeenCalled();
    expect(showDialog).toHaveBeenCalledWith(
      jasmine.anything(),
      'Unable to import contained resource',
      'The selected JSON does not have a valid resourceType.'
    );
  });

  it('imports a selected server resource through contained-resource normalization', async () => {
    showDialog.and.returnValue({result: Promise.resolve('import')});
    const configureSearch = jasmine.createSpy('configureForContainedResourceImport');
    const open = jasmine.createSpy('open');
    open.and.returnValues(
      {result: Promise.resolve(true)},
      {
        componentInstance: {configureForContainedResourceImport: configureSearch},
        hidden: of(undefined),
        result: Promise.resolve({
          resourceType: 'Practitioner',
          id: 'p2',
          meta: {lastUpdated: '2026-09-02T12:00:00Z'},
          active: true
        })
      }
    );
    Object.defineProperty(component, 'modalService', {value: {open}});
    const server = {version: 'R4'};
    Object.defineProperty(component, 'fhirService', {value: {getFhirServer: () => server}});

    await component['importResourceFromFHIRServer']();

    expect(configureSearch).toHaveBeenCalled();
    expect(addItem).toHaveBeenCalledTimes(1);
    const imported = addItem.calls.mostRecent().args[0];
    expect(imported.active).toBeTrue();
    expect(imported.meta).toBeUndefined();
    expect(component['containedResourceService'].getVersionInfo(imported)).toEqual({
      version: 'R4',
      confidence: 'authoritative',
      source: 'fhir-server'
    });
  });

  describe('importing a resource whose id is already used', () => {
    const existing = [
      {resourceType: 'ValueSet', id: 'vs1', status: 'active'},
      {resourceType: 'Patient', id: 'patient-template', active: false, gender: 'female'}
    ];
    let reset: jasmine.Spy;

    /**
     * Select a local file with the given resource.
     *
     * @param resource - Resource JSON to import.
     */
    async function importFile(resource: object): Promise<void> {
      const input = {
        files: [new File([JSON.stringify(resource)], 'resource.json', {type: 'application/json'})],
        value: 'resource.json'
      };
      await component.onResourceFileSelected({target: input} as unknown as Event);
    }

    beforeEach(() => {
      reset = jasmine.createSpy('reset');
      component['formProperty'] = {value: existing, addItem, reset} as any;
    });

    it('replaces the contents of a resource of the same type and keeps its id', async () => {
      showDialog.and.returnValue({result: Promise.resolve('replace')});

      await importFile({resourceType: 'Patient', id: 'patient-template', active: true});

      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(),
        'Replace contained resource',
        jasmine.stringContaining('A contained Patient with id <strong>patient-template</strong> already exists.'),
        [{label: 'Cancel', value: 'cancel'}, {label: 'Replace', value: 'replace'}]
      );
      expect(addItem).not.toHaveBeenCalled();
      expect(reset).toHaveBeenCalledTimes(1);
      const [resources, onlySelf] = reset.calls.mostRecent().args;
      expect(onlySelf).toBeFalse();
      expect(resources[0]).toBe(existing[0]);
      expect(resources[1]).toEqual(jasmine.objectContaining({resourceType: 'Patient', id: 'patient-template', active: true}));
      expect(resources[1].gender).toBeUndefined();
      expect(component['containedResourceService'].getVersionInfo(resources[1])?.confidence).toBe('unknown');
    });

    it('keeps the existing resource when replacement is canceled', async () => {
      showDialog.and.returnValue({result: Promise.resolve('cancel')});

      await importFile({resourceType: 'Patient', id: 'patient-template', active: true});

      expect(reset).not.toHaveBeenCalled();
      expect(addItem).not.toHaveBeenCalled();
      expect(component.pendingActionMessage).toBe('');
    });

    it('rejects a resource of another type', async () => {
      await importFile({resourceType: 'Observation', id: 'patient-template', status: 'final'});

      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(),
        'Unable to import contained resource',
        'A contained Patient with id &quot;patient-template&quot; already exists. It can only be replaced by a Patient resource.'
      );
      expect(reset).not.toHaveBeenCalled();
      expect(addItem).not.toHaveBeenCalled();
    });
  });

  describe('editing a resource in its dialog', () => {
    const existing = [
      {resourceType: 'ValueSet', id: 'vs1', status: 'active'},
      {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQID', content: 'BAUG'}
    ];
    let reset: jasmine.Spy;

    beforeEach(() => {
      reset = jasmine.createSpy('reset');
      const properties = existing.map((value) => ({
        value,
        getProperty: (name: string) => ({value: value[name]})
      }));
      component['formProperty'] = {value: existing, properties, reset} as any;
      component['elementRef'] = {nativeElement: document.createElement('div')};
    });

    it('rebuilds the row with the saved resource, removing fields that are absent from it', () => {
      const saved = {resourceType: 'Binary', id: 'logo', contentType: 'audio/mpeg', data: 'BwgJ'};
      const closed = new Subject<any>();
      spyOn(component, 'openDialog').and.returnValue({afterClosed: () => closed} as any);

      component.onEditProperty(1);
      closed.next(saved);

      expect(component.openDialog).toHaveBeenCalledOnceWith(jasmine.objectContaining(
        {resourceType: 'Binary', indexInContained: 1}));
      expect(reset).toHaveBeenCalledOnceWith([existing[0], saved], false);
    });

    it('keeps the row when the dialog is closed without changes', () => {
      const closed = new Subject<any>();
      spyOn(component, 'openDialog').and.returnValue({afterClosed: () => closed} as any);

      component.onEditProperty(1);
      closed.next(false);

      expect(reset).not.toHaveBeenCalled();
    });

    for(const dirty of [true, false]) {
      it(`closes a ${dirty ? 'dirty' : 'clean'} Binary editor and rejects late saves when its table is removed`, () => {
        const closed = new Subject<fhir.Binary>();
        const dialog = {
          componentInstance: {resourceType: 'Binary', hasUnsavedBinaryChanges: dirty, closeForRefresh: jasmine.createSpy('closeForRefresh')},
          afterClosed: () => closed
        };
        spyOn(component, 'openDialog').and.returnValue(dialog as any);
        component['subscriptions'] = [];
        component.onEditProperty(1);

        component.ngOnDestroy();
        expect(showDialog).not.toHaveBeenCalled();
        closed.next({resourceType: 'Binary', id: 'logo', contentType: 'text/plain', data: 'QQ=='});

        expect(dialog.componentInstance.closeForRefresh).toHaveBeenCalledTimes(1);
        expect(reset).not.toHaveBeenCalled();
        if(dirty) {
          expect(showDialog).toHaveBeenCalledOnceWith(jasmine.anything(), 'Binary changes discarded',
            jasmine.stringContaining('To reapply them'));
        }
        else {
          expect(showDialog).not.toHaveBeenCalled();
        }
      });
    }
  });

  it('routes Add menu actions to ValueSet creation and file upload', () => {
    spyOn(component, 'addItemWithAlert');
    spyOn(component, 'openResourceFilePicker');
    spyOn(component, 'openBinaryFilePicker');
    const serverImport = spyOn<any>(component, 'importResourceFromFHIRServer');

    component.onAddMenuItem('create-value-set', {});
    component.onAddMenuItem('upload-file', {});
    component.onAddMenuItem('import-server', {});
    component.onAddMenuItem('add-binary', {});

    expect(component.addItemWithAlert).toHaveBeenCalledTimes(1);
    expect(component.openResourceFilePicker).toHaveBeenCalledTimes(1);
    expect(serverImport).toHaveBeenCalledTimes(1);
    expect(component.openBinaryFilePicker).toHaveBeenCalledTimes(1);
  });

  describe('adding a binary file', () => {
    it('opens a selected file for review and adds it as a contained Binary', async () => {
      const existing = [{resourceType: 'Binary', id: 'logo'}];
      component['formProperty'] = {value: existing, addItem} as any;
      const openDialog = spyOn(component, 'openDialog').and.callFake((data) => ({
        afterClosed: () => of({...data.newResource, id: 'company-logo'})
      }) as any);
      const input = {
        files: [new File([new Uint8Array([1, 2, 3])], 'logo.png', {type: 'image/png'})],
        value: 'logo.png'
      };

      await component.onBinaryFileSelected({target: input} as unknown as Event);

      expect(openDialog).toHaveBeenCalledOnceWith({
        resourceType: 'Binary',
        newResource: jasmine.objectContaining({
          resourceType: 'Binary', id: 'logo-2', contentType: 'image/png', data: 'AQID'
        }),
        getContainedResources: jasmine.any(Function),
        indexInContained: -1
      } as any);
      expect(addItem).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        resourceType: 'Binary', id: 'company-logo', contentType: 'image/png', data: 'AQID'
      }));
      expect(showDialog).not.toHaveBeenCalled();
      expect(input.value).toBe('');
    });

    it('does not add a reviewed file when the dialog is canceled', async () => {
      spyOn(component, 'openDialog').and.returnValue({afterClosed: () => of(false)} as any);
      const input = {
        files: [new File([new Uint8Array([1])], 'logo.png', {type: 'image/png'})],
        value: 'logo.png'
      };

      await component.onBinaryFileSelected({target: input} as unknown as Event);

      expect(component.openDialog).toHaveBeenCalledTimes(1);
      expect(addItem).not.toHaveBeenCalled();
      expect(component.pendingActionMessage).toBe('');
    });

    it('reports a rejected file with its escaped name and does not add it', async () => {
      const input = {
        files: [new File([], '<i>empty.png', {type: 'image/png'})],
        value: '<i>empty.png'
      };

      await component.onBinaryFileSelected({target: input} as unknown as Event);

      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(),
        'Unable to add binary file',
        'The file &quot;&lt;i&gt;empty.png&quot; is empty.'
      );
      expect(input.value).toBe('');
    });

    it('rejects an invalid file name and resets the file input', async () => {
      const input = {
        files: [new File([new Uint8Array([1])], '~logo.png', {type: 'image/png'})],
        value: '~logo.png'
      };

      await component.onBinaryFileSelected({target: input} as unknown as Event);

      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(), 'Unable to add binary file', 'Invalid file name: ~logo.png'
      );
      expect(input.value).toBe('');
    });

    it('reports a file read after the table was removed and does not add it', async () => {
      const file = new File([new Uint8Array([1])], 'logo.png', {type: 'image/png'});
      spyOn(file, 'arrayBuffer').and.callFake(async () => {
        component['subscriptions'] = [];
        component.ngOnDestroy();
        return new Uint8Array([1]).buffer;
      });
      const openDialog = spyOn(component, 'openDialog');
      const input = {files: [file], value: 'logo.png'};

      await component.onBinaryFileSelected({target: input} as unknown as Event);

      expect(openDialog).not.toHaveBeenCalled();
      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(), 'Unable to add binary file', jasmine.stringContaining('Add it again.')
      );
      expect(input.value).toBe('');
    });

    it('reports a reviewed file added after the table was removed and does not add it', async () => {
      const closed = new Subject<any>();
      let opened: () => void;
      const reviewing = new Promise<void>(resolve => opened = resolve);
      spyOn(component, 'openDialog').and.callFake(() => {
        opened();
        return {afterClosed: () => closed} as any;
      });
      const input = {
        files: [new File([new Uint8Array([1])], 'logo.png', {type: 'image/png'})],
        value: 'logo.png'
      };
      const pending = component.onBinaryFileSelected({target: input} as unknown as Event);
      await reviewing;
      expect(component.pendingActionMessage).toBeTruthy();
      component['subscriptions'] = [];
      component.ngOnDestroy();
      closed.next({resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQ=='});
      await pending;

      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).toHaveBeenCalledOnceWith(
        jasmine.anything(), 'Unable to add binary file', jasmine.stringContaining('Add it again.')
      );
    });

    it('labels the row action of a Binary as an edit action with the edit icon', () => {
      component['formProperty'] = {properties: [
        {value: {resourceType: 'Binary', id: 'logo'}},
        {value: {resourceType: 'Observation', id: 'obs'}}
      ]} as any;

      expect(component.getEditActionLabel(0)).toBe('Edit contained binary resource');
      expect(component.getEditActionIcon(0)).toBe(component.faEdit);
      expect(component.getEditActionIcon(1)).toBe(component.faView);
    });

    it('summarizes a Binary by its size and content type', () => {
      expect(getContainedResourceDisplay({resourceType: 'Binary', contentType: 'image/png', data: 'AQ\nID'}))
        .toBe('3 B, image/png');
      expect(getContainedResourceDisplay({resourceType: 'Binary', contentType: 'audio/mpeg'})).toBe('audio/mpeg');
      expect(getBinaryByteSize({resourceType: 'Binary', data: 'A'.repeat(4 * 1024)})).toBe(3 * 1024);
    });
  });

  it('blocks deleting a resource referenced only by an item-level templateExtract', () => {
    const sharedObjectService = new SharedObjectService();
    // The form-level model has no items; they come from the current Questionnaire.
    sharedObjectService.currentQuestionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      item: [{
        linkId: 'q1',
        type: 'string',
        extension: [{
          url: EXTENSION_URL_TEMPLATE_EXTRACT,
          extension: [{url: 'template', valueReference: {reference: '#patient-template'}}]
        }]
      }]
    };
    Object.defineProperty(component, 'sharedObjectService', {value: sharedObjectService});
    const formLevelRoot = {
      value: {resourceType: 'Questionnaire', status: 'draft'},
      getProperty: () => ({value: []})
    };
    component['formProperty'] = {
      properties: [{value: {resourceType: 'Patient', id: 'patient-template'}}],
      findRoot: () => formLevelRoot
    } as any;
    const parentConfirm = spyOn(TableComponent.prototype, 'confirmRemoveProperty');

    component.confirmRemoveProperty(0);

    expect(showDialog).toHaveBeenCalledTimes(1);
    expect(showDialog.calls.mostRecent().args[2]).toBe(
      'The contained resource #patient-template is referenced by Template-based extraction and cannot be deleted.'
    );
    expect(parentConfirm).not.toHaveBeenCalled();
  });

  describe('deleting a resource referenced elsewhere in the questionnaire', () => {
    let parentConfirm: jasmine.Spy;

    /**
     * Set up the form-level model and the current items, then try to delete the first
     * contained resource.
     *
     * @param formLevel - R4 or R5 form-level fields, including contained; the first one is deleted.
     * @param items - Current Questionnaire items.
     */
    function removeFirstResource(
      formLevel: Partial<fhir.Questionnaire> | Partial<fhir5.Questionnaire>,
      items: fhir.QuestionnaireItem[] = []
    ): void {
      const sharedObjectService = new SharedObjectService();
      sharedObjectService.currentQuestionnaire = {resourceType: 'Questionnaire', status: 'draft', item: items};
      Object.defineProperty(component, 'sharedObjectService', {value: sharedObjectService});
      const formLevelRoot = {
        value: {resourceType: 'Questionnaire', status: 'draft', ...formLevel},
        getProperty: () => ({value: []})
      };
      component['formProperty'] = {
        properties: formLevel.contained.map(resource => ({value: resource})),
        findRoot: () => formLevelRoot
      } as any;
      parentConfirm = spyOn(TableComponent.prototype, 'confirmRemoveProperty');
      component.confirmRemoveProperty(0);
    }

    /**
     * Check that deletion was blocked with a message.
     *
     * @param message - Expected warning message.
     */
    function expectBlocked(message: string): void {
      expect(showDialog).toHaveBeenCalledTimes(1);
      expect(showDialog.calls.mostRecent().args.slice(1, 3)).toEqual(['Contained resource is in use', message]);
      expect(parentConfirm).not.toHaveBeenCalled();
    }

    /**
     * Build the warning for a reference found by the generic search. The message dialog
     * renders HTML, so the location is HTML-escaped, e.g. ' as &#39;.
     *
     * @param resourceId - Id of the referenced resource.
     * @param location - Unescaped location of the reference.
     * @returns Expected warning message.
     */
    function referencedAt(resourceId: string, location: string): string {
      return `The contained resource #${resourceId} is referenced at ` +
        `${location.replace(/'/g, '&#39;')} and cannot be deleted.`;
    }

    it('blocks deleting a Bundle referenced by templateExtractBundle', () => {
      removeFirstResource({
        contained: [{resourceType: 'Bundle', id: 'bundle-template', type: 'transaction'} as fhir.Bundle],
        extension: [{url: EXTENSION_URL_TEMPLATE_EXTRACT_BUNDLE, valueReference: {reference: '#bundle-template'}}]
      });

      expectBlocked(
        'The contained resource #bundle-template is referenced by Template-based extraction and cannot be deleted.'
      );
    });

    it('blocks deleting a resource referenced by any extension valueReference', () => {
      removeFirstResource({
        contained: [{resourceType: 'Patient', id: 'pt'}],
        extension: [
          {url: 'http://example.org/other', valueString: 'x'},
          {url: 'http://example.org/subject', valueReference: {reference: '#pt'}}
        ]
      });

      expectBlocked(referencedAt(
        'pt', "Questionnaire.extension('http://example.org/subject').valueReference.reference"
      ));
    });

    it('escapes the resource id in the template extraction warning', () => {
      removeFirstResource({
        contained: [{resourceType: 'Patient', id: 'x<b>y</b>&z'}],
        extension: [{
          url: EXTENSION_URL_TEMPLATE_EXTRACT,
          extension: [{url: 'template', valueReference: {reference: '#x<b>y</b>&z'}}]
        }]
      });

      expectBlocked(
        'The contained resource #x&lt;b&gt;y&lt;/b&gt;&amp;z is referenced by Template-based extraction and cannot be deleted.'
      );
    });

    it('escapes the resource id and location once in the generic reference warning', () => {
      removeFirstResource({
        contained: [{resourceType: 'ValueSet', id: 'x<b>y</b>&z', status: 'active'}]
      }, [{linkId: 'q<&>', type: 'choice', answerValueSet: '#x<b>y</b>&z'}]);

      expectBlocked(
        'The contained resource #x&lt;b&gt;y&lt;/b&gt;&amp;z is referenced at ' +
        'Questionnaire.item.where(linkId=&#39;q&lt;&amp;&gt;&#39;).answerValueSet and cannot be deleted.'
      );
    });

    it('blocks deleting a ValueSet referenced by a nested item answerValueSet, and escapes the location', () => {
      removeFirstResource({contained: [{resourceType: 'ValueSet', id: 'vs1', status: 'active'} as fhir.ValueSet]}, [{
        linkId: 'group',
        type: 'group',
        item: [{linkId: "<b>q'1</b>", type: 'choice', answerValueSet: '#vs1'}]
      }]);

      expectBlocked(
        'The contained resource #vs1 is referenced at Questionnaire.item.where(linkId=&#39;group&#39;)' +
        '.item.where(linkId=&#39;&lt;b&gt;q\\&#39;1&lt;/b&gt;&#39;).answerValueSet and cannot be deleted.'
      );
    });

    it('blocks deleting a resource referenced by another contained resource', () => {
      removeFirstResource({contained: [
        {resourceType: 'ValueSet', id: 'vs1', status: 'active'} as fhir.ValueSet,
        {resourceType: 'Questionnaire', id: 'q-template', status: 'draft', item: [
          {linkId: 'a', type: 'choice', answerValueSet: '#vs1'}
        ]} as fhir.Questionnaire
      ]});

      expectBlocked(referencedAt(
        'vs1', "Questionnaire.contained.where(id='q-template').item.where(linkId='a').answerValueSet"
      ));
    });

    it('asks for confirmation when only the resource itself or form builder fields refer to it', () => {
      removeFirstResource({
        contained: [{resourceType: 'Patient', id: 'pt', link: [{other: {reference: '#pt'}, type: 'seealso'}]} as fhir.Patient],
        extension: [{url: 'http://example.org/text', valueString: 'pt'}],
        ['__$internal' as string]: '#pt'
      }, [{linkId: 'q', type: 'string', text: '#ptx'}]);

      expect(showDialog).not.toHaveBeenCalled();
      expect(parentConfirm).toHaveBeenCalledOnceWith(0, 'Are you sure you want to delete this row?');
    });

    it('asks for confirmation when only ordinary text fields look like the local reference', () => {
      removeFirstResource({
        contained: [
          {resourceType: 'Patient', id: '1'},
          {resourceType: 'ValueSet', id: 'vs2', status: 'active', compose: {include: [{
            system: 'http://example.org/codes', concept: [{code: '#1', display: '#1'}]
          }]}} as fhir.ValueSet
        ],
        extension: [{url: 'http://example.org/note', valueString: '#1'}]
      }, [{
        linkId: 'q1',
        type: 'choice',
        text: '#1',
        prefix: '#1',
        answerOption: [{valueString: '#1'}],
        initial: [{valueString: '#1'}]
      }]);

      expect(showDialog).not.toHaveBeenCalled();
      expect(parentConfirm).toHaveBeenCalledOnceWith(0, 'Are you sure you want to delete this row?');
    });

    describe('from XHTML', () => {
      const logo = {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQID'} as fhir.Binary;

      /**
       * Create a rendering-xhtml extension.
       *
       * @param xhtml - XHTML text.
       * @returns rendering-xhtml extension.
       */
      const xhtmlExtension = (xhtml: string): fhir.Extension => ({url: EXTENSION_URL_RENDERING_XHTML, valueString: xhtml});

      it('blocks deleting a Binary used as an image in an item text', () => {
        removeFirstResource({contained: [logo]}, [{
          linkId: 'q1',
          type: 'display',
          text: 'Logo',
          _text: {extension: [xhtmlExtension('<p>Logo: <img alt="logo" src="#logo"/></p>')]}
        }]);

        expectBlocked(referencedAt(
          'logo', `Questionnaire.item.where(linkId='q1')._text.extension('${EXTENSION_URL_RENDERING_XHTML}').valueString`
        ));
      });

      ["<img src='#logo'>", '<img src=#logo />', '<img SRC = #logo >', '<a href="#logo">Logo</a>'].forEach((xhtml) => {
        it(`blocks deleting a Binary referenced by ${xhtml}`, () => {
          removeFirstResource({contained: [logo], _title: {extension: [xhtmlExtension(xhtml)]}} as any);

          expectBlocked(referencedAt(
            'logo', `Questionnaire._title.extension('${EXTENSION_URL_RENDERING_XHTML}').valueString`
          ));
        });
      });

      it('blocks deleting a Binary used as an image in help text', () => {
        removeFirstResource({contained: [logo]}, [{
          linkId: 'q1',
          type: 'string',
          ['__$helpText' as string]: {
            linkId: 'q1-help',
            type: 'display',
            text: 'Help',
            _text: {extension: [xhtmlExtension('<img src="#logo">')]}
          }
        } as fhir.QuestionnaireItem]);

        expectBlocked(referencedAt(
          'logo', "Questionnaire.item.where(linkId='q1').item.where(linkId='q1-help')._text" +
          `.extension('${EXTENSION_URL_RENDERING_XHTML}').valueString`
        ));
      });

      it('blocks deleting a Binary used as an image in a contained resource narrative', () => {
        removeFirstResource({contained: [
          logo,
          {resourceType: 'Patient', id: 'pt', text: {status: 'generated', div: '<div xmlns="http://www.w3.org/1999/xhtml"><img src="#logo"/></div>'}}
        ]});

        expectBlocked(referencedAt('logo', "Questionnaire.contained.where(id='pt').text.div"));
      });

      it('asks for confirmation when XHTML only mentions the id or references another id', () => {
        removeFirstResource({contained: [logo]}, [{
          linkId: 'q1',
          type: 'display',
          text: '<img src="#logo">',
          _text: {extension: [
            xhtmlExtension('<p>See #logo, <img src="#logo2"> and <img data-src="#logo"></p>'),
            {url: 'http://example.org/note', valueString: '<img src="#logo">'}
          ]}
        }]);

        expect(showDialog).not.toHaveBeenCalled();
        expect(parentConfirm).toHaveBeenCalledOnceWith(0, 'Are you sure you want to delete this row?');
      });
    });

    it('blocks deleting a resource referenced by an extension valueCanonical', () => {
      removeFirstResource({
        contained: [{resourceType: 'ValueSet', id: 'vs1', status: 'active'} as fhir.ValueSet],
        extension: [{url: 'http://example.org/value-set', valueCanonical: '#vs1'}]
      });

      expectBlocked(referencedAt(
        'vs1', "Questionnaire.extension('http://example.org/value-set').valueCanonical"
      ));
    });

    it('blocks deleting a ValueSet included by another contained ValueSet', () => {
      removeFirstResource({contained: [
        {resourceType: 'ValueSet', id: 'vs1', status: 'active'} as fhir.ValueSet,
        {resourceType: 'ValueSet', id: 'vs2', status: 'active', compose: {include: [{valueSet: ['#vs1']}]}} as fhir.ValueSet
      ]});

      expectBlocked(referencedAt(
        'vs1', "Questionnaire.contained.where(id='vs2').compose.include[0].valueSet[0]"
      ));
    });

    it('blocks deleting a resource referenced by another canonical field', () => {
      removeFirstResource({contained: [
        {resourceType: 'Questionnaire', id: 'q1', status: 'active'} as fhir.Questionnaire,
        {resourceType: 'Questionnaire', id: 'q2', status: 'active', derivedFrom: ['#q1']} as fhir.Questionnaire
      ]});

      expectBlocked(referencedAt('q1', "Questionnaire.contained.where(id='q2').derivedFrom[0]"));
    });

    for(const field of ['validCodedValueSet', 'normalCodedValueSet', 'abnormalCodedValueSet', 'criticalCodedValueSet']) {
      it(`blocks deleting a ValueSet referenced by R5 ObservationDefinition ${field}`, () => {
        const definition: fhir5.ObservationDefinition = {
          resourceType: 'ObservationDefinition', id: 'od', status: 'active', code: {text: 'Example'},
          qualifiedValue: [{[field]: '#vs1'}]
        };
        removeFirstResource({contained: [
          {resourceType: 'ValueSet', id: 'vs1', status: 'active'}, definition
        ]});

        expectBlocked(referencedAt(
          'vs1', `Questionnaire.contained.where(id='od').qualifiedValue[0].${field}`
        ));
      });
    }

    it('blocks deleting a SubscriptionTopic referenced by an R5 trigger datatype', () => {
      const topic: fhir5.SubscriptionTopic = {
        resourceType: 'SubscriptionTopic', id: 'topic', status: 'active', url: 'http://example.org/topic'
      };
      const plan: fhir5.PlanDefinition = {
        resourceType: 'PlanDefinition', id: 'plan', status: 'active',
        action: [{trigger: [{type: 'data-added', subscriptionTopic: '#topic'}]}]
      };
      removeFirstResource({contained: [topic, plan]});

      expectBlocked(referencedAt(
        'topic', "Questionnaire.contained.where(id='plan').action[0].trigger[0].subscriptionTopic"
      ));
    });

    for(const field of ['specimenRequirement', 'observationRequirement', 'observationResultRequirement']) {
      it(`blocks deleting a definition referenced by R5 ActivityDefinition ${field}`, () => {
        const target: fhir5.SpecimenDefinition | fhir5.ObservationDefinition = field === 'specimenRequirement'
          ? {resourceType: 'SpecimenDefinition', id: 'definition', status: 'active'}
          : {resourceType: 'ObservationDefinition', id: 'definition', status: 'active', code: {text: 'Example'}};
        const activity: fhir5.ActivityDefinition = {
          resourceType: 'ActivityDefinition', id: 'activity', status: 'active', [field]: ['#definition']
        };
        removeFirstResource({contained: [target, activity]});

        expectBlocked(referencedAt(
          'definition', `Questionnaire.contained.where(id='activity').${field}[0]`
        ));
      });
    }
  });

  describe('importing from a FHIR server', () => {
    const originalServer = {id: 1, endpoint: 'https://example.org/r5', version: 'R5'};
    const importServer = {id: 2, endpoint: 'https://example.org/r4', version: 'R4'};
    let currentServer: typeof originalServer;
    let setFhirServer: jasmine.Spy;

    beforeEach(() => {
      currentServer = originalServer;
      setFhirServer = jasmine.createSpy('setFhirServer').and.callFake((server) => currentServer = server);
      Object.defineProperty(component, 'fhirService', {value: {
        getFhirServer: () => currentServer,
        setFhirServer
      }});
    });

    /**
     * Mock the server dialog, which selects the import server, and the search dialog.
     *
     * @param selection - Result of the search dialog; a rejected promise when it is dismissed.
     */
    function mockDialogs(selection: Promise<unknown>): void {
      const open = jasmine.createSpy('open').and.returnValues(
        {result: Promise.resolve(true).then((result) => {
          currentServer = importServer;
          return result;
        })},
        {componentInstance: {configureForContainedResourceImport: () => {}}, hidden: of(undefined), result: selection}
      );
      Object.defineProperty(component, 'modalService', {value: {open}});
    }

    it('restores the questionnaire server after importing a resource', async () => {
      mockDialogs(Promise.resolve({resourceType: 'Practitioner', id: 'p2'}));

      await component['importResourceFromFHIRServer']();

      expect(addItem).toHaveBeenCalledTimes(1);
      expect(component['containedResourceService'].getVersionInfo(addItem.calls.mostRecent().args[0])?.version)
        .toBe('R4');
      expect(setFhirServer).toHaveBeenCalledOnceWith(originalServer);
      expect(currentServer).toBe(originalServer);
    });

    it('restores the questionnaire server when the search is canceled', async () => {
      mockDialogs(Promise.reject('dismissed'));

      await component['importResourceFromFHIRServer']();

      expect(addItem).not.toHaveBeenCalled();
      expect(setFhirServer).toHaveBeenCalledOnceWith(originalServer);
      expect(component.pendingActionMessage).toBe('');
    });

    it('dismisses the pending search and restores the server if the host replaces the form', async () => {
      let started: () => void;
      const searching = new Promise<void>(resolve => started = resolve);
      let dismiss: () => void;
      const result = new Promise<void>((_, reject) => dismiss = () => reject('dismissed'));
      const open = jasmine.createSpy('open').and.returnValues(
        {result: Promise.resolve(true)},
        {componentInstance: {configureForContainedResourceImport: started}, result, dismiss, hidden: of(undefined)}
      );
      Object.defineProperty(component, 'modalService', {value: {open}});
      component['subscriptions'] = [];

      const pending = component['importResourceFromFHIRServer']();
      await searching;
      currentServer = importServer;
      component.ngOnDestroy();
      await pending;

      expect(addItem).not.toHaveBeenCalled();
      expect(showDialog).not.toHaveBeenCalled();
      expect(currentServer).toBe(originalServer);
      expect(component.pendingActionMessage).toBe('');
    });

    it('does not reset an unchanged server', async () => {
      const open = jasmine.createSpy('open').and.returnValue({result: Promise.reject('dismissed')});
      Object.defineProperty(component, 'modalService', {value: {open}});

      await component['importResourceFromFHIRServer']();

      expect(setFhirServer).not.toHaveBeenCalled();
    });
  });
});
