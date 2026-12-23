import { ResourceDlgComponent } from './resource-dlg.component';
import { SharedObjectService } from '../../../services/shared-object.service';
import { ContainedResourceService } from '../../../services/contained-resource.service';
import { MessageDlgOptions, MessageType } from '../message-dlg/message-dlg.component';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { EMPTY, firstValueFrom, Subject } from 'rxjs';
import type fhir from 'fhir/r4';

type ResourceDialogInternals = {
  input?: fhir.Resource;
  readonly resourceJson: string;
  originalResourceId: string;
  changedValue: fhir.Resource;
  sharedObjectService: SharedObjectService;
  data: {
    formProperty: {
      findRoot: () => {
        value?: fhir.Questionnaire;
        getProperty: (path: string) => {value: unknown};
      };
    };
  };
  isReferencedResourceIdChanged(): boolean;
};

const TEMPLATE_EXTRACT_URL = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-templateExtract';

describe('ResourceDlgComponent', () => {
  it('rechecks the live table before saving a previously valid ValueSet id', () => {
    const dialog = Object.create(ResourceDlgComponent.prototype) as ResourceDlgComponent;
    const contained: fhir.Binary[] = [];
    Object.assign(dialog, {
      resourceType: 'ValueSet',
      changedValue: {resourceType: 'ValueSet', id: 'report'},
      vsForm: {emptyId: false, hasErrors: () => false},
      data: {getContainedResources: () => contained},
      containedResourceService: new ContainedResourceService(),
      matDialogRef: jasmine.createSpyObj('matDialogRef', ['close'])
    });
    const alert = spyOn(dialog, 'alertErrors');
    contained.push({resourceType: 'Binary', id: 'report', contentType: 'text/plain'});

    dialog.save();
    expect(alert).toHaveBeenCalledOnceWith('Id must be unique.');
    expect(dialog.matDialogRef.close).not.toHaveBeenCalled();

    dialog.changedValue.id = 'report-2';
    dialog.save();
    expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith(dialog.changedValue);
  });

  it('should remove internal Form Builder fields from read-only resource JSON', () => {
    const internals = Object.create(ResourceDlgComponent.prototype) as ResourceDialogInternals;
    internals.input = {
      resourceType: 'Patient',
      id: 'patient-1',
      __$fhirVersionInfo: {version: 'R4'},
      meta: {
        tag: [{
          code: 'visible',
          __$internalCodingState: true
        }]
      }
    } as unknown as fhir.Resource;

    expect(JSON.parse(internals.resourceJson)).toEqual({
      resourceType: 'Patient',
      id: 'patient-1',
      meta: {tag: [{code: 'visible'}]}
    });
  });

  it('should reject an id change that would break a Usage Context reference', () => {
    const internals = Object.create(ResourceDlgComponent.prototype) as ResourceDialogInternals;
    internals.originalResourceId = 'vs1';
    internals.changedValue = {resourceType: 'ValueSet', id: 'renamed'};
    internals.data = {
      formProperty: {
        findRoot: () => ({
          getProperty: () => ({
            value: [{
              code: {code: 'workflow'},
              valueReference: {reference: '#vs1'}
            }]
          })
        })
      }
    };

    expect(internals.isReferencedResourceIdChanged()).toBeTrue();
  });

  it('should reject an id change that would break a templateExtract reference', () => {
    const internals = Object.create(ResourceDlgComponent.prototype) as ResourceDialogInternals;
    internals.sharedObjectService = new SharedObjectService();
    internals.originalResourceId = 'vs1';
    internals.changedValue = {resourceType: 'ValueSet', id: 'renamed'};
    internals.data = {
      formProperty: {
        findRoot: () => ({
          value: {
            resourceType: 'Questionnaire',
            status: 'draft',
            extension: [{
              url: TEMPLATE_EXTRACT_URL,
              extension: [{url: 'template', valueReference: {reference: '#vs1'}}]
            }]
          },
          getProperty: () => ({value: []})
        })
      }
    };

    expect(internals.isReferencedResourceIdChanged()).toBeTrue();
  });

  it('should reject an id change that would break an item-level templateExtract reference', () => {
    const internals = Object.create(ResourceDlgComponent.prototype) as ResourceDialogInternals;
    internals.sharedObjectService = new SharedObjectService();
    // The form-level model has no items; they come from the current Questionnaire.
    internals.sharedObjectService.currentQuestionnaire = {
      resourceType: 'Questionnaire',
      status: 'draft',
      item: [{
        linkId: 'group',
        type: 'group',
        item: [{
          linkId: 'q1',
          type: 'string',
          extension: [{
            url: TEMPLATE_EXTRACT_URL,
            extension: [{url: 'template', valueReference: {reference: '#vs1'}}]
          }]
        }]
      }]
    };
    internals.originalResourceId = 'vs1';
    internals.changedValue = {resourceType: 'ValueSet', id: 'renamed'};
    internals.data = {
      formProperty: {
        findRoot: () => ({
          value: {resourceType: 'Questionnaire', status: 'draft'},
          getProperty: () => ({value: []})
        })
      }
    };

    expect(internals.isReferencedResourceIdChanged()).toBeTrue();
  });

  describe('Binary view', () => {
    it('should preview image, audio and video data with data URLs', () => {
      expect(ResourceDlgComponent.createBinaryView({
        resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQ\nID'
      })).toEqual({
        contentType: 'image/png',
        size: '3 B',
        previewKind: 'image',
        previewUrl: 'data:image/png;base64,AQID',
        downloadUrl: 'data:application/octet-stream;base64,AQID',
        downloadName: 'logo'
      });
      expect(ResourceDlgComponent.createBinaryView(
        {resourceType: 'Binary', contentType: 'audio/mpeg', data: 'AQID'}
      ).previewKind).toBe('audio');
      expect(ResourceDlgComponent.createBinaryView(
        {resourceType: 'Binary', contentType: 'Video/MP4', data: 'AQID'}
      ).previewKind).toBe('video');
    });

    it('should preview content types with parameters using their type and subtype', () => {
      expect(ResourceDlgComponent.createBinaryView(
        {resourceType: 'Binary', contentType: 'image/svg+xml; charset=utf-8', data: 'AQID'}
      )).toEqual(jasmine.objectContaining({
        contentType: 'image/svg+xml; charset=utf-8',
        previewKind: 'image',
        previewUrl: 'data:image/svg+xml;base64,AQID'
      }));
      expect(ResourceDlgComponent.createBinaryView(
        {resourceType: 'Binary', contentType: 'Video/MP4; codecs="avc1"', data: 'AQID'}
      ).previewUrl).toBe('data:video/mp4;base64,AQID');
    });

    it('should only offer a download for other or unsafe content types', () => {
      ['application/pdf', 'text/html', 'image/png;x=">', 'image/png;x', 'image/png x', "image/a'b",
        'image/', ''].forEach((contentType) => {
        const view = ResourceDlgComponent.createBinaryView({resourceType: 'Binary', contentType, data: 'AQID'});
        expect(view.previewKind).withContext(contentType).toBeNull();
        expect(view.previewUrl).withContext(contentType).toBeNull();
        expect(view.downloadUrl).withContext(contentType).toBe('data:application/octet-stream;base64,AQID');
      });
    });

    it('should offer neither a preview nor a download for missing or invalid data', () => {
      [undefined, '', 'not base64!'].forEach((data) => {
        const view = ResourceDlgComponent.createBinaryView({resourceType: 'Binary', contentType: 'image/png', data});
        expect(view).withContext(String(data)).toEqual(jasmine.objectContaining({
          size: '', previewKind: null, previewUrl: null, downloadUrl: null, downloadName: 'binary'
        }));
      });
    });
  });

  describe('message dialogs', () => {
    /**
     * Create a dialog whose message dialogs are recorded instead of opened.
     *
     * @param dirty - Whether the dialog content has a changed field.
     * @returns The dialog and the options of the opened message dialogs.
     */
    function createDialog(dirty: boolean): {dialog: ResourceDlgComponent; opened: MessageDlgOptions[]} {
      const dialog = Object.create(ResourceDlgComponent.prototype) as ResourceDlgComponent;
      const opened: MessageDlgOptions[] = [];
      const modalService = jasmine.createSpyObj<NgbModal>('ngbModalService', ['open']);
      modalService.open.and.callFake(() => {
        const componentInstance: {options?: MessageDlgOptions} = {};
        setTimeout(() => opened.push(componentInstance.options));
        return {componentInstance, closed: new Subject<string>(), dismissed: EMPTY} as unknown as NgbModalRef;
      });
      dialog.ngbModalService = modalService;
      dialog.matDialogRef = jasmine.createSpyObj('matDialogRef', ['close']);
      dialog.dlgContent = {nativeElement: {querySelector: () => dirty ? {} : null}};
      return {dialog, opened};
    }

    it('should confirm discarding changes with a colored header', async () => {
      const {dialog, opened} = createDialog(true);

      dialog.cancel();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened.length).toBe(1);
      expect(opened[0].title).toBe('Confirm');
      expect(opened[0].type).toBe(MessageType.INFO);
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should alert errors with a danger header', async () => {
      const {dialog, opened} = createDialog(false);

      dialog.alertErrors('Bad');
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Fix errors');
      expect(opened[0].type).toBe(MessageType.DANGER);
    });

    it('dismisses the discard confirmation before closing the resource editor on refresh', () => {
      const {dialog} = createDialog(true);
      const confirmation = {componentInstance: {}, closed: new Subject(), dismissed: new Subject(), hidden: new Subject(),
        dismiss: jasmine.createSpy('dismiss')};
      (dialog.ngbModalService.open as jasmine.Spy).and.returnValue(confirmation);

      dialog.cancel();
      dialog.closeForRefresh();

      expect(confirmation.dismiss).toHaveBeenCalledTimes(1);
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
      confirmation.hidden.next(undefined);
      expect(dialog.matDialogRef.close).toHaveBeenCalledTimes(1);
    });
  });

  describe('Binary id editing', () => {
    const XHTML_URL = 'http://hl7.org/fhir/StructureDefinition/rendering-xhtml';

    /**
     * Create a Binary dialog for the first of two contained resources. Message dialogs are
     * recorded and closed with the given result instead of being opened.
     *
     * @param items - Current Questionnaire items.
     * @param messageResult - Value the message dialogs close with.
     * @returns The dialog, the recorded message dialog options, and the edited Binary.
     */
    function createBinaryDialog(items: fhir.QuestionnaireItem[] = [], messageResult = 'edit') {
      const binary = {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQID', __$fhirVersionInfo: {version: 'R5'}};
      const contained = [binary, {resourceType: 'ValueSet', id: 'vs1'}];
      const dialog = Object.create(ResourceDlgComponent.prototype) as ResourceDlgComponent;
      const internals = dialog as unknown as Record<string, unknown>;
      const sharedObjectService = new SharedObjectService();
      sharedObjectService.currentQuestionnaire = {resourceType: 'Questionnaire', status: 'draft', item: items};
      const opened: MessageDlgOptions[] = [];
      const modalService = jasmine.createSpyObj<NgbModal>('ngbModalService', ['open']);
      modalService.open.and.callFake(() => {
        const componentInstance: {options?: MessageDlgOptions} = {};
        const closed = new Subject<string>();
        setTimeout(() => {
          opened.push(componentInstance.options);
          closed.next(messageResult);
        });
        return {componentInstance, closed, dismissed: EMPTY, result: firstValueFrom(closed)} as unknown as NgbModalRef;
      });
      Object.assign(internals, {
        input: binary,
        resourceType: 'Binary',
        binaryView: ResourceDlgComponent.createBinaryView(binary as fhir.Binary),
        binaryIdEditable: false,
        binaryId: '',
        binaryIdError: '',
        originalResourceId: 'logo',
        containedResourceService: new ContainedResourceService(),
        changeDetector: jasmine.createSpyObj('ChangeDetectorRef', ['markForCheck']),
        sharedObjectService,
        ngbModalService: modalService,
        matDialogRef: jasmine.createSpyObj('matDialogRef', ['close']),
        dlgContent: {nativeElement: {querySelector: () => null}},
        data: {
          indexInContained: 0,
          formProperty: {
            parent: {value: contained},
            findRoot: () => ({
              value: {resourceType: 'Questionnaire', status: 'draft', contained},
              getProperty: () => ({value: []})
            })
          }
        }
      });
      return {dialog, opened, binary};
    }

    it('should warn before making the id editable', async () => {
      const {dialog, opened} = createBinaryDialog();

      dialog.editBinaryId();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Edit Id');
      expect(opened[0].type).toBe(MessageType.WARNING);
      expect(opened[0].message).toContain('#logo');
      expect(opened[0].message).toContain('not updated');
      expect(dialog.binaryIdEditable).toBeTrue();
      expect(dialog.binaryId).toBe('logo');
    });

    it('should keep the id read-only when the warning is canceled', async () => {
      const {dialog} = createBinaryDialog([], 'cancel');

      dialog.editBinaryId();
      await new Promise(resolve => setTimeout(resolve));

      expect(dialog.binaryIdEditable).toBeFalse();
    });

    it('should validate the edited id against the other contained resources', () => {
      const {dialog} = createBinaryDialog();
      dialog.binaryIdEditable = true;

      dialog.onBinaryIdInput('vs1');
      expect(dialog.binaryIdError).toBe('Id must be unique.');
      dialog.onBinaryIdInput('new logo');
      expect(dialog.binaryIdError).toContain('Id must be 1 to 64 characters');
      dialog.onBinaryIdInput('logo');
      expect(dialog.binaryIdError).toBe('');
      expect(dialog.isBinaryIdChanged()).toBeFalse();
      dialog.onBinaryIdInput('new-logo');
      expect(dialog.binaryIdError).toBe('');
      expect(dialog.isBinaryIdChanged()).toBeTrue();
      expect(dialog.binaryDownloadName).toBe('new-logo');
      expect(dialog.binaryFileDownloadName).toBe('new-logo.png');
      dialog.onBinaryIdInput('new-logo.PNG');
      expect(dialog.binaryFileDownloadName).toBe('new-logo.PNG');
    });

    it('should save a copy of the Binary with the new id', () => {
      const {dialog, binary} = createBinaryDialog();
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');

      dialog.save();

      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({...binary, id: 'new-logo'});
      expect(binary.id).toBe('logo');
    });

    it('should close without changes when the id was not changed', () => {
      const {dialog} = createBinaryDialog();
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('logo');

      dialog.save();

      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith(false);
    });

    it('should not save an invalid id', async () => {
      const {dialog, opened} = createBinaryDialog();
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('vs1');

      dialog.save();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Fix errors');
      expect(opened[0].message).toBe('Id must be unique.');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should not save a new id while the original id is referenced', async () => {
      const {dialog, opened} = createBinaryDialog([{
        linkId: 'q<1>',
        type: 'display',
        text: 'Logo',
        _text: {extension: [{url: XHTML_URL, valueString: '<img src="#logo"/>'}]}
      } as fhir.QuestionnaireItem]);
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');

      dialog.save();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].message).toBe(
        `Id cannot be changed because #logo is referenced by Questionnaire.item.where(linkId=&#39;q&lt;1&gt;&#39;)` +
        `._text.extension(&#39;${XHTML_URL}&#39;).valueString. Remove the reference first.`
      );
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should not save a new id while the Binary references its original id', async () => {
      const {dialog, opened, binary} = createBinaryDialog();
      Object.assign(binary, {
        _data: {extension: [{url: 'http://example.org/source', valueReference: {reference: '#logo'}}]}
      });
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('renamed');

      dialog.save();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].message).toBe(
        'Id cannot be changed because #logo is referenced by Questionnaire.contained.where(id=&#39;logo&#39;)' +
        '._data.extension(&#39;http://example.org/source&#39;).valueReference.reference. Remove the reference first.'
      );
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should confirm discarding an edited id', async () => {
      const {dialog, opened} = createBinaryDialog([], 'no');
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');

      dialog.cancel();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Confirm');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    /**
     * Turn the dialog into the review of a new Binary, as opened after a file is selected.
     *
     * @param dialog - Dialog created by createBinaryDialog().
     * @param binary - New Binary to review.
     * @returns The dialog.
     */
    function asNewBinaryDialog(dialog: ResourceDlgComponent, binary: fhir.Binary): ResourceDlgComponent {
      Object.assign(dialog as unknown as Record<string, unknown>, {
        input: binary,
        originalResourceId: binary.id,
        binaryIdEditable: true,
        binaryId: binary.id,
        data: {
          newResource: binary,
          getContainedResources: () => [{resourceType: 'ValueSet', id: 'vs1'}],
          indexInContained: -1
        }
      });
      return dialog;
    }

    it('should add a new Binary with its default or edited id', () => {
      const binary = {resourceType: 'Binary', id: 'photo', contentType: 'image/png', data: 'AQID'} as fhir.Binary;
      const dialog = asNewBinaryDialog(createBinaryDialog().dialog, binary);
      expect(dialog.isNewResource).toBeTrue();

      dialog.save();
      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({...binary});

      dialog.onBinaryIdInput('team-photo');
      dialog.save();
      expect(dialog.matDialogRef.close).toHaveBeenCalledWith({...binary, id: 'team-photo'});
      expect(binary.id).toBe('photo');
    });

    it('should not add a new Binary with a duplicate id', async () => {
      const {dialog: created, opened} = createBinaryDialog();
      const dialog = asNewBinaryDialog(created, {resourceType: 'Binary', id: 'photo', data: 'AQID'} as fhir.Binary);

      dialog.onBinaryIdInput('vs1');
      dialog.save();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].message).toBe('Id must be unique.');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('keeps the dialog open when an id is taken after the input was validated', () => {
      const {dialog: created} = createBinaryDialog();
      const dialog = asNewBinaryDialog(created, {resourceType: 'Binary', id: 'photo'} as fhir.Binary);
      let resources: fhir.Resource[] = [];
      dialog.data.getContainedResources = () => resources;
      dialog.onBinaryIdInput('photo');
      expect(dialog.binaryIdError).toBe('');
      resources = [{resourceType: 'Patient', id: 'photo'}];
      dialog.save();
      expect(dialog.binaryIdError).toBe('Id must be unique.');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
      dialog.onBinaryIdInput('photo-2');
      dialog.save();
      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({resourceType: 'Binary', id: 'photo-2'});
    });

    it('should replace the file in place, keeping the id', async () => {
      const {dialog, binary} = createBinaryDialog();
      const input = {
        files: [new File([new Uint8Array([4, 5, 6, 7])], 'other.mp3', {type: 'audio/mpeg'})],
        value: 'other.mp3'
      };

      await dialog.onReplacementFileSelected({target: input} as unknown as Event);

      expect(dialog.binaryReplaced).toBeTrue();
      expect(dialog.binaryView.contentType).toBe('audio/mpeg');
      expect(dialog.binaryView.size).toBe('4 B');
      expect(dialog.binaryView.previewKind).toBe('audio');
      expect(dialog.binaryFileDownloadName).toBe('logo.mp3');
      expect(input.value).toBe('');
      expect(binary.data).toBe('AQID');

      dialog.save();
      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({
        ...binary, id: 'logo', contentType: 'audio/mpeg', data: 'BAUGBw=='
      });
    });

    it('should remove conflicting STU3 content when the file is replaced', async () => {
      const {dialog, binary: original} = createBinaryDialog();
      const binary = Object.assign(original, {content: 'AQIE', _content: {id: 'c'}});
      dialog.binaryConflictWarning = 'conflict';
      const input = {files: [new File([new Uint8Array([4])], 'other.png', {type: 'image/png'})], value: ''};

      await dialog.onReplacementFileSelected({target: input} as unknown as Event);

      expect(dialog.binaryConflictWarning).toBe('');
      expect(binary.content).toBe('AQIE');
      dialog.save();
      const {content: _content, _content: _contentElement, ...expected} = binary;
      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({
        ...expected, id: 'logo', contentType: 'image/png', data: 'BA=='
      });
    });

    it('should wait for a replacement file before saving an edited id', async () => {
      const {dialog, binary} = createBinaryDialog();
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('renamed');
      const file = new File([new Uint8Array([4])], 'new.png', {type: 'image/png'});
      let finish: (buffer: ArrayBuffer) => void;
      spyOn(file, 'arrayBuffer').and.returnValue(new Promise<ArrayBuffer>((resolve) => finish = resolve));
      const pending = dialog.onReplacementFileSelected({target: {files: [file]}} as unknown as Event);

      expect(dialog.binaryReplacementPending).toBeTrue();
      dialog.save();
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();

      finish(new Uint8Array([4]).buffer);
      await pending;
      expect(dialog.binaryReplacementPending).toBeFalse();
      dialog.save();
      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({...binary, id: 'renamed', data: 'BA=='});
    });

    it('should block an R5 download and its compatibility warning until the replacement is ready', async () => {
      const {dialog, binary} = createBinaryDialog();
      Object.assign(binary, {content: 'BAUG'});
      const createUrl = spyOn(URL, 'createObjectURL').and.returnValue('blob:binary');
      const dispatch = spyOn(HTMLAnchorElement.prototype, 'dispatchEvent').and.returnValue(true);
      const file = new File(['new'], 'new.txt', {type: 'text/plain'});
      let finish: (buffer: ArrayBuffer) => void;
      spyOn(file, 'arrayBuffer').and.returnValue(new Promise<ArrayBuffer>(resolve => finish = resolve));
      const pending = dialog.onReplacementFileSelected({target: {files: [file]}} as unknown as Event);

      await dialog.downloadBinaryResource();
      expect(dialog.ngbModalService.open).not.toHaveBeenCalled();
      expect(createUrl).not.toHaveBeenCalled();
      expect(dispatch).not.toHaveBeenCalled();

      finish(new TextEncoder().encode('new').buffer);
      await pending;
      await dialog.downloadBinaryResource();
      expect(dialog.ngbModalService.open).not.toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledTimes(1);
      const blob = createUrl.calls.mostRecent().args[0] as Blob;
      expect(JSON.parse(await blob.text())).toEqual({
        resourceType: 'Binary', id: 'logo', contentType: 'text/plain', data: btoa('new')
      });
    });

    it('should remove absence markers for replaced primitives without mutating other metadata', async () => {
      const {dialog, binary} = createBinaryDialog();
      const absence = {url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'masked'};
      const note = {url: 'urn:example:note', valueString: 'Retained'};
      const original = Object.assign(binary, {
        data: undefined,
        _data: {id: 'payload', extension: [absence, note]},
        contentType: undefined,
        _contentType: {extension: [absence]},
        securityContext: {reference: '#document'}
      });
      const input = {files: [new File(['present'], 'document.txt', {type: 'text/plain'})]};

      await dialog.onReplacementFileSelected({target: input} as unknown as Event);
      dialog.save();

      expect(dialog.matDialogRef.close).toHaveBeenCalledOnceWith({
        resourceType: 'Binary', id: 'logo', contentType: 'text/plain', data: 'cHJlc2VudA==',
        _data: {id: 'payload', extension: [note]},
        securityContext: {reference: '#document'},
        __$fhirVersionInfo: {version: 'R5'}
      });
      expect(original._data.extension).toEqual([absence, note]);
      expect(original._contentType.extension).toEqual([absence]);
    });

    it('should report a rejected replacement file and keep the Binary', async () => {
      const {dialog, opened, binary} = createBinaryDialog();
      const input = {files: [new File([], '<b>empty.png', {type: 'image/png'})], value: '<b>empty.png'};

      await dialog.onReplacementFileSelected({target: input} as unknown as Event);
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Unable to replace file');
      expect(opened[0].message).toBe('The file &quot;&lt;b&gt;empty.png&quot; is empty.');
      expect(dialog.binaryReplaced).toBeFalsy();
      expect(dialog.input).toBe(binary);
      expect(input.value).toBe('');
    });

    it('should confirm discarding a replaced file', async () => {
      const {dialog, opened} = createBinaryDialog([], 'no');
      dialog.binaryReplaced = true;

      dialog.cancel();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Confirm');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should download a compatible R5 Binary without a warning or internal fields', async () => {
      const {dialog, binary} = createBinaryDialog();
      const metadata = {extension: [{url: 'urn:example:attachment', valueAttachment: {size: '3'}}]};
      Object.assign(binary, {_data: metadata});
      const createUrl = spyOn(URL, 'createObjectURL').and.returnValue('blob:binary');
      const revokeUrl = spyOn(URL, 'revokeObjectURL');
      const dispatch = spyOn(HTMLAnchorElement.prototype, 'dispatchEvent').and.returnValue(true);
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');

      await dialog.downloadBinaryResource();

      expect(dialog.ngbModalService.open).not.toHaveBeenCalled();
      const blob = createUrl.calls.mostRecent().args[0] as Blob;
      expect(JSON.parse(await blob.text())).toEqual({
        resourceType: 'Binary', id: 'new-logo', contentType: 'image/png', data: 'AQID', _data: metadata
      });
      const anchor = dispatch.calls.mostRecent().object as HTMLAnchorElement;
      expect(anchor.download).toBe('new-logo.json');
      expect(anchor.href).toBe('blob:binary');
      await dialog.downloadBinaryResource();
      expect(revokeUrl).toHaveBeenCalledOnceWith('blob:binary');
      dialog.ngOnDestroy();
      expect(revokeUrl).toHaveBeenCalledTimes(2);
    });

    it('should cancel an R5 download after identifying STU3 signature metadata on the edited Binary', async () => {
      const {dialog, binary, opened} = createBinaryDialog([], 'cancel');
      Object.assign(binary, {_data: {extension: [
        {url: 'urn:example:signature', valueSignature: {whoUri: 'urn:example:signer'}}
      ]}});
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');
      const createUrl = spyOn(URL, 'createObjectURL');

      await dialog.downloadBinaryResource();

      expect(opened[0].type).toBe(MessageType.WARNING);
      expect(opened[0].message).toContain('incompatible with FHIR R5');
      expect(opened[0].message).toContain('Binary #new-logo');
      expect(opened[0].message).toContain('_data.extension.valueSignature.whoUri');
      expect(createUrl).not.toHaveBeenCalled();
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });

    it('should preserve conflicting Binary fields only after confirming the R5 download', async () => {
      const {dialog, binary, opened} = createBinaryDialog([], 'download');
      Object.assign(binary, {content: 'BAUG'});
      const createUrl = spyOn(URL, 'createObjectURL').and.returnValue('blob:binary');
      const dispatch = spyOn(HTMLAnchorElement.prototype, 'dispatchEvent').and.returnValue(true);

      const download = dialog.downloadBinaryResource();
      expect(createUrl).not.toHaveBeenCalled();
      await download;

      expect(opened[0].message).toContain('different values');
      expect(dispatch).toHaveBeenCalledTimes(1);
      const blob = createUrl.calls.mostRecent().args[0] as Blob;
      expect(JSON.parse(await blob.text())).toEqual({
        resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: 'AQID', content: 'BAUG'
      });
    });
  });
});
