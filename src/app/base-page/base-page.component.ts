import { HeaderComponent } from '../header/header.component';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { FooterComponent } from '../footer/footer.component';
import { FormFieldsComponent } from '../form-fields/form-fields.component';
import { ItemComponent } from '../item/item.component';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  TemplateRef,
  ViewChild,
  inject,
  OnDestroy,
  ChangeDetectorRef
} from '@angular/core';
import {FormService} from '../services/form.service';
import fhir from 'fhir/r4';
import {firstValueFrom, from, merge, Observable, of, Subject, take, timeout, TimeoutError} from 'rxjs';
import {catchError, debounceTime, distinctUntilChanged, finalize, switchMap, takeUntil} from 'rxjs/operators';
import {MessageDlgComponent, MessageType} from '../lib/widgets/message-dlg/message-dlg.component';
import {NgbActiveModal, NgbModal, NgbModalRef, NgbDropdownModule, NgbTypeaheadModule} from '@ng-bootstrap/ng-bootstrap';
import {AutoCompleteResult} from '../lib/widgets/auto-complete/auto-complete.component';
import {FetchService} from '../services/fetch.service';
import {FHIRServer, FhirService} from '../services/fhir.service';
import {FhirServersDlgComponent} from '../lib/widgets/fhir-servers-dlg/fhir-servers-dlg.component';
import {FhirSearchDlgComponent} from '../lib/widgets/fhir-search-dlg/fhir-search-dlg.component';
import {PreviewDlgComponent} from '../lib/widgets/preview-dlg/preview-dlg.component';
import {AppJsonPipe} from '../lib/pipes/app-json.pipe';
import {GuidingStep, Util, FHIR_VERSION_TYPE} from '../lib/util';
import {MatDialog} from '@angular/material/dialog';
import {FhirExportDlgComponent} from '../lib/widgets/fhir-export-dlg/fhir-export-dlg.component';
import {LoincNoticeComponent} from '../lib/widgets/loinc-notice/loinc-notice.component';
import {SharedObjectService} from '../services/shared-object.service';
import {SUBJECT_TYPE_COMPATIBILITY_DIALOG, SubjectTypeService} from '../services/subject-type.service';
import {ExtensionCardinalityService} from '../services/extension-cardinality.service';
import {RestrictionImportService} from '../services/restriction-import.service';
import {RestrictionValidationService} from '../services/restriction-validation.service';
import {RestrictionConflictDlgComponent} from '../lib/widgets/restriction-conflicts/restriction-conflicts.component';
import {
  ContainedResourceService,
  ContainedResourceVersionRecord
} from '../services/contained-resource.service';
import {SessionLockService} from '../services/session-lock.service';
import {AutosaveStorageService} from '../services/autosave-storage.service';

type ExportType = 'CREATE' | 'UPDATE';
const FHIR_SAVE_TIMEOUT_SECONDS = 60;
type SubjectTypeExportChoice = 'cancel' | 'export' | 'drop';
type SubjectTypeImportChoice = 'cancel' | 'keep' | 'drop';
interface HostSave {
  questionnaire: fhir.Questionnaire;
  warning?: NgbModalRef;
}

@Component({
  imports: [
    HeaderComponent,
    NgbDropdownModule,
    NgbTypeaheadModule,
    FormsModule,
    NgTemplateOutlet,
    FooterComponent,
    FormFieldsComponent,
    ItemComponent,
  ],
  selector: 'lfb-base-page',
  templateUrl: './base-page.component.html',
  styleUrls: ['./base-page.component.css'],
  providers: [NgbActiveModal]
})
export class BasePageComponent implements OnInit, OnDestroy {

  private unsubscribe = new Subject<void>();
  private readonly changeDetector = inject(ChangeDetectorRef);
  @Input()
  guidingStep: GuidingStep = 'home'; // 'choose-start', 'home', 'item-editor'
  startOption = 'scratch';
  importOption = '';
  questionnaire: fhir.Questionnaire = null;
  formFields: fhir.Questionnaire = null;
  formValue: fhir.Questionnaire;
  formSubject = new Subject<fhir.Questionnaire>();
  @Output()
  state = new EventEmitter<string>();
  objectUrl: any;
  acResult: AutoCompleteResult = null;
  @ViewChild('fileInput') fileInputEl: ElementRef;
  @ViewChild('loincSearchDlg') loincSearchDlg: TemplateRef<any>;
  @ViewChild('warnFormLoading') warnFormLoadingDlg: TemplateRef<any>;
  @ViewChild('confirmCancel') cancelDlg: TemplateRef<any>;
  acceptedTermsOfUse = false;
  acceptedSnomed = false;
  lformsErrorMessage = null;
  // Accepted terms in localstorage expires in a week.
  weekInMilliseconds = 7 * 24 * 60 * 60 * 1000;
  canceledEvent = false;
  titleAriaLabel: string;
  editMenuTargetStep = 'item-editor';
  formFieldsRefreshToken = 0;
  private pauseFormFieldChanges = false;
  private exportingToServer = false;
  private pendingHostSave?: HostSave;
  private binaryImportWarning?: NgbModalRef;
  // Cached result of hasRestorableForm(), and the autosave revision it was computed for.
  private restorableForm = false;
  private restorableFormRevision = -1;

  private formService = inject(FormService);
  private autosaveStorage = inject(AutosaveStorageService);
  private modelService = inject(SharedObjectService);
  private modalService = inject(NgbModal);
  private dataSrv = inject(FetchService);
  public fhirService = inject(FhirService);
  private appJsonPipe = inject(AppJsonPipe);
  private matDlg = inject(MatDialog);
  private subjectTypeService = inject(SubjectTypeService);
  private extensionCardinalityService = inject(ExtensionCardinalityService);
  private restrictionImportService = inject(RestrictionImportService);
  private restrictionValidationService = inject(RestrictionValidationService);
  private containedResourceService = inject(ContainedResourceService);
  // Counts the other sessions in this browser, which share the autosaved form.
  sessionLock = inject(SessionLockService);

