import { ResourceDlgComponent } from './resource-dlg.component';
import { SharedObjectService } from '../../../services/shared-object.service';
import { ContainedResourceService } from '../../../services/contained-resource.service';
import { MessageDlgOptions, MessageType } from '../message-dlg/message-dlg.component';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject } from 'rxjs';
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

    it('should only offer a download for other or unsafe content types', () => {
      ['application/pdf', 'text/html', 'image/png;x=">', 'image/', ''].forEach((contentType) => {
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
        return {componentInstance, closed: new Subject<string>()} as unknown as NgbModalRef;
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
        return {componentInstance, closed} as unknown as NgbModalRef;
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

    it('should confirm discarding an edited id', async () => {
      const {dialog, opened} = createBinaryDialog([], 'no');
      dialog.binaryIdEditable = true;
      dialog.onBinaryIdInput('new-logo');

      dialog.cancel();
      await new Promise(resolve => setTimeout(resolve));

      expect(opened[0].title).toBe('Confirm');
      expect(dialog.matDialogRef.close).not.toHaveBeenCalled();
    });
  });
});
