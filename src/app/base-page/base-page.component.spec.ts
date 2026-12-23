import {ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick} from '@angular/core/testing';

import { BasePageComponent } from './base-page.component';
import {CommonTestingModule} from '../testing/common-testing.module';
import {FormService} from '../services/form.service';
import {ExtensionCardinalityService} from '../services/extension-cardinality.service';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {RestrictionImportService} from '../services/restriction-import.service';
import {of} from 'rxjs';
import {PreviewDlgComponent} from '../lib/widgets/preview-dlg/preview-dlg.component';
import {ContainedResourceService} from '../services/contained-resource.service';
import {RestrictionConflictDlgComponent} from '../lib/widgets/restriction-conflicts/restriction-conflicts.component';
import {Util} from '../lib/util';
import {MessageType} from '../lib/widgets/message-dlg/message-dlg.component';
import {AUTOSAVE_DB_NAME} from '../services/autosave-storage.service';

/**
 * Wait until a condition is met.
 *
 * @param condition - Condition to check.
 * @returns Promise resolved when the condition is met, or rejected after 3 seconds.
 */
async function waitForCondition(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000;
  while(!condition()) {
    if(Date.now() > deadline) {
      throw new Error('Timed out waiting for the condition.');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('BasePageComponent', () => {
  let component: BasePageComponent;
  let fixture: ComponentFixture<BasePageComponent>;

  CommonTestingModule.setUpTestBed(BasePageComponent, true);

  /** Render the starting page with the service state configured for this browser session. */
  function renderPage(): void {
    fixture = TestBed.createComponent(BasePageComponent);
    component = fixture.componentInstance;
    component.acceptedTermsOfUse = true;
    fixture.detectChanges();
  }

  beforeEach(renderPage);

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

  it('should warn on the home page while another session is open in the browser', async () => {
    await component.sessionLock.start();
    const warning = () => fixture.nativeElement.querySelector('.other-session-warning');
    expect(warning()).toBeNull();

    // Another session holds its lock and announces itself.
    const prefix = `${TestBed.inject(AUTOSAVE_DB_NAME)}-session-`;
    let release: () => void;
    await new Promise<void>((held) => navigator.locks.request(`${prefix}other`, () => {
      held();
      return new Promise<void>((resolve) => release = resolve);
    }));
    const channel = new BroadcastChannel(prefix);
    channel.postMessage({type: 'hello', from: 'other'});
    channel.close();
    await waitForCondition(() => component.sessionLock.otherSessionCount() === 1);
    fixture.detectChanges();
    expect(warning().getAttribute('role')).toBe('status');
    expect(warning().textContent).toContain('One or more other NLM Form Builder sessions are open in this browser.');
    // The warning is informational; Continue depends on LForms only.
    const continueButton = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === 'Continue');
    expect(continueButton.disabled).toBe(!component.lformsReady);

    release();
    await waitForCondition(() => component.sessionLock.otherSessionCount() === 0);
    fixture.detectChanges();
    expect(warning()).toBeNull();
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
      fixture.destroy();
      const lformsVersion = formService.lformsVersion;
      formService['_lformsVersion'] = '';
      renderPage();

      expect(continueButton().disabled).toBeTrue();
      expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Loading');

      formService['_lformsVersion'] = lformsVersion;
      FormService._lformsLoaded$.next(lformsVersion);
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
      expect(setQuestionnaire).toHaveBeenCalledOnceWith(savedForm, false, true, 'restore');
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
      const showMessage = spyOn(formService, 'showMessage');

      await component.onContinue();

      expect(showMessage).toHaveBeenCalledOnceWith('Unable to restore saved form',
        jasmine.stringMatching('The saved copy has not been changed'), jasmine.anything());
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

  it('should warn about Binaries with conflicting content and data on export', async () => {
    component.formValue = {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'b1', data: 'AQID', content: 'AQIE'} as any]
    };
    const modalRef = {componentInstance: {}, result: Promise.resolve('export')};
    spyOn(component['modalService'], 'open').and.returnValue(modalRef as any);

    expect(await component.confirmContainedResourceExport('STU3')).toBeTrue();
    expect(modalRef.componentInstance['options'].message).toContain('<li>Binary #b1</li>');
    expect(modalRef.componentInstance['options'].message).toContain('Do you want to export anyway?');
  });

  it('should warn before exporting a Binary missing required content to STU3', async () => {
    component.formValue = {
      resourceType: 'Questionnaire', status: 'draft',
      contained: [{resourceType: 'Binary', id: 'empty', contentType: 'text/plain'}]
    };
    const modalRef = {componentInstance: {}, result: Promise.resolve('cancel')};
    const open = spyOn(component['modalService'], 'open').and.returnValue(modalRef as any);

    expect(await component.confirmContainedResourceExport('R4')).toBeTrue();
    expect(open).not.toHaveBeenCalled();
    expect(await component.confirmContainedResourceExport('STU3')).toBeFalse();
    expect(modalRef.componentInstance['options'].message).toContain('<li>Binary #empty</li>');
  });

  it('should warn about Binaries with conflicting content and data after an import only', async () => {
    const showMessage = spyOn(TestBed.inject(FormService), 'showMessage').and.callThrough();
    spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.callFake(async (q) => q);
    const questionnaire = {
      resourceType: 'Questionnaire', status: 'draft',
      contained: [{resourceType: 'Binary', id: 'b1', data: 'AQID', content: 'AQIE'}]
    } as any;

    await component.setQuestionnaire(structuredClone(questionnaire), false, true, 'restore');
    expect(showMessage).not.toHaveBeenCalled();

    await component.setQuestionnaire(structuredClone(questionnaire));
    expect(showMessage).toHaveBeenCalledOnceWith(
      'Conflicting Binary content', jasmine.stringContaining('<li>Binary #b1</li>'), MessageType.WARNING
    );
  });

  it('keeps the Binary import warning on canceled refresh and dismisses it on successful refresh', async () => {
    const show = spyOn(TestBed.inject(FormService), 'showMessage').and.callThrough();
    const review = spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.callFake(async q => q);
    await component.setQuestionnaire({
      resourceType: 'Questionnaire', status: 'draft',
      contained: [{resourceType: 'Binary', id: 'asset', content: 'QQ==', data: 'Qg=='} as any]
    });
    const modal = show.calls.mostRecent().returnValue;
    const dismiss = spyOn(modal, 'dismiss').and.callThrough();
    const corrected = {resourceType: 'Questionnaire', status: 'draft', title: 'Corrected'} as const;

    review.and.resolveTo(null);
    expect(await component.setQuestionnaire(corrected)).toBeFalse();
    expect(dismiss).not.toHaveBeenCalled();

    review.and.callFake(async q => q);
    expect(await component.setQuestionnaire(corrected)).toBeTrue();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledTimes(1);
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
    const review = spyOn(TestBed.inject(RestrictionImportService), 'resolve');
    component.questionnaire = {resourceType: 'Questionnaire', status: 'draft'};

    component.setFieldsAndInvokeChangeDetection({id: 'server-assigned-id'});

    expect(clearSelectionsSpy).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
    expect(component.questionnaire.id).toBe('server-assigned-id');
  });

  describe('resuming autosaved work', () => {
    const saved: any = {resourceType: 'Questionnaire', status: 'draft', title: 'My saved form', item: [
      {linkId: 'score', text: 'My work', type: 'integer', extension: [
        {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: '10abc'}
      ]}
    ]};
    let formService: FormService;

    beforeEach(() => {
      formService = TestBed.inject(FormService);
      component.startOption = 'from_autosave';
      spyOn(formService, 'autoLoad').and.returnValue('item-editor');
      spyOn(formService, 'autoLoadForm').and.returnValue(structuredClone(saved));
    });

    it('should restore invalid restriction text without import review and reset previous cardinality choices', async () => {
      const review = spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.callThrough();
      const modal = spyOn(TestBed.inject(NgbModal), 'open');
      const clear = spyOn(TestBed.inject(ExtensionCardinalityService), 'clearSelections');

      await component.onContinue();

      expect(review).toHaveBeenCalledOnceWith(jasmine.any(Object), 'restore');
      expect(modal).not.toHaveBeenCalled();
      expect(clear).toHaveBeenCalledOnceWith();
      expect(component.formValue.item[0].extension[0]).toEqual(jasmine.objectContaining(saved.item[0].extension[0]));
      expect(component.guidingStep).toBe('item-editor');
    });

    it('should wait for restoration to succeed before opening the saved editor', async () => {
      let finish: (loaded: boolean) => void;
      spyOn(component, 'setQuestionnaire').and.returnValue(new Promise(resolve => finish = resolve));
      const navigate = spyOn(formService, 'setGuidingStep');

      const continuing = component.onContinue();
      expect(navigate).not.toHaveBeenCalled();
      finish(true);
      await continuing;

      expect(navigate).toHaveBeenCalledOnceWith('item-editor');
    });

    for (const outcome of ['declined', 'failed', 'missing']) {
      it(`should stay on the starting screen and keep the saved copy when restoration is ${outcome}`, async () => {
        const load = spyOn(component, 'setQuestionnaire');
        if(outcome === 'failed') load.and.rejectWith(new Error('Conversion failed'));
        else load.and.resolveTo(false);
        if(outcome === 'missing') (formService.autoLoadForm as jasmine.Spy).and.returnValue(null);
        const navigate = spyOn(formService, 'setGuidingStep');
        const save = spyOn(formService, 'autoSave');
        const showMessage = spyOn(formService, 'showMessage');

        await component.onContinue();

        expect(navigate).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
        if(outcome === 'declined') expect(showMessage).not.toHaveBeenCalled();
        else expect(showMessage).toHaveBeenCalledOnceWith('Unable to restore saved form',
          jasmine.stringMatching('The saved copy has not been changed'), jasmine.anything());
      });
    }
  });

  it('should leave the current form and cardinality choices unchanged when restriction review is canceled', async () => {
    const current = {resourceType: 'Questionnaire', status: 'draft', title: 'Current form'} as const;
    component.questionnaire = current;
    component.formValue = current;
    const clearSelections = spyOn(TestBed.inject(ExtensionCardinalityService), 'clearSelections');
    spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.resolveTo(null);
    const update = spyOn(TestBed.inject(FormService), 'updateFhirQuestionnaire');
    const notify = spyOn(component, 'notifyChange');

    const loaded = await component.setQuestionnaire({resourceType: 'Questionnaire', status: 'draft', title: 'Incoming'});

    expect(loaded).toBeFalse();
    expect(component.questionnaire).toBe(current);
    expect(component.formValue).toBe(current);
    expect(clearSelections).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  describe('LOINC loading from the starting screen', () => {
    for (const loaded of [true, false]) {
      it(`should ${loaded ? 'open the form editor' : 'stay on the starting screen'} after the questionnaire load ${loaded ? 'succeeds' : 'is canceled'}`, fakeAsync(() => {
        const incoming: any = {resourceType: 'Questionnaire', status: 'draft', title: 'LOINC sample'};
        component.startOption = 'existing';
        component.importOption = 'loinc';
        spyOn(TestBed.inject(NgbModal), 'open').and.returnValue({result: Promise.resolve('A2-manual-test')} as any);
        spyOn(component['dataSrv'], 'getLoincFormData').and.returnValue(of(incoming));
        let finish: (success: boolean) => void;
        const load = spyOn(component, 'setQuestionnaire').and.returnValue(new Promise(resolve => finish = resolve));
        const navigate = spyOn(component, 'setStep');

        component.onContinue();
        flushMicrotasks();
        expect(load).toHaveBeenCalledOnceWith(incoming);
        expect(navigate).not.toHaveBeenCalled();

        finish(loaded);
        flushMicrotasks();
        if(loaded) expect(navigate).toHaveBeenCalledOnceWith('fl-editor');
        else expect(navigate).not.toHaveBeenCalled();
      }));
    }
  });

  describe('restriction conflict warnings', () => {
    const conflicting: any = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'score', text: 'Score', type: 'integer', extension: [
        {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 20},
        {url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: 10}
      ]}
    ]};

    it('updates the heading and rows when an open dialog receives new conflicts', async () => {
      const open = spyOn(TestBed.inject(NgbModal), 'open').and.callThrough();
      const confirmation = component.confirmRestrictionConflicts(conflicting);
      const modal = open.calls.mostRecent().returnValue;
      const dialog: RestrictionConflictDlgComponent = modal.componentInstance;
      try {
        await fixture.whenStable();
        const host = document.querySelector('lfb-restriction-conflict-dlg');
        expect(host.querySelector('h4').textContent).toBe('Conflicting restrictions');
        expect(host.querySelectorAll('tbody tr').length).toBe(2);
        expect(host.querySelector('tbody').textContent).toContain('Score');

        dialog.conflicts = [{
          kind: 'regex', operator: 'regex', name: 'Regex pattern', message: 'Invalid pattern',
          item: {linkId: 'code', type: 'string', text: 'Code'}
        }];
        await fixture.whenStable();

        expect(host.querySelector('h4').textContent).toBe('Invalid restrictions');
        expect(host.querySelectorAll('tbody tr').length).toBe(1);
        expect(host.querySelector('tbody th').textContent).toContain('Code');
        expect(host.querySelector('tbody td:last-child').textContent).toBe('Invalid pattern');
      } finally {
        modal.close(false);
        await confirmation;
      }
    });

    for (const proceed of [true, false]) {
      it(`should ${proceed ? 'continue' : 'cancel'} export after reviewing all conflicts without changing values`, async () => {
        const dialog: any = {componentInstance: {}, result: Promise.resolve(proceed), hidden: of(undefined)};
        const open = spyOn(TestBed.inject(NgbModal), 'open').and.returnValue(dialog);
        const before = JSON.stringify(conflicting);
        expect(await component.confirmRestrictionConflicts(conflicting)).toBe(proceed);
        expect(open).toHaveBeenCalledTimes(1);
        expect(dialog.componentInstance.conflicts.length).toBe(2);
        expect(JSON.stringify(conflicting)).toBe(before);
      });
    }

    it('should cancel file export before conversion and download', async () => {
      component.formValue = conflicting;
      spyOn(component, 'confirmRestrictionConflicts').and.resolveTo(false);
      const convert = spyOn(TestBed.inject(FormService), 'convertFromR5');
      await component.saveToFile('R4');
      expect(convert).not.toHaveBeenCalled();
    });

    for (const embedded of [true, false]) {
      for (const proceed of [true, false]) {
        it(`should wait for restriction confirmation before ${proceed ? 'closing' : 'keeping open'} a host ${embedded ? 'iframe' : 'window'} session`, async () => {
          component.formValue = structuredClone(conflicting);
          spyOnProperty(component, 'openerUrl').and.returnValue('https://host.example.test');
          const formService = TestBed.inject(FormService);
          const notify = spyOn(formService, 'notifyWindowOpener').and.returnValue(true);
          const endSession = spyOn(formService, 'endWindowOpenerSession');
          spyOn(formService, 'isEmbedded').and.returnValue(embedded);
          const closeWindow = spyOn(window, 'close');
          let finish: (confirmed: boolean) => void;
          const confirm = spyOn(component, 'confirmRestrictionConflicts').and.returnValue(
            new Promise(resolve => finish = resolve));

          const closing = component.close();

          expect(confirm).toHaveBeenCalledOnceWith(conflicting, jasmine.objectContaining({questionnaire: component.formValue}));
          expect(notify).not.toHaveBeenCalled();
          expect(endSession).not.toHaveBeenCalled();
          expect(closeWindow).not.toHaveBeenCalled();
          finish(proceed);
          await closing;
          if (proceed) {
            expect(notify).toHaveBeenCalledOnceWith({type: 'closed', questionnaire: conflicting}, true);
            expect(endSession).toHaveBeenCalledTimes(1);
          } else {
            expect(notify).not.toHaveBeenCalled();
            expect(endSession).not.toHaveBeenCalled();
          }
          expect(closeWindow.calls.count()).toBe(proceed && !embedded ? 1 : 0);
        });
      }
    }

    it('should keep the host session open when delivery fails after restriction confirmation', async () => {
      component.formValue = conflicting;
      spyOnProperty(component, 'openerUrl').and.returnValue('https://host.example.test');
      spyOn(component, 'confirmRestrictionConflicts').and.resolveTo(true);
      const formService = TestBed.inject(FormService);
      spyOn(formService, 'notifyWindowOpener').and.returnValue(false);
      const endSession = spyOn(formService, 'endWindowOpenerSession');
      const closeWindow = spyOn(window, 'close');

      await component.close();

      expect(endSession).not.toHaveBeenCalled();
      expect(closeWindow).not.toHaveBeenCalled();
    });

    for (const proceed of [true, false]) {
      it(`should ${proceed ? 'send' : 'not send'} conflicting Binaries to the host after the Save & Close warning`, async () => {
        const binary = {resourceType: 'Binary', id: 'b1', data: 'AQID', content: 'AQIE'};
        component.formValue = {resourceType: 'Questionnaire', status: 'draft', contained: [binary as any]};
        spyOnProperty(component, 'openerUrl').and.returnValue('https://host.example.test');
        const formService = TestBed.inject(FormService);
        formService.windowOpenerFhirVersion = 'R4';
        const notify = spyOn(formService, 'notifyWindowOpener').and.returnValue(true);
        const endSession = spyOn(formService, 'endWindowOpenerSession');
        spyOn(formService, 'isEmbedded').and.returnValue(true);
        const modalRef = {componentInstance: {}, result: Promise.resolve(proceed ? 'export' : 'cancel')};
        const open = spyOn(component['modalService'], 'open').and.returnValue(modalRef as any);

        await component.close();

        expect(open).toHaveBeenCalledTimes(1);
        expect(modalRef.componentInstance['options'].message).toContain('<li>Binary #b1</li>');
        expect(notify.calls.count()).toBe(proceed ? 1 : 0);
        expect(endSession.calls.count()).toBe(proceed ? 1 : 0);
      });
    }

    it('should leave a Binary missing STU3 content to the host notification error on Save & Close', async () => {
      component.formValue = {resourceType: 'Questionnaire', status: 'draft',
        contained: [{resourceType: 'Binary', id: 'empty', contentType: 'text/plain'}]};
      spyOnProperty(component, 'openerUrl').and.returnValue('https://host.example.test');
      const formService = TestBed.inject(FormService);
      formService.windowOpenerFhirVersion = 'STU3';
      const notify = spyOn(formService, 'notifyWindowOpener').and.returnValue(false);
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      const open = spyOn(component['modalService'], 'open');

      await component.close();

      expect(open).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('should cancel the host session without restriction confirmation', async () => {
      component.formValue = conflicting;
      const confirm = spyOn(component, 'confirmRestrictionConflicts');
      const formService = TestBed.inject(FormService);
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      const notify = spyOn(formService, 'notifyWindowOpener').and.returnValue(true);
      const endSession = spyOn(formService, 'endWindowOpenerSession');

      await component['closeHostSession'](true);

      expect(confirm).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledOnceWith({type: 'canceled'}, true);
      expect(endSession).toHaveBeenCalledTimes(1);
    });

    it('should open Preview directly with restriction errors and retain the values', () => {
      component.formValue = conflicting;
      const confirm = spyOn(component, 'confirmRestrictionConflicts');
      const open = spyOn(component['matDlg'], 'open');
      component.showPreviewDlg();
      expect(confirm).not.toHaveBeenCalled();
      expect(open).toHaveBeenCalledOnceWith(PreviewDlgComponent, jasmine.objectContaining({
        data: jasmine.objectContaining({questionnaire: conflicting})
      }));
    });

    it('should load after the unified import review without a second restriction dialog', async () => {
      const incoming = structuredClone(conflicting);
      const review = spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.resolveTo(incoming);
      const confirm = spyOn(component, 'confirmRestrictionConflicts');
      expect(await component.setQuestionnaire(incoming)).toBeTrue();
      expect(review).toHaveBeenCalledTimes(1);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('should leave the current form and cardinality choices intact when conflict import is canceled', async () => {
      const current = {resourceType: 'Questionnaire', status: 'draft', title: 'Current'} as const;
      component.questionnaire = current;
      component.formValue = current;
      spyOn(TestBed.inject(NgbModal), 'open').and.returnValue({componentInstance: {}, result: Promise.resolve(false), hidden: of(undefined)} as any);
      const clear = spyOn(TestBed.inject(ExtensionCardinalityService), 'clearSelections');
      expect(await component.setQuestionnaire(conflicting)).toBeFalse();
      expect(component.questionnaire).toBe(current);
      expect(component.formValue).toBe(current);
      expect(clear).not.toHaveBeenCalled();
    });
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
      // Restore the opener state on the shared service.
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
      fixture.destroy();
      formService = TestBed.inject(FormService);
      formService.windowOpenerUrl = 'https://parent.example.com/app';
    });

    afterEach(() => {
      formService.windowOpenerUrl = null;
    });

    it('should be shown when opened with window.open()', () => {
      spyOn(formService, 'isEmbedded').and.returnValue(false);
      renderPage();
      expect(noticeText()).toContain('This page is sending changes back to the page that opened it');
    });

    it('should not be shown when embedded in an iframe', () => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);
      renderPage();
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

    it('should notify the embedding page directly when embedded in an iframe', async () => {
      spyOn(formService, 'isEmbedded').and.returnValue(true);

      await component.close();

      expect(notifySpy).toHaveBeenCalledOnceWith({
        type: 'closed',
        questionnaire: jasmine.objectContaining({resourceType: 'Questionnaire', title: 'Edited'})
      }, true);
      expect(closeSpy).not.toHaveBeenCalled();
      expect(formService.isWindowOpenerSessionEnded()).toBeTrue();
    });

    for (const acceptRefresh of [true, false]) {
      it(`should ${acceptRefresh ? 'invalidate' : 'retain'} a pending Save & Close when a host refresh is ${acceptRefresh ? 'accepted' : 'declined'}`, async () => {
        component.formValue.contained = [{resourceType: 'Binary', id: 'asset', content: 'QQ==', data: 'Qg=='} as any];
        formService.windowOpenerFhirVersion = 'R4';
        spyOn(formService, 'isEmbedded').and.returnValue(true);
        const incoming = {resourceType: 'Questionnaire', status: 'draft', title: 'Replacement'} as const;
        spyOn(TestBed.inject(RestrictionImportService), 'resolve').and.resolveTo(acceptRefresh ? incoming : null);
        let confirm: (choice: string) => void;
        const warning = {
          componentInstance: {}, result: new Promise<string>(resolve => confirm = resolve),
          dismiss: jasmine.createSpy('dismiss')
        };
        const open = spyOn(component['modalService'], 'open').and.returnValue(warning as any);
        const closing = component.close();
        await waitForCondition(() => open.calls.any());

        expect(await component.setQuestionnaire(incoming, true)).toBe(acceptRefresh);
        // Even a confirmation already in flight must apply only to the original questionnaire.
        confirm('export');
        await closing;

        if(acceptRefresh) {
          expect(warning.dismiss).toHaveBeenCalledTimes(1);
          expect(notifySpy).not.toHaveBeenCalled();
          expect(formService.isWindowOpenerSessionEnded()).toBeFalse();
          await component.close();
          expect(notifySpy).toHaveBeenCalledOnceWith({type: 'closed',
            questionnaire: jasmine.objectContaining({title: 'Replacement'})}, true);
        }
        else {
          expect(warning.dismiss).not.toHaveBeenCalled();
          expect(notifySpy).toHaveBeenCalledOnceWith({type: 'closed',
            questionnaire: jasmine.objectContaining({title: 'Edited'})}, true);
        }
      });
    }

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

      await component.close();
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
      it(`should stay open if the questionnaire cannot be sent (${embedded ? 'iframe' : 'window.open()'})`, async () => {
        spyOn(formService, 'isEmbedded').and.returnValue(embedded);
        notifySpy.and.returnValue(false);

        await component.close();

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

      it('should not send closed again after Save & Close', async () => {
        await component.close();
        beforeUnloadListener();
        expect(postedTypes()).toEqual(['closed']);
        expect(closeSpy).toHaveBeenCalledTimes(1);
      });

      it('should send aborted with the error if the questionnaire cannot be converted', async () => {
        spyOn(formService, 'convertFromR5').and.throwError(new Error('Not convertible'));
        spyOn(formService, 'showMessage');
        spyOn(console, 'error');

        // Save & Close fails and keeps the window open, then the user closes the window.
        await component.close();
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