  /**
   * Restore start-page and terms-of-use state, set up debounced auto-save and
   * guiding-step tracking, and notify the window opener once LForms loads.
   * Auto-save stores the Questionnaire together with its contained-resource version records.
   */
  constructor() {
    this.acResult = null;
    if(this.hasRestorableForm()) {
      this.startOption = 'from_autosave';
    }

    // Storage is not accessible, e.g., in an iframe of another site if the browser blocks third-party storage.
    // Then, the terms are not remembered.
    const localStorageTerms = JSON.parse(this.formService.getStorageItem('localStorage', 'acceptedTermsOfUse'));
    if (localStorageTerms) {
      const acceptedTermsExpired = Date.now() - localStorageTerms.timestamp > this.weekInMilliseconds;
      if (acceptedTermsExpired) {
        this.formService.removeStorageItem('localStorage', 'acceptedTermsOfUse');
      } else {
        this.acceptedTermsOfUse = localStorageTerms.acceptedLoinc;
        this.acceptedSnomed = localStorageTerms.acceptedSnomed;
      }
    } else {
      this.acceptedTermsOfUse = this.formService.getStorageItem('sessionStorage', 'acceptedLoinc') === 'true';
      this.acceptedSnomed = this.formService.getStorageItem('sessionStorage', 'acceptedSnomed') === 'true';
    }
    this.formService.setSnomedUser(this.acceptedSnomed);

    this.formSubject.asObservable().pipe(
      debounceTime(500),
      switchMap((fhirQ) => {
        // Keep provenance and inactive restrictions available to the autosave service.
        this.formService.autoSaveForm(fhirQ);
        return of(fhirQ);
      }),
      takeUntil(this.unsubscribe)
    ).subscribe(() => {
      console.log('Saved');
    });

    this.formService.guidingStep$.pipe(takeUntil(this.unsubscribe)).subscribe((step: GuidingStep) => {
      this.guidingStep = step;
      this.changeDetector.markForCheck();
    });

    this.fhirService.fhirServerChanges$.pipe(takeUntil(this.unsubscribe)).subscribe(() => {
      this.changeDetector.markForCheck();
    });

    FormService.lformsLoaded$.pipe(takeUntil(this.unsubscribe)).subscribe({
      next: (lformsVersion) => {
        this.changeDetector.markForCheck();
        if(this.openerUrl) {
          // Send the message to window opener after the LForms is loaded.
          this.formService.notifyWindowOpener({type: 'initialized'});
        }
      },
      error: (error) => {
        this.lformsErrorMessage = `Encountered an error which causes the application not to work properly. Root cause is: ${error.message}`;
        this.changeDetector.markForCheck();
    }});
  }


  /**
   * Get the label for the edit menu button.
   * @returns {string} - Label for the edit menu button.
   */
  editMenuLabel() {
    return this.guidingStep === 'fl-editor' ? this.createButtonLabel() : 'Edit form attributes';
  }

  /**
   * Ask for the acceptance of the terms of use unless accepted already, read the window-open
   * API parameters, add the window listeners, and start counting the other sessions of the app
   * in this browser, which the home page warns about.
   */
  ngOnInit() {
    this.sessionLock.start();
    if(!this.acceptedTermsOfUse) {
      this.modalService.open(
        LoincNoticeComponent,{size: 'lg', container: 'body > lfb-root', keyboard: false, backdrop: 'static'}
      ).result
        .then(
          (result) => {
            this.acceptedTermsOfUse = result.acceptedLoinc;
            this.changeDetector.markForCheck();
            if (result.acceptedLoinc && result.acceptedSnomed) {
              this.formService.setStorageItem('localStorage', 'acceptedTermsOfUse', JSON.stringify({
                acceptedLoinc: result.acceptedLoinc,
                acceptedSnomed: result.acceptedSnomed,
                timestamp: Date.now()
              }));
            } else {
              this.formService.setStorageItem('sessionStorage', 'acceptedLoinc', String(result.acceptedLoinc));
              this.formService.setStorageItem('sessionStorage', 'acceptedSnomed', String(result.acceptedSnomed));
            }
            this.formService.setSnomedUser(result.acceptedSnomed);
          },
          (reason) => {
            console.error(reason);
          });
    }

    if(this.formService.getHostWindow()) {
      this.parseOpenerUrl(window.location);
    }
    this.addWindowListeners();
  }


