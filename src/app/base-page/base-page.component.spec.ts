import {ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick} from '@angular/core/testing';

import { BasePageComponent } from './base-page.component';
import {CommonTestingModule} from '../testing/common-testing.module';
import {FormService} from '../services/form.service';
import {ExtensionCardinalityService} from '../services/extension-cardinality.service';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {ContainedResourceService} from '../services/contained-resource.service';
import {Util} from '../lib/util';

describe('BasePageComponent', () => {
  let component: BasePageComponent;
  let fixture: ComponentFixture<BasePageComponent>;

  CommonTestingModule.setUpTestBed(BasePageComponent);
  beforeEach(() => {
    fixture = TestBed.createComponent(BasePageComponent);
    component = fixture.componentInstance;
    component.acceptedTermsOfUse = true;
    fixture.detectChanges();
  });

  it('should create', () => {
    // @ts-ignore
    expect(component).toBeTruthy();
  });

  it('should render title', (done) => {
    fixture.detectChanges();
    fixture.whenStable().then(() => {
      const compiled = fixture.debugElement.nativeElement;
      const titleEl = compiled.querySelector('#resizableMiddle .container.card .card-body p');
      expect(titleEl.textContent)
        .toContain('How do you want to create your form?');
      done();
    });
  });

  describe('Continue on the home page', () => {
    let formService: FormService;

    /**
     * Get the Continue button of the home page.
     *
     * @returns The button element.
     */
    function continueButton(): HTMLButtonElement {
      const buttons: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('button'));
      return buttons.find((button) => button.textContent.trim() === 'Continue');
    }

    beforeEach(() => {
      formService = TestBed.inject(FormService);
    });

    it('should be disabled, with a loading status, until LForms is loaded', () => {
      const lformsVersion = formService.lformsVersion;
      formService['_lformsVersion'] = '';
      fixture.detectChanges();

      expect(continueButton().disabled).toBeTrue();
      expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Loading');

      formService['_lformsVersion'] = lformsVersion;
      fixture.detectChanges();

      expect(continueButton().disabled).toBeFalse();
      expect(fixture.nativeElement.querySelector('[role="status"]')).toBeNull();
    });

    it('should not load a questionnaire before LForms is loaded', async () => {
      formService['_lformsVersion'] = '';
      component.startOption = 'from_autosave';
      const setQuestionnaire = spyOn(component, 'setQuestionnaire');

      await component.onContinue();

      expect(setQuestionnaire).not.toHaveBeenCalled();
    });

    it('should restore the autosaved form, then show the autosaved step', async () => {
      component.startOption = 'from_autosave';
      const savedForm = {resourceType: 'Questionnaire', status: 'draft', title: 'Saved'} as any;
      const reloadAutoSaved = spyOn(formService, 'reloadAutoSaved').and.resolveTo();
      const autoLoad = spyOn(formService, 'autoLoad').and.returnValue('item-editor');
      spyOn(formService, 'autoLoadForm').and.returnValue(savedForm);
      const setQuestionnaire = spyOn(component, 'setQuestionnaire').and.resolveTo(true);
      const setGuidingStep = spyOn(formService, 'setGuidingStep');

      await component.onContinue();

      // The form autosaved by another tab is reloaded before it is restored.
      expect(reloadAutoSaved).toHaveBeenCalledBefore(autoLoad);
      expect(setQuestionnaire).toHaveBeenCalledOnceWith(savedForm);
      expect(setGuidingStep).toHaveBeenCalledOnceWith('item-editor');
    });

    it('should check for a restorable form again only when the autosaved items change', () => {
      const isDefaultForm = spyOn(component, 'isDefaultForm').and.callThrough();
      formService.autoSave('fhirQuestionnaire', {resourceType: 'Questionnaire', status: 'draft', title: 'Saved'});

      expect(component.hasRestorableForm()).toBeTrue();
      expect(component.hasRestorableForm()).toBeTrue();
      expect(isDefaultForm).toHaveBeenCalledTimes(1);

      formService.autoSave('fhirQuestionnaire', null);

      expect(component.hasRestorableForm()).toBeFalse();
      expect(component.hasRestorableForm()).toBeFalse();
      expect(isDefaultForm).toHaveBeenCalledTimes(1);

      formService.autoSave('fhirQuestionnaire', Util.createDefaultForm());

      expect(component.hasRestorableForm()).toBeFalse();
      expect(isDefaultForm).toHaveBeenCalledTimes(2);
    });

    it('should show an error and stay on the home page if the autosaved form cannot be restored', async () => {
      component.startOption = 'from_autosave';
      spyOn(formService, 'autoLoadForm').and.returnValue({resourceType: 'Questionnaire', status: 'draft'} as any);
      spyOn(component, 'setQuestionnaire').and.rejectWith(new Error('LForms is not defined'));
      const setGuidingStep = spyOn(formService, 'setGuidingStep');
      const showError = spyOn(component, 'showError');
      spyOn(console, 'error');

      await component.onContinue();

      expect(showError).toHaveBeenCalledOnceWith('The saved form could not be restored: LForms is not defined');
      expect(setGuidingStep).not.toHaveBeenCalled();
    });
  });

  it('should show a compatibility error instead of starting an invalid file export', async () => {
    const formService = TestBed.inject(FormService);
    const compatibilityError = new Error(FormService.R5_QUANTITY_COMPARATOR_ERROR);
    component.formValue = {
      resourceType: 'Questionnaire',
      status: 'draft'
    };
    spyOn(component, 'resolveSubjectTypeExportQuestionnaire')
      .and.resolveTo(component.formValue);
    spyOn(formService, 'convertFromR5').and.throwError(compatibilityError);
    spyOn(component, 'showError');

    await component.saveToFile('R4');

    expect(component.showError).toHaveBeenCalledOnceWith(compatibilityError);
  });

  it('should stop a file export when contained-resource compatibility is declined', async () => {
    const formService = TestBed.inject(FormService);
    component.formValue = {resourceType: 'Questionnaire', status: 'draft'};
    spyOn(component, 'confirmContainedResourceExport').and.resolveTo(false);
    const convertSpy = spyOn(formService, 'convertFromR5');

    await component.saveToFile('R4');

    expect(convertSpy).not.toHaveBeenCalled();
  });

  it('should describe contained-resource mismatches in the export confirmation', async () => {
    const containedResourceService = TestBed.inject(ContainedResourceService);
    const patient = {resourceType: 'Patient', id: 'patient-1'} as any;
    containedResourceService.annotateContainedResources({
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [patient]
    }, 'R4');
    component.formValue = {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [patient]
    };
    const modalRef = {componentInstance: {}, result: Promise.resolve('cancel')};
    spyOn(component['modalService'], 'open').and.returnValue(modalRef as any);

    expect(await component.confirmContainedResourceExport('R5')).toBeFalse();
    expect(modalRef.componentInstance['options'].message)
      .toContain('Patient #patient-1 was imported as FHIR R4');
  });

  it('should clear extension cardinality selections when loading a Questionnaire', async () => {
    const cardinalityService = TestBed.inject(ExtensionCardinalityService);
    const clearSelectionsSpy = spyOn(cardinalityService, 'clearSelections');

    await component.setQuestionnaire({resourceType: 'Questionnaire', status: 'draft'});

    expect(clearSelectionsSpy).toHaveBeenCalledOnceWith();
  });

  it('should preserve extension cardinality selections when applying server-assigned fields', () => {
    const cardinalityService = TestBed.inject(ExtensionCardinalityService);
    const clearSelectionsSpy = spyOn(cardinalityService, 'clearSelections');
    component.questionnaire = {resourceType: 'Questionnaire', status: 'draft'};

    component.setFieldsAndInvokeChangeDetection({id: 'server-assigned-id'});

    expect(clearSelectionsSpy).not.toHaveBeenCalled();
    expect(component.questionnaire.id).toBe('server-assigned-id');
  });

  describe('parseOpenerUrl()', () => {
    let formService: FormService;

    // Invoke the private parseOpenerUrl() with a partial window.location mock.
    const parseOpenerUrl = (pathname: string, search = ''): string =>
      component['parseOpenerUrl']({pathname, search} as Location);

    beforeEach(() => {
      // Same singleton the component resolves through inject(FormService).
      formService = TestBed.inject(FormService);
    });

    afterEach(() => {
      // parseOpenerUrl() stores opener state on the shared FormService singleton.
      // The component's constructor keeps a (never-unsubscribed) FormService.lformsLoaded$
      // subscription, so clear the url to stop a later emission from calling
      // window.opener.postMessage() (window.opener is null under Karma).
      formService.windowOpenerUrl = null;
    });

    it('should read referrer and fhirVersion from the root "window-open" path', () => {
      const ret = parseOpenerUrl('/window-open', '?fhirVersion=R4&referrer=https://parent.example.com/fhir');
      expect(formService.windowOpenerUrl).toBe('https://parent.example.com/fhir');
      expect(formService['_windowOpenerFhirVersion']).toBe('R4');
      // parseOpenerUrl() communicates through FormService and returns nothing.
      expect(ret).toBeNull();
    });

    it('should read the params when the app is served from a sub-path', () => {
      // MR !169: strip everything up to the last slash so the "window-open" route is
      // recognized even when the app is hosted under a base href.
      parseOpenerUrl('/lhc-forms-builder/window-open', '?fhirVersion=STU3&referrer=https://parent.example.com/fhir');
      expect(formService.windowOpenerUrl).toBe('https://parent.example.com/fhir');
      expect(formService['_windowOpenerFhirVersion']).toBe('STU3');
    });

    it('should match the "window-open" path case-insensitively', () => {
      parseOpenerUrl('/WINDOW-OPEN', '?fhirVersion=R4&referrer=https://parent.example.com');
      expect(formService.windowOpenerUrl).toBe('https://parent.example.com');
    });

    it('should leave opener details untouched for a non "window-open" path', () => {
      formService.windowOpenerUrl = 'https://unchanged.example.com';
      parseOpenerUrl('/home', '?fhirVersion=STU3&referrer=https://parent.example.com');
      expect(formService.windowOpenerUrl).toBe('https://unchanged.example.com');
      expect(formService['_windowOpenerFhirVersion']).toBe('R4'); // default retained
    });

    it('should ignore an invalid fhirVersion and keep the default', () => {
      parseOpenerUrl('/window-open', '?fhirVersion=NOT_A_VERSION&referrer=https://parent.example.com');
      expect(formService['_windowOpenerFhirVersion']).toBe('R4');
      expect(formService.windowOpenerUrl).toBe('https://parent.example.com');
    });

    it('should set a null opener url when the referrer param is missing', () => {
      parseOpenerUrl('/window-open', '?fhirVersion=R4');
      expect(formService.windowOpenerUrl).toBeNull();
    });

    ['not-a-url', '/relative/path', '*', 'javascript:alert(1)', 'ftp://parent.example.com/']
      .forEach((referrer) => {
        it(`should ignore the referrer "${referrer}", which is not an absolute http or https URL`, () => {
          spyOn(console, 'error');
          parseOpenerUrl('/window-open', '?fhirVersion=R4&referrer=' + encodeURIComponent(referrer));
          expect(formService.windowOpenerUrl).toBeNull();
          expect(formService.windowOpenerOrigin).toBeNull();
          expect(component.openerUrl).toBeNull();
          expect(console.error).toHaveBeenCalledOnceWith(jasmine.stringContaining(`"${referrer}"`));
        });
      });
  });

  describe('when the browser storage is not accessible', () => {
    it('should start without remembering the accepted terms', async () => {
      spyOnProperty(window, 'localStorage', 'get').and.throwError(new DOMException('Access is denied', 'SecurityError'));
      spyOnProperty(window, 'sessionStorage', 'get').and.throwError(new DOMException('Access is denied', 'SecurityError'));
      const formService = TestBed.inject(FormService);
      const setStorageItemSpy = spyOn(formService, 'setStorageItem').and.callThrough();
      spyOn(TestBed.inject(NgbModal), 'open').and.returnValue(
        {result: Promise.resolve({acceptedLoinc: true, acceptedSnomed: true})} as any);
      spyOn(console, 'error');

      const blockedFixture = TestBed.createComponent(BasePageComponent);
      expect(blockedFixture.componentInstance.acceptedTermsOfUse).toBeFalse();
      blockedFixture.detectChanges();
      await blockedFixture.whenStable();

      // The terms were accepted in the dialog, but could not be stored.
      expect(blockedFixture.componentInstance.acceptedTermsOfUse).toBeTrue();
      expect(setStorageItemSpy).toHaveBeenCalledWith('localStorage', 'acceptedTermsOfUse', jasmine.any(String));
      expect(console.error).toHaveBeenCalledWith('Unable to store "acceptedTermsOfUse" in localStorage.',
        jasmine.any(DOMException));
    });
  });

  describe('notice about sending changes to the opener', () => {
    let formService: FormService;
    /**
     * Get the text of the component, to check whether the notice is shown.
     *
     * @returns Text content of the component.
     */
    const noticeText = () => fixture.nativeElement.textContent as string;

    beforeEach(() => {
      formService = TestBed.inject(FormService);
      formService.windowOpenerUrl = 'https://parent.example.com/app';
    });

    afterEach(() => {
      formService.windowOpenerUrl = null;
    });

    it('should be shown when opened with window.open()', () => {
      spyOn(formService, 'isEmbedded').and.returnValue(false);
      fixture.detectChanges();
      expect(noticeText()).toContain('This page is sending changes back to the page that opened it');
    });

    it('should not be shown when embedded in an iframe', () => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      fixture.detectChanges();
      expect(noticeText()).not.toContain('This page is sending changes back to the page that opened it');
    });
  });

  describe('Save & Close and Cancel of the window-open API', () => {
    let formService: FormService;
    let notifySpy: jasmine.Spy;
    let closeSpy: jasmine.Spy;

    beforeEach(() => {
      formService = TestBed.inject(FormService);
      formService.windowOpenerUrl = 'https://parent.example.com/app';
      component.formValue = {resourceType: 'Questionnaire', status: 'draft', title: 'Edited'};
      notifySpy = spyOn(formService, 'notifyWindowOpener').and.returnValue(true);
      closeSpy = spyOn(window, 'close');
    });

    afterEach(() => {
      formService.windowOpenerUrl = null;
    });

    /**
     * Make the Cancel confirmation dialog return "Yes" without opening it.
     *
     * @returns Spy on the open() method of the modal service.
     */
    const confirmCancelDialog = () =>
      spyOn(component['modalService'], 'open').and.returnValue({result: Promise.resolve(true)} as any);

    it('should notify the embedding page directly when embedded in an iframe', () => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);

      component.close();

      expect(notifySpy).toHaveBeenCalledOnceWith({
        type: 'closed',
        questionnaire: jasmine.objectContaining({resourceType: 'Questionnaire', title: 'Edited'})
      }, true);
      expect(closeSpy).not.toHaveBeenCalled();
      expect(formService.isWindowOpenerSessionEnded()).toBeTrue();
    });

    it('should send canceled to the embedding page when embedded in an iframe', async () => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      confirmCancelDialog();

      component.cancel();
      await new Promise((resolve) => setTimeout(resolve));

      expect(notifySpy).toHaveBeenCalledOnceWith({type: 'canceled'}, true);
      expect(closeSpy).not.toHaveBeenCalled();
    });

    it('should notify the opener and then close the window when opened with window.open()', async () => {
      spyOn(formService, 'isEmbedded').and.returnValue(false);
      confirmCancelDialog();

      component.close();
      expect(notifySpy).toHaveBeenCalledOnceWith({
        type: 'closed',
        questionnaire: jasmine.objectContaining({resourceType: 'Questionnaire', title: 'Edited'})
      }, true);
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(notifySpy).toHaveBeenCalledBefore(closeSpy);
      expect(formService.isWindowOpenerSessionEnded()).toBeTrue();

      component.cancel();
      await new Promise((resolve) => setTimeout(resolve));

      expect(notifySpy).toHaveBeenCalledWith({type: 'canceled'}, true);
      expect(closeSpy).toHaveBeenCalledTimes(2);
    });

    [true, false].forEach((embedded) => {
      it(`should stay open if the questionnaire cannot be sent (${embedded ? 'iframe' : 'window.open()'})`, () => {
        spyOn(formService, 'isEmbedded').and.returnValue(embedded);
        notifySpy.and.returnValue(false);

        component.close();

        expect(notifySpy).toHaveBeenCalledOnceWith(jasmine.objectContaining({type: 'closed'}), true);
        expect(closeSpy).not.toHaveBeenCalled();
        expect(formService.isWindowOpenerSessionEnded()).toBeFalse();
      });
    });
  });

  describe('messages from the host window of the window-open API', () => {
    let formService: FormService;
    let msgListener: (event: Partial<MessageEvent>) => void;
    let setQuestionnaireSpy: jasmine.Spy;
    const hostWindow = {postMessage: () => {}} as unknown as Window;
    const message = {type: 'initialQuestionnaire', questionnaire: {resourceType: 'Questionnaire', status: 'draft'}};

    beforeEach(() => {
      formService = TestBed.inject(FormService);
      formService.windowOpenerUrl = 'https://parent.example.com/app';
      spyOn(formService, 'getHostWindow').and.returnValue(hostWindow);
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      setQuestionnaireSpy = spyOn(component, 'setQuestionnaire').and.resolveTo(false);
      // Capture the listener instead of registering it on the shared Karma window.
      spyOn(window, 'addEventListener').and.callFake((type: string, listener: any) => {
        if(type === 'message') {
          msgListener = listener;
        }
      });
      component.addWindowListeners();
    });

    afterEach(() => {
      formService.windowOpenerUrl = null;
    });

    it('should accept a message from the host window and the referrer origin', () => {
      msgListener({data: message, origin: 'https://parent.example.com', source: hostWindow});
      expect(setQuestionnaireSpy).toHaveBeenCalledOnceWith(message.questionnaire, true);
    });

    it('should ignore a message from another window with the referrer origin', () => {
      msgListener({data: message, origin: 'https://parent.example.com', source: window});
      expect(setQuestionnaireSpy).not.toHaveBeenCalled();
    });

    ['https://parent.example', 'https://parent.example.com.evil.example', 'http://parent.example.com']
      .forEach((origin) => {
        it(`should ignore a message from the host window with origin ${origin}`, () => {
          msgListener({data: message, origin, source: hostWindow});
          expect(setQuestionnaireSpy).not.toHaveBeenCalled();
        });
      });

    it('should ignore a message from the host window after the session ended', () => {
      formService.endWindowOpenerSession();
      msgListener({data: message, origin: 'https://parent.example.com', source: hostWindow});
      expect(setQuestionnaireSpy).not.toHaveBeenCalled();
    });
  });

  describe('end of the window-open API session', () => {
    let formService: FormService;
    let hostWindow: {postMessage: jasmine.Spy};
    let autoSaveSpy: jasmine.Spy;
    let closeSpy: jasmine.Spy;

    /**
     * Get the types of the messages posted to the host window, in order.
     *
     * @returns Message types.
     */
    const postedTypes = (): string[] => hostWindow.postMessage.calls.allArgs().map((args) => args[0].type);

    beforeEach(() => {
      formService = TestBed.inject(FormService);
      formService.windowOpenerUrl = 'https://parent.example.com/app';
      hostWindow = {postMessage: jasmine.createSpy('postMessage')};
      spyOn(formService, 'getHostWindow').and.returnValue(hostWindow as any);
      // Keep the edits of these specs out of the autosave storage.
      autoSaveSpy = spyOn(formService, 'autoSaveItems');
      closeSpy = spyOn(window, 'close');
      component.formValue = {resourceType: 'Questionnaire', status: 'draft', title: 'Edited'};
    });

    afterEach(() => {
      formService.windowOpenerUrl = null;
    });

    it('should not send the pending update of the last edit after Cancel', fakeAsync(() => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      spyOn(component['modalService'], 'open').and.returnValue({result: Promise.resolve(true)} as any);

      component.notifyChange(component.formValue);
      component.cancel();
      flushMicrotasks();
      tick(500);

      // The debounced autosave ran, but its update was not sent after 'canceled'.
      expect(autoSaveSpy).toHaveBeenCalled();
      expect(postedTypes()).toEqual(['canceled']);
      expect(formService.isWindowOpenerSessionEnded()).toBeTrue();
    }));

    it('should not send the pending update of the last edit after Save & Close', fakeAsync(() => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);

      component.notifyChange(component.formValue);
      component.close();
      tick(500);

      expect(autoSaveSpy).toHaveBeenCalled();
      expect(postedTypes()).toEqual(['closed']);
    }));

    it('should keep sending updates if Save & Close could not send the questionnaire', fakeAsync(() => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      const notify = formService.notifyWindowOpener.bind(formService);
      spyOn(formService, 'notifyWindowOpener').and.callFake((data: any, alwaysReportError?: boolean) =>
        data.type === 'closed' ? false : notify(data, alwaysReportError));

      component.close();
      component.notifyChange(component.formValue);
      tick(500);

      expect(formService.isWindowOpenerSessionEnded()).toBeFalse();
      expect(postedTypes()).toEqual(['updateQuestionnaire']);
    }));

    describe('when the window is closed (window.open())', () => {
      let beforeUnloadListener: () => void;

      beforeEach(() => {
        spyOn(formService, 'isEmbedded').and.returnValue(false);
        // Capture the listener instead of registering it on the shared Karma window.
        spyOn(window, 'addEventListener').and.callFake((type: string, listener: any) => {
          if(type === 'beforeunload') {
            beforeUnloadListener = listener;
          }
        });
        component.addWindowListeners();
      });

      it('should send closed if the user closes the window directly', () => {
        beforeUnloadListener();
        expect(postedTypes()).toEqual(['closed']);
      });

      it('should not send closed again after Save & Close', () => {
        component.close();
        beforeUnloadListener();
        expect(postedTypes()).toEqual(['closed']);
        expect(closeSpy).toHaveBeenCalledTimes(1);
      });

      it('should send aborted with the error if the questionnaire cannot be converted', () => {
        spyOn(formService, 'convertFromR5').and.throwError(new Error('Not convertible'));
        spyOn(formService, 'showMessage');
        spyOn(console, 'error');

        // Save & Close fails and keeps the window open, then the user closes the window.
        component.close();
        expect(closeSpy).not.toHaveBeenCalled();
        beforeUnloadListener();

        expect(postedTypes()).toEqual(['aborted']);
        expect(hostWindow.postMessage).toHaveBeenCalledOnceWith(
          {type: 'aborted', error: 'Not convertible'}, 'https://parent.example.com');
      });

      it('should not send aborted after Cancel', async () => {
        spyOn(formService, 'convertFromR5').and.throwError(new Error('Not convertible'));
        spyOn(formService, 'showMessage');
        spyOn(console, 'error');
        spyOn(component['modalService'], 'open').and.returnValue({result: Promise.resolve(true)} as any);

        component.cancel();
        await new Promise((resolve) => setTimeout(resolve));
        beforeUnloadListener();

        expect(postedTypes()).toEqual(['canceled']);
      });
    });
  });
});