  /**
   * Parse location object for url of window.opener.
   * window.location.href is expected to have url path of the form
   * '/window-open?referrer=[openerUrl], where <code>openerUrl</code> is location.href
   * of the parent window (window.opener, or window.parent if embedded in an iframe). The referrer must be an
   * absolute http or https URL. Otherwise, it is ignored as if it was missing, and the window-open API is not
   * used (see FormService.windowOpenerUrl).
   *
   * @param location - Window location object
   * @returns Always null. The referrer and fhirVersion parameters are stored in FormService.
   */
  private parseOpenerUrl(location: Location): string {
    let ret = null;
    const pathname = location?.pathname.replace(/^.*\//, '').toLowerCase();
    if(pathname === 'window-open') {
      const params = new URLSearchParams(location.search);
      this.formService.windowOpenerFhirVersion = params.get('fhirVersion');
      this.formService.windowOpenerUrl = params.get('referrer');
    }
    return ret;
  }

  /**
   * Get the URL of the host window using the window-open API.
   * @returns Host window URL, or null when the window-open API is not configured.
   */
  get openerUrl(): string {
    return this.formService.windowOpenerUrl;
  }

  /**
   * True if embedded in an iframe of the host page. The notice about sending changes to the opener is not shown
   * then, because the form builder is displayed within the host page.
   *
   * @returns True if embedded in an iframe, false otherwise.
   */
  get embedded(): boolean {
    return this.formService.isEmbedded();
  }

  /**
   * Add window listeners, mainly to handle messaging with other browser windows.
   */
  addWindowListeners() {
    if (this.openerUrl) {
      const msgListener = (event: MessageEvent) => {
        if(!this.isFromHostWindow(event)) {
          return;
        }
        let message = null;
        try {
          message = JSON.parse(JSON.stringify(event.data)); // Sanitize input.
        } catch (e) {
          console.error(`Unrecognized input from ${event.origin}`);
          return;
        }
        const parentUrl = this.formService.windowOpenerUrl;
        switch (message?.type) {
          case 'initialQuestionnaire':
            try {
              console.log(`Received questionnaire from ${parentUrl}`);
              this.setQuestionnaire(JSON.parse(JSON.stringify(message.questionnaire)), true).then((loaded) => {
                if(loaded) {
                  this.setStep('fl-editor');
                }
              }).catch((err) => {
                console.error(`Failed to process questionnaire received from ${parentUrl}: ${err}`);
              });
            }
            catch(err) {
              console.error(`Failed to parse questionnaire received from ${parentUrl}: ${err}`);
            }
            break;

          default:
            console.log(`Received a message from ${parentUrl}: type = ${message?.type}`);
            break;
        }
      }
      window.addEventListener('message', msgListener);
      if(!this.formService.isEmbedded()) {
        // Notify the opener when the user closes the window without "Save & Close" or "Cancel". After those,
        // the session has ended and nothing is sent.
        window.addEventListener('beforeunload', (event) => {
          this.notifyHostWindowClosed();
        });
      }
    }
  }

  /**
   * Check whether a message comes from the window using the window-open API: the sender must be the host
   * window (window.opener, or window.parent when embedded), and its origin must equal the origin of the
   * referrer URL. Messages are ignored after the session ended.
   *
   * @param event - Message event received by this window.
   * @returns True if the message is from the host window and the session is active, false otherwise.
   */
  private isFromHostWindow(event: MessageEvent): boolean {
    if(this.formService.isWindowOpenerSessionEnded()) {
      return false;
    }
    const hostOrigin = this.formService.windowOpenerOrigin;
    return !!hostOrigin && event.origin === hostOrigin && event.source === this.formService.getHostWindow();
  }

  /**
   * Send 'canceled', or 'closed' with the current questionnaire, to the window using the window-open API.
   *
   * @param alwaysReportError - Show the error dialog even if the same conversion error was already reported.
   * @returns True if the message was sent, false otherwise.
   */
  private notifyHostClosing(alwaysReportError = false): boolean {
    const messageObj: any = {};
    if(this.canceledEvent) {
      messageObj.type = 'canceled';
    } else {
      messageObj.type = 'closed';
      messageObj.questionnaire = Util.convertToQuestionnaireJSON(this.formValue);
    }
    return this.formService.notifyWindowOpener(messageObj, alwaysReportError);
  }

  /**
   * Notify the opener that the user closes the window (window.open()) without "Save & Close" or "Cancel": send
   * 'closed' with the current questionnaire. If the questionnaire cannot be converted to the requested FHIR
   * version, send 'aborted' with the conversion error instead, so that the opener still learns that the
   * session ended. Nothing is sent after the session ended.
   */
  private notifyHostWindowClosed() {
    if(this.notifyHostClosing()) {
      return;
    }
    const error = this.formService.getWindowOpenerNotificationError();
    if(error) {
      this.formService.notifyWindowOpener({type: 'aborted', error});
    }
  }

  /**
   * End the window-open API session. Save & Close first asks the user to confirm any restriction issues,
   * and then, as an export does, any contained-resource incompatibilities with the requested FHIR version.
   * Loading a replacement questionnaire cancels a pending save so its warnings are reviewed
   * on the next Save & Close. The host window is then notified. If the notification fails, for
   * example because the questionnaire cannot be converted to the requested FHIR version, an error dialog is
   * shown and the form builder stays open. Otherwise, the session ends, so that nothing more is sent, such as
   * a pending update of the last edit. A window opened with window.open() is closed. An embedded form builder
   * (iframe) cannot close itself, so the embedding page is expected to remove or hide the iframe.
   *
   * @param canceled - True for "Cancel", false for "Save & Close".
   */
  private async closeHostSession(canceled: boolean) {
    if(!canceled) {
      if(this.pendingHostSave) return;
      const save: HostSave = {questionnaire: this.formValue};
      this.pendingHostSave = save;
      try {
        if(!await this.confirmRestrictionConflicts(Util.convertToQuestionnaireJSON(save.questionnaire), save) ||
          this.pendingHostSave !== save) return;
        if(!await this.confirmContainedResourceExport(this.formService.windowOpenerFhirVersion, save) ||
          this.pendingHostSave !== save) return;
      }
      finally {
        if(this.pendingHostSave === save) this.pendingHostSave = undefined;
      }
    }
    this.canceledEvent = canceled;
    if(!this.notifyHostClosing(true)) {
      return;
    }
    this.formService.endWindowOpenerSession();
    if(!this.formService.isEmbedded()) {
      window.close();
    }
  }

  /**
   * Guard the edit immediately and schedule its debounced autosave.
   * @param form - form object, a.k.a. questionnaire
   */
  notifyChange(form) {
    this.autosaveStorage.markFormChanged();
    this.formSubject.next(form);
  }


  /**
   * Handle value changes in form-fields component.
   * @param formChanges - questionnaire (Form level copy)
   */
  formFieldsChanged(formChanges) {
    if(this.pauseFormFieldChanges) {
      return;
    }
    [this.formValue, this.questionnaire, this.formFields].filter(Boolean).forEach((obj) => {
      const itemsArray = obj.item; // Save item to append it at the bottom.
      for (const key of Object.keys(obj)) {
        delete obj[key];
      }
      Object.assign(obj, formChanges);
      obj.item = itemsArray;
    });
    this.notifyChange(this.formValue);
  }


  /**
   * Handle value changes in item-component.
   * @param itemList - Emits item list. Form level fields should be untouched.
   */
  itemComponentChanged(itemList) {
    this.formValue.item = itemList;
    this.notifyChange(this.formValue);
  }


  /**
   * Review and load a questionnaire into the form and item editors.
   * Converts the input to internal R5. The conversion records the FHIR version each
   * contained resource came from, so later exports can warn about version mismatches.
   * After an import (confirmRestrictionImport is true), a warning is shown when contained
   * Binaries have different values in their content and data fields. A successful load
   * invalidates any pending Save & Close for the previous questionnaire.
   * @param questionnaire - Input FHIR questionnaire to convert and load.
   * @param confirmSubjectTypeImport - Whether to ask how to handle imported subjectType values invalid in internal R5.
   * @param clearCardinalitySelections - Whether to clear choices associated with the previous Questionnaire.
   * @param confirmRestrictionImport - Whether to review restriction issues before loading imported content,
   * or 'restore' to review only unresolved competing value fields in a saved draft.
   * @returns Promise resolving to true when the questionnaire was loaded, or false when import was canceled.
   */
  async setQuestionnaire(
    questionnaire: fhir.Questionnaire,
    confirmSubjectTypeImport = false,
    clearCardinalitySelections = true,
    confirmRestrictionImport: boolean | 'restore' = true
  ): Promise<boolean> {
    let q = this.formService.convertToR5(questionnaire);
    if(confirmSubjectTypeImport) {
      q = await this.resolveSubjectTypeImportQuestionnaire(q, 'R5');
      if(!q) {
        return false;
      }
    }
    if(confirmRestrictionImport) {
      q = confirmRestrictionImport === 'restore'
        ? await this.restrictionImportService.resolve(q, 'restore')
        : await this.restrictionImportService.resolve(q);
      if(!q) {
        return false;
      }
    }
    if(clearCardinalitySelections) {
      this.extensionCardinalityService.clearSelections();
    }
    this.questionnaire = this.formService.updateFhirQuestionnaire(q);
    this.modelService.questionnaire = this.questionnaire;
    this.formValue = Object.assign({}, this.questionnaire);
    this.pendingHostSave?.warning?.dismiss();
    this.pendingHostSave = undefined;
    this.binaryImportWarning?.dismiss();
    // formValue is updated in place from here on, so form-level editors can reach current items.
    this.modelService.currentQuestionnaire = this.formValue;
    this.refreshFormFields();
    this.notifyChange(this.formValue);
    if(confirmRestrictionImport === true) {
      const binaryWarning = this.containedResourceService.getConflictingBinaryContentWarning(q.contained);
      if(binaryWarning) {
        const modal = this.formService.showMessage('Conflicting Binary content', binaryWarning, MessageType.WARNING);
        this.binaryImportWarning = modal;
        merge(modal.closed, modal.dismissed).pipe(take(1)).subscribe(() => {
          this.binaryImportWarning = undefined;
        });
      }
    }
    return true;
  }

  /**
   * Recreate the form-level editor model after loading a new Questionnaire.
   * This prevents the previous sf-form instance from displaying or emitting stale values.
   */
  private refreshFormFields() {
    this.pauseFormFieldChanges = true;
    const token = ++this.formFieldsRefreshToken;
    this.formFields = Object.assign({}, this.questionnaire);
    delete this.formFields.item;
    this.changeDetector.markForCheck();

    setTimeout(() => {
      if(token === this.formFieldsRefreshToken) {
        this.pauseFormFieldChanges = false;
      }
    });
  }

  /**
   * Set the fields to questionnaire and invoke change detection on child components.
   * @param fieldsObj - Object with new fields.
   */
  setFieldsAndInvokeChangeDetection(fieldsObj: any) {
    // Set the fields to a shallow copy of the questionnaire to invoke change detection on <sf-form>
    const q = Object.assign({}, this.questionnaire);
    Object.keys(fieldsObj).forEach((f) => {
      q[f] = fieldsObj[f];
    });
    this.setQuestionnaire(q, false, false, false);
  }

  /**
   * Switch the current editing step and save it for restoration in a later session.
   * @param step - Destination page or editor step.
   */
  setStep(step: GuidingStep) {
    this.formService.setGuidingStep(step);
    this.formService.autoSave('state', step);
  }

  /**
   * Switch between the form-level attribute editor and the question editor.
   */
  toggleGuidingStep() {
    this.setStep(this.guidingStep === 'fl-editor' ? 'item-editor' : 'fl-editor');
  }

  /**
   * Check whether a questionnaire has been autosaved in the browser's storage (IndexedDB, or
   * local storage when IndexedDB is not available).
   * @returns True when an autosaved questionnaire exists, or false when absent or storage is unavailable.
   */
  isAutoSaved() {
    return this.formService.isAutoSaved();
  }


  /**
   * Check whether an autosaved form, other than the default form, can be restored. The result
   * is recomputed only when the autosaved items change, because restoring the form to compare
   * it is expensive and the home page checks it on every change detection.
   *
   * @returns True if the autosaved form can be restored.
   */
  hasRestorableForm(): boolean {
    const revision = this.formService.autoSaveRevision;
    if(revision !== this.restorableFormRevision) {
      this.restorableForm = this.formService.isAutoSaved() && !this.isDefaultForm();
      this.restorableFormRevision = revision;
    }
    return this.restorableForm;
  }
  /**
   * Check whether the schemas and LForms are loaded, so that a questionnaire can be loaded.
   * The Continue button of the home page is disabled until then.
   *
   * @returns True once LForms is loaded.
   */
  get lformsReady(): boolean {
    return this.formService.lformsReady;
  }

  /**
   * Handle the home page's Continue action after LForms loads: restore autosaved work,
   * create a default form, or start the selected import flow. Restoring a draft reviews only
   * unresolved competing restriction fields, and navigation follows only when restoration succeeds.
   */
  async onContinue(): Promise<void> {
    if(!this.lformsReady) {
      console.warn('Continue is ignored until LForms is loaded.');
      return;
    }
    if(this.startOption === 'from_autosave') {
      try {
        // Restore the latest form, which another tab may have autosaved.
        await this.formService.reloadAutoSaved();
        let state = this.formService.autoLoad('state');
        state = Util.isGuidingStep(state) ? state : 'fl-editor';
        state = state === 'home' ? 'fl-editor' : state;
        const saved = this.formService.autoLoadForm();
        if(!saved || saved.resourceType !== 'Questionnaire') {
          throw new Error('The saved questionnaire could not be loaded.');
        }
        if(!await this.setQuestionnaire(saved, false, true, 'restore')) return;
        this.formService.setGuidingStep(state);
      } catch {
        this.formService.showMessage('Unable to restore saved form',
          'Your saved form could not be restored. The saved copy has not been changed. Please try again.',
          MessageType.DANGER);
      }
    }
    else if (this.startOption === 'scratch') {
      this.setStep('fl-editor');
      this.setQuestionnaire(Util.createDefaultForm());
    }
    else if (this.importOption === 'local') {
      this.fileInputEl.nativeElement.click();
    }
    else if (this.importOption === 'fhirServer') {
      this.fetchFormFromFHIRServer$().subscribe(async (form) => {
        if(form) {
          const loaded = await this.setQuestionnaire(form, true);
          if(loaded) {
            this.setStep('fl-editor');
          }
        }
      });
    }
    else if (this.importOption === 'loinc') {
      this.modalService.open(this.loincSearchDlg).result.then((qId)=>{
        this.dataSrv.getLoincFormData(qId).subscribe(async (data) => {
          const loaded = await this.setQuestionnaire(data);
          if(loaded) {
            this.setStep('fl-editor');
          }
        });
      }, ()=>{});
    }
  }

  /**
   * Remove subscriptions before removing the component.
   */
  ngOnDestroy() {
    this.unsubscribe.next();
  }

/////////////////////////////////////////

  /**
   * Set guiding to step to switch the page.
   */
  /*
  setGuidingStep(step: string) {
    // this.guidingStep = step;
    this.formService.autoSave('state', step);
  }
*/
  /**
   * Read and review a questionnaire from the selected local file, confirming replacement
   * of an existing questionnaire and reporting parsing or loading errors.
   * @param event - File input change event containing the selected file in target.files.
   */
  async onFileSelected(event) {
    const file = event?.target?.files?.[0];
    const selectedFile = Util.validateFile(file);

    if(!selectedFile) {
      this.showError(`Invalid file name: ${file?.name}`);
      return;
    }

    // Clear the file input so selecting the same file again will still trigger change.
    if(this.fileInputEl?.nativeElement) {
      this.fileInputEl.nativeElement.value = null;
    }

    try {
      const fileText = await selectedFile.text();
      const parsedQuestionnaire = this.formService.parseQuestionnaire(fileText);

      let shouldLoad = true;
      if(this.questionnaire) {
        shouldLoad = await new Promise<boolean>((resolve) => {
          this.warnFormLoading(
            (load: boolean) => resolve(!!load),
            () => resolve(false)
          );
        });
      }

      if(!shouldLoad) {
        return;
      }

      const loaded = await this.setQuestionnaire(parsedQuestionnaire, true);
      if(loaded) {
        this.setStep('fl-editor');
      }
    }
    catch (e: any) {
      this.showError(`${e?.message || e}: ${selectedFile.name}`);
    }
  }

  /**
   * Display an error message in a danger dialog.
   * @param error - Error object with a message, or the message text to display.
   */
  showError(error: any) {
    this.formService.showMessage('Error', error.message || error, MessageType.DANGER);
  }

  /**
   * View preview of lforms widget and questionnaire json.
   * Passes contained-resource version records so the preview can show compatibility warnings.
   */
  showPreviewDlg() {
    const questionnaire = Util.convertToQuestionnaireJSON(this.formValue);
    // configure lforms template options
    const lformsTemplateOptions = {
      options: {
        allowHTML: true,
        displayScoreWithAnswerText: false // Not show scores
      }
    };

    this.matDlg.open(PreviewDlgComponent,
      {data: {
          questionnaire,
          containedResourceVersionRecords: this.containedResourceService.getVersionRecords(this.formValue),
          lfData: lformsTemplateOptions,
          exportQuestionnaire: (version: string) => this.saveToFile(version)
        },
        width: '80vw', height: '80vh'
      }
    );
  }

  /**
   * Format a LOINC form search result for the autocomplete control.
   * @param acResult - Search result containing the form's id and title.
   * @returns Form identifier and title separated by a colon.
   */
  formatter(acResult: any) {
    return acResult.id + ': ' + acResult.title;
  }

  /**
   * Download the questionnaire as a JSON file in the requested FHIR version after
   * reviewing restriction issues and compatibility warnings. Canceling a warning or
   * encountering a conversion error stops the download.
   * @param exportVersion - One of the defined version types: 'STU3' || 'R4' || 'R5'.
   *   'R5' is assumed if not specified.
   */
  async saveToFile(exportVersion = 'R5') {
    if(!await this.confirmContainedResourceExport(exportVersion)) {
      return;
    }
    const currentQuestionnaire = Util.convertToQuestionnaireJSON(this.formValue);
    if (!await this.confirmRestrictionConflicts(currentQuestionnaire)) return;
    const exportQuestionnaire = await this.resolveSubjectTypeExportQuestionnaire(currentQuestionnaire, exportVersion);
    if(!exportQuestionnaire) {
      return;
    }
    let questionnaire: fhir.Questionnaire;
    try {
      questionnaire = this.formService.convertFromR5(exportQuestionnaire, exportVersion);
    }
    catch(error) {
      this.showError(error);
      return;
    }
    const content = this.toString(questionnaire);
    const blob = new Blob([content], {type: 'application/json;charset=utf-8'});
    const formName = questionnaire.title;
    const formShortName = questionnaire.name;
    const exportFileName = formShortName ?
      formShortName.replace(/\s/g, '-') :
      (formName ? formName.replace(/\s/g, '-') : 'form');

    // Use hidden anchor to do file download.
    // const downloadLink: HTMLAnchorElement = document.createElement('a');
    const downloadLink = document.getElementById('exportAnchor');
    const urlFactory = (URL || webkitURL);
    if(this.objectUrl != null) {
      // First release any resources on existing object url
      urlFactory.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.objectUrl = urlFactory.createObjectURL(blob);
    downloadLink.setAttribute('href', this.objectUrl);
    downloadLink.setAttribute('download', exportFileName + '.'+exportVersion+'.json');
    // Avoid using downloadLink.click(), which will display down content in the browser.
    downloadLink.dispatchEvent(new MouseEvent('click'));
  }

  /**
   * Search for LOINC forms using debounced, distinct autocomplete input.
   * @param term$ - Observable emitting the user's search text.
   * @returns Observable emitting matching LOINC form lists; terms shorter than two characters emit no results.
   */
  acSearch = (term$: Observable<string>): Observable<AutoCompleteResult []> => {
    return term$.pipe(
      debounceTime(200),
      distinctUntilChanged(),
      switchMap((term) => term.length < 2 ? [] : this.dataSrv.searchLoincForms(term)));
  }

  /**
   * Load a LOINC form by its number, confirming replacement of the current questionnaire when needed.
   * @param LOINCNumber - LOINC number of the form to fetch; an empty value loads the default questionnaire.
   */
  getLoincForm(LOINCNumber: string) {
    const func = () => {
      if (!LOINCNumber) {
        this.setQuestionnaire(Util.createDefaultForm());
      } else {
        this.dataSrv.getLoincFormData(LOINCNumber).subscribe((data) => {
          this.setQuestionnaire(data);
          this.acResult = null;
        });
      }
    };

    if(this.questionnaire) {
      this.warnFormLoading((load) => {
        if(load) {
          func();
        }
        this.acResult = null;
        this.changeDetector.markForCheck();
      }, () => {
        this.acResult = null;
        this.changeDetector.markForCheck();
      });
    }
    else {
      func();
    }
  }

  /**
   * Choose the question editor button label based on whether the questionnaire has items.
   * @returns "Edit questions" when items exist, or "Create questions" otherwise.
   */
  createButtonLabel(): string {
    let ret = 'Create questions';
    if(this.questionnaire && this.questionnaire.item && this.questionnaire.item.length > 0) {
      ret = 'Edit questions'
    }
    return ret;
  }


  /**
   * Handle Close by completing the host session or returning to the home page with autosaved work available.
   */
  async close() {
    if(this.openerUrl) {
      await this.closeHostSession(false);
    }
    else {
      this.setStep('home');
      if(!this.isDefaultForm()) {
        this.startOption = 'from_autosave';
      }
    }
  }

  /**
   * Cancel event handler.
   *
   * The Cancel button is visible when using window.open() API.
   */
  cancel() {
    if(this.openerUrl) {
      this.modalService.open(this.cancelDlg).result.then((result) => {
        if(result) {
          this.closeHostSession(true);
        }
      });
    }
  }

  /**
   * Import FHIR server menu handler.
   */
  async importFromFHIRServer() {
    await this.modalService.open(FhirServersDlgComponent, {size: 'lg'}).result.then((result) => {
      if(result) { // Server picked, invoke search dialog.
        this.modalService.open(FhirSearchDlgComponent, {size: 'lg', scrollable: true}).result.then((selected) => {
          if(selected !== false) { // Questionnaire picked, get the item from the server.
            this.warnFormLoading((load: boolean) => {
              if(load) {
                this.fhirService.read(selected).subscribe((resp)=>{
                  this.setQuestionnaire(resp);
                });
              }
            });
          }
        });
      }
    }, (reason) => {
      console.error(reason);
    });
  }

  /**
   * Open server selection and questionnaire search dialogs, then fetch the chosen questionnaire.
   * @returns Observable emitting the fetched questionnaire, or null when a selection returns false.
   *   Dismissing either dialog rejects its promise and errors the observable.
   */
  fetchFormFromFHIRServer$(): Observable<any> {
    return from(this.modalService.open(FhirServersDlgComponent, {size: 'lg'}).result)
      .pipe(switchMap((result) => {
        if(result) {
          return from(this.modalService.open(FhirSearchDlgComponent, {size: 'lg', scrollable: true}).result);
        }
        else {
          return of(false);
        }
      }), switchMap((selected) => {
        if(selected !== false) {
          return this.fhirService.read(selected);
        }
        else {
          return of(null);
        }
      }));
  }


  /**
   * Create or update a Questionnaire on a FHIR server after reviewing restriction issues,
   * resolving subjectType compatibility, and confirming contained-resource compatibility.
   * @param type - CREATE to choose a server and create a resource, or UPDATE to update on the current server.
   */
  async exportToServer(type: ExportType) {
    if (this.exportingToServer) return;
    this.exportingToServer = true;
    try {
      let server = this.fhirService.getFhirServer();
      if (type === 'CREATE') {
        const picker = this.modalService.open(FhirServersDlgComponent, {size: 'lg'});
        picker.componentInstance.applySelection = false;
        const selected: FHIRServer | false = await picker.result.catch(() => false);
        if (!selected) return;
        server = selected;
      }
      const questionnaire = Util.convertToQuestionnaireJSON(this.formValue);
      if (!await this.confirmRestrictionConflicts(questionnaire)) return;
      const invalidTypes = this.subjectTypeService.getInvalidSubjectTypesForVersion(questionnaire, server.version);
      const choice = invalidTypes.length ? await this.confirmSubjectTypeExport(server.version, invalidTypes) : 'export';
      if (choice === 'cancel') return;

      // A pending import can change contained resources during any of the warnings.
      if (!await this.confirmContainedResourceExport(server.version)) return;
      const currentQuestionnaire = Util.convertToQuestionnaireJSON(this.formValue);
      const exportQuestionnaire = choice === 'drop'
        ? this.subjectTypeService.removeInvalidSubjectTypesForVersion(currentQuestionnaire, server.version)
        : currentQuestionnaire;
      await this.saveQuestionnaireToServer(type, exportQuestionnaire, server);
    }
    finally {
      this.exportingToServer = false;
    }
  }

  /**
   * Validate restrictions throughout the questionnaire and ask whether export should
   * continue when invalid or conflicting restrictions are found, even in unopened questions.
   * @param questionnaire - Questionnaire whose restrictions are checked before export.
   * @param hostSave - Pending Save & Close that owns this warning, when applicable.
   * @returns Promise resolving to true when no issues are found or the user chooses to export anyway,
   *   or false when the user cancels or dismisses the warning. Resolves after the warning is hidden.
   */
  async confirmRestrictionConflicts(questionnaire: fhir.Questionnaire, hostSave?: HostSave): Promise<boolean> {
    const conflicts = this.restrictionValidationService.findAllInQuestionnaire(questionnaire);
    if (!conflicts.length) return true;
    const modal = this.modalService.open(RestrictionConflictDlgComponent, {
      size: 'lg', scrollable: true, backdrop: 'static', ariaLabelledBy: 'restrictionConflictTitle'
    });
    modal.componentInstance.conflicts = conflicts;
    if(hostSave) hostSave.warning = modal;
    // Finish removing the modal before continuing the export.
    const hidden = firstValueFrom(modal.hidden);
    const proceed = await modal.result.catch(() => false);
    if(hostSave) hostSave.warning = undefined;
    await hidden;
    return proceed === true;
  }

  /**
   * Ask whether export should continue when contained-resource versions may not match the target,
   * or when contained Binary content is incompatible with the target.
   *
   * @param version - Target FHIR export version.
   * @param hostSave - Pending Save & Close that owns this warning, when applicable. STU3
   *   Binaries without content are then not included, because notifyWindowOpener() reports them as an error.
   * @returns Promise<boolean> - Resolves to true when no warning is needed or the user chooses to export anyway,
   *   false when the user cancels the export.
   */
  async confirmContainedResourceExport(version: string, hostSave?: HostSave): Promise<boolean> {
    const getWarning = () => {
      const records: ContainedResourceVersionRecord[] =
        this.containedResourceService.getVersionRecords(this.formValue);
      const contained = this.formValue?.contained;
      return [
        this.containedResourceService.getCompatibilityWarning(records, version),
        this.containedResourceService.getBinaryCompatibilityWarning(contained, version, !hostSave)
      ].filter(Boolean).join('<hr>');
    };
    let warning = getWarning();
    while (warning) {
      const modalRef = this.modalService.open(MessageDlgComponent, {scrollable: true, size: 'lg'});
      if(hostSave) hostSave.warning = modalRef;
      modalRef.componentInstance.options = {
        title: 'Contained resource compatibility',
        type: MessageType.WARNING,
        message: warning + '<p>Do you want to export anyway?</p>',
        buttons: [
          {label: 'Cancel', value: 'cancel'},
          {label: 'Export anyway', value: 'export'}
        ]
      };
      const proceed = await modalRef.result.catch(() => 'cancel');
      if(hostSave) hostSave.warning = undefined;
      if (proceed !== 'export' || (hostSave && this.pendingHostSave !== hostSave)) return false;

      const currentWarning = getWarning();
      if (currentWarning === warning) return true;
      warning = currentWarning;
    }
    return true;
  }

  /**
   * Resolve imported subjectType values that are incompatible with the target FHIR version.
   * @param questionnaire - Imported questionnaire converted to internal R5.
   * @param version - Target FHIR version to validate subjectType values against.
   * @returns Questionnaire to load, or null when the user cancels the import.
   */
  async resolveSubjectTypeImportQuestionnaire(questionnaire: fhir.Questionnaire, version: string): Promise<fhir.Questionnaire | null> {
    return this.subjectTypeService.resolveSubjectTypeQuestionnaire(
      questionnaire,
      version,
      (invalidTypes) => this.confirmSubjectTypeImport(version, invalidTypes)
    );
  }

  /**
   * Ask how to handle imported subjectType values that are invalid for the target FHIR version.
   * @param version - Target FHIR version.
   * @param invalidTypes - subjectType values invalid for the target version.
   * @returns Promise resolving to keep or drop incompatible types, or cancel when the dialog is canceled or dismissed.
   */
  async confirmSubjectTypeImport(version: string, invalidTypes: string[]): Promise<SubjectTypeImportChoice> {
    const modalRef = this.modalService.open(MessageDlgComponent, {scrollable: true, size: 'lg'});
    modalRef.componentInstance.options = {
      title: SUBJECT_TYPE_COMPATIBILITY_DIALOG.title,
      type: MessageType.WARNING,
      message: SUBJECT_TYPE_COMPATIBILITY_DIALOG.importMessage(
        version,
        this.subjectTypeService.formatSubjectTypeList(invalidTypes)
      ),
      buttons: [
        {label: 'Cancel', value: 'cancel'},
        {label: 'Keep and continue', value: 'keep'},
        {label: 'Remove incompatible types', value: 'drop'}
      ]
    };
    return modalRef.result.catch(() => 'cancel');
  }

  /**
   * Resolve export subjectType values that are incompatible with the target FHIR version.
   * @param questionnaire - Questionnaire being exported.
   * @param version - Target FHIR version to validate subjectType values against.
   * @returns Questionnaire to export, or null when the user cancels the export.
   */
  async resolveSubjectTypeExportQuestionnaire(questionnaire: fhir.Questionnaire, version: string): Promise<fhir.Questionnaire | null> {
    return this.subjectTypeService.resolveSubjectTypeQuestionnaire(
      questionnaire,
      version,
      (invalidTypes) => this.confirmSubjectTypeExport(version, invalidTypes)
    );
  }

  /**
   * Ask how to handle subjectType values that are invalid for the export FHIR version.
   * @param version - Target export FHIR version.
   * @param invalidTypes - subjectType values invalid for the target version.
   * @returns Promise resolving to export with incompatible types, drop them, or cancel when canceled or dismissed.
   */
  async confirmSubjectTypeExport(version: string, invalidTypes: string[]): Promise<SubjectTypeExportChoice> {
    const modalRef = this.modalService.open(MessageDlgComponent, {scrollable: true, size: 'lg'});
    modalRef.componentInstance.options = {
      title: SUBJECT_TYPE_COMPATIBILITY_DIALOG.title,
      type: MessageType.WARNING,
      message: SUBJECT_TYPE_COMPATIBILITY_DIALOG.exportMessage(
        version,
        this.subjectTypeService.formatSubjectTypeList(invalidTypes)
      ),
      buttons: [
        {label: 'Cancel', value: 'cancel'},
        {label: 'Export anyway', value: 'export'},
        {label: 'Remove incompatible types and export', value: 'drop'}
      ]
    };
    return modalRef.result.catch(() => 'cancel');
  }

  /**
   * Save to the selected server and show the result or timeout in the same dialog.
   * @param type - Whether to create or update the resource.
   * @param questionnaire - The prepared questionnaire to send.
   * @param server - Destination chosen for this request.
   */
  private async saveQuestionnaireToServer(type: ExportType, questionnaire: fhir.Questionnaire, server: FHIRServer) {
    const modalRef = this.modalService.open(FhirExportDlgComponent, {
      size: 'lg', scrollable: true, ariaLabelledBy: 'replyTitle',
      beforeDismiss: () => !dialog.saving
    });
    const dialog: FhirExportDlgComponent = modalRef.componentInstance;
    const controller = new AbortController();
    try {
      const options = {server, signal: controller.signal};
      const request = type === 'CREATE'
        ? this.fhirService.create(questionnaire, null, options)
        : this.fhirService.update(questionnaire, null, options);
      const response = await firstValueFrom(request.pipe(timeout(FHIR_SAVE_TIMEOUT_SECONDS * 1000)));
      const fields = this.getServerAssignedFields(response as fhir.Questionnaire);
      if (type === 'CREATE' && this.fhirService.getFhirServer() !== server) {
        this.fhirService.setFhirServer(server);
      }
      this.setFieldsAndInvokeChangeDetection(fields);
      dialog.serverResponse = response;
    }
    catch (error) {
      console.error(error);
      if (error instanceof TimeoutError) {
        controller.abort();
        dialog.error = `The FHIR server did not respond within ${FHIR_SAVE_TIMEOUT_SECONDS} seconds. `
          + 'The save may have completed on the server. Check before retrying.';
      } else {
        dialog.error = error?.message || String(error);
      }
    }
    finally {
      dialog.finishSaving();
    }
  }

  /**
   * Extract fields assigned by the FHIR server after create/update.
   *
   * @param response - Questionnaire returned by the FHIR server after a create or update operation.
   * @returns Returned id and merged metadata, preserving existing metadata and applying server-assigned values.
   */
  getServerAssignedFields(response: fhir.Questionnaire): Partial<fhir.Questionnaire> {
    const fields: Partial<fhir.Questionnaire> = {};

    if(response.id) {
      fields.id = response.id;
    }

    const meta = {
      ...(this.questionnaire?.meta || {})
    };

    if(response.meta?.versionId) {
      meta.versionId = response.meta.versionId;
    }

    if(response.meta?.lastUpdated) {
      meta.lastUpdated = response.meta.lastUpdated;
    }

    if(response.meta?.source) {
      meta.source = response.meta.source;
    }

    if(Object.keys(meta).length > 0) {
      fields.meta = meta;
    }

    return fields;
  }


  /**
   * Transform questionnaire model to FHIR compliant questionnaire in string format.
   *
   * The questionnaire, although mostly a FHIR questionnaire object, has some internal fields for processing.
   * Get a fully compliant FHIR questionnaire in string format.
   *
   * @param questionnaire - Questionnaire model to serialize, which may contain internal editing fields.
   * @returns Formatted questionnaire JSON with internal editing fields removed.
   */
  toString(questionnaire: fhir.Questionnaire): string {
    return this.appJsonPipe.transform(questionnaire);
  }

  /**
   * Confirm replacement of an existing form, or proceed immediately when the current form is the default.
   * @param loadFn - Callback receiving the dialog's load decision, or true when no warning is needed.
   * @param cancelFn - Optional callback receiving the dismissal reason when the warning is canceled or dismissed.
   */
  warnFormLoading(loadFn, cancelFn?) {
    if(Util.isDefaultForm(this.questionnaire)) {
      loadFn(true);
    }
    else {
      this.modalService.open(this.warnFormLoadingDlg, {size: 'lg', scrollable: true}).result.then((result) => {
        loadFn(result);
      }, (reason) => {
        if(cancelFn) {
          cancelFn(reason);
        }
      });
    }
  }

  /**
   * Compare the autosaved questionnaire with the default form after normalizing optional item and profile fields.
   * @returns True when the normalized autosaved questionnaire matches the default form.
   */
  isDefaultForm(): boolean {
    const storedQ = this.formService.autoLoadForm();
    if(storedQ) {
      storedQ.item = storedQ.item || [];
      storedQ.meta = storedQ.meta || {};
      storedQ.meta.profile = storedQ.meta.profile || [Util.R5_PROFILE_URL];
    }
    return Util.isDefaultForm(storedQ);
  }

  /**
   * Build the title button's accessible label with instructions for opening the form-level attribute editor.
   * @param title - Questionnaire title; an empty value uses the "Untitled Form" label and a prompt to enter a title.
   * @returns Accessible label containing the title or its fallback and navigation instructions.
   */
  getTitleAriaLabel(title: string): string {
    return (title) ?
      `${title} button. Click here to go to the Form-level attribute page.` :
      `Untitled Form. The questionnaire title is empty. Click here to return to the Form-level attribute page and enter the title.`;
  }
}
