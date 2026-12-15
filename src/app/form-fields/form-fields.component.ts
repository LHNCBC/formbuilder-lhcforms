/**
 * Handles editing of form level fields.
 */
import { AsyncPipe } from '@angular/common';
import {
  Component,
  Input,
  Output,
  EventEmitter, OnChanges, AfterViewInit, SimpleChanges, ViewChild, inject
} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FetchService} from '../services/fetch.service';
import {AutoCompleteResult} from '../lib/widgets/auto-complete/auto-complete.component';
import {LfbSpinnerComponent} from "../lib/widgets/lfb-spinner/lfb-spinner.component";
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {FormService} from '../services/form.service';
import fhir from 'fhir/r4';
import {GuidingStep, Util} from '../lib/util';
import {PropertyGroup, ArrayProperty, FormComponent, SchemaFormModule} from '@lhncbc/ngx-schema-form';
import {ExtensionsService} from '../services/extensions.service';
import { TableService } from '../services/table.service';
import {ContainedResourceService} from '../services/contained-resource.service';
import {BehaviorSubject} from "rxjs";

/**
 * Use provider factory to inject extensions service for form level fields. There is one extensionsService provided in root of the
 * application and is injected into form service (which is also provided in root). This service instance is used for form level fields.
 * For item level fields, each questionnaire item will have their own extensions service.
 *
 * @param formService - Dependency from which the root extensionsService instance is accessed.
 */
function configExtensionsServiceFactory(formService: FormService): ExtensionsService {
  // console.log(`form-fields.component: configExtensionsServiceFactory(): returning ${formService.formLevelExtensionService._id}`);
  return formService.formLevelExtensionService;
}
@Component({
  imports: [SchemaFormModule, LfbSpinnerComponent, AsyncPipe],
  selector: 'lfb-form-fields',
  template: `
    <div class="card-body content">
      <div>
        <h4 class="ms-2">Form level attributes</h4>
        <p class="ms-4">Enter basic information about the form.</p>
        <hr/>
        <div class="container">
          <sf-form #ngxForm [schema]="qlSchema"
                   [model]="questionnaire"
                   (onChange)="valueChanged($event)"
                   (modelReset)="onFormFieldsLoaded($event)"
                   [validators]="validators"
          ></sf-form>
        </div>
        <hr/>
        <div class="btn-toolbar" role="toolbar" aria-label="Toolbar with button groups">
            <button type="button" class="btn btn-sm btn-primary mt-4 me-2 ms-auto" (click)="goToItemEditor()">{{ questionsButtonLabel }}</button>
        </div>
      </div>
    </div>
    <lfb-spinner [show]="spinner$ | async"></lfb-spinner>
  `,
  providers: [
    {
      provide: ExtensionsService,
      useFactory: configExtensionsServiceFactory,
      deps: [FormService]
    },
    TableService
  ],
  styles: [`
    .content {
      padding: 0.5rem;
    }
  `]
})
export class FormFieldsComponent implements OnChanges, AfterViewInit {

  @ViewChild('ngxForm', {static: false, read: FormComponent}) ngxForm!: FormComponent;
  @Input()
  questionsButtonLabel = 'Create questions';
  @Input()
  questionnaire: fhir.Questionnaire;
  qlSchema: any = {properties: {}}; // Combines questionnaire schema with layout schema.
  notHidden = true;
  acResult: AutoCompleteResult = null;
  spinner$ = new BehaviorSubject<boolean>(false);
  objectUrl: any;

  /**
   * Use validators to set up extensions service.
   */
  validators = {
    '/extension': (value, arrayProperty: ArrayProperty, rootProperty: PropertyGroup) => {
      const formPropertyChanged = arrayProperty !== this.extensionsService.extensionsProp;
      if(formPropertyChanged) {
        this.extensionsService.setExtensions(arrayProperty);
      }
      return null;
    },
    '/date': Util.dateTimeValidator.bind(this),
    '/approvalDate': Util.dateValidator.bind(this),
    '/lastReviewDate': Util.dateValidator.bind(this)
  };

  @Output()
  questionnaireChange = new EventEmitter<fhir.Questionnaire>();
  loading = false;
  formValue: fhir.Questionnaire;
  formService: FormService = inject(FormService);
  extensionsService: ExtensionsService = inject(ExtensionsService);
  http = inject(HttpClient);
  dataSrv = inject(FetchService);
  modal = inject(NgbModal);
  containedResourceService = inject(ContainedResourceService);

  constructor() {
    this.qlSchema = this.formService.getFormLevelSchema();
  }

  ngAfterViewInit() {
    this.adjustRootFormProperty();
  }

  ngOnChanges(changes: SimpleChanges) {
    if(changes.questionnaire) {
      this.loading = true;
      this.spinner$.next(true);
    }
  }

  adjustRootFormProperty(): boolean {
    let ret = false;
    const rootProperty = this.ngxForm?.rootProperty;
    const codeProperty = rootProperty?.searchProperty('/code');
    const codeYesNoProperty = rootProperty?.searchProperty('/__$codeYesNo');
    // Emit the value after any adjustments.
    // searchProperty() can return undefined during some load paths, so guard both
    // properties before reading/setting values.
    // Set '__$codeYesNo' to true when 'code' is present. The default is false.
    if(!Util.isEmpty(codeProperty?.value) && codeYesNoProperty) {
      // Loading is done. Change of value should emit the value in valueChanged().
      codeYesNoProperty.setValue(true, false);
      ret = true;
    }
    return ret;
  }

  /**
   * Record the loaded form-level model and emit it unless a root property adjustment
   * will trigger another change event.
   * @param event - ngx-schema-form modelReset event containing the form-level value.
   */
  onFormFieldsLoaded(event) {
    this.loading = false;
    this.formValue = event.value;
    if(!this.adjustRootFormProperty()) {
      this.questionnaireChange.emit(this.toQuestionnaireJSON(event.value));
    }
    this.spinner$.next(false);
  }
  /**
   * Send message to base page to switch the view.
   */
  setGuidingStep(step: GuidingStep) {
    this.formService.setGuidingStep(step);
    this.formService.autoSave('state', step); // Record change of state.
  }

  /**
   * Emit the change event.
   * @param event - ngx-schema-form onChange event containing the form-level value.
   */
  valueChanged(event) {
    if(!this.loading) {
      this.questionnaireChange.emit(this.toQuestionnaireJSON(event.value));
    }
  }

  /**
   * Convert the form-level model to Questionnaire JSON while keeping inactive restrictions
   * and contained-resource version provenance. The emitted value replaces the live
   * Questionnaire, which still needs these for editing, preview, export warnings, and autosave.
   * @param value - Form-level model emitted by ngx-schema-form.
   * @returns Questionnaire editor state with contained-resource provenance restored.
   */
  private toQuestionnaireJSON(value: fhir.Questionnaire): fhir.Questionnaire {
    const versionRecords = this.containedResourceService.getVersionRecords(value);
    const questionnaire = Util.convertToQuestionnaireJSON(value, true) as fhir.Questionnaire;
    this.containedResourceService.applyVersionRecords(questionnaire, versionRecords);
    return questionnaire;
  }


  /**
   * Json formatting
   * @param json - JSON object
   */
  stringify(json): string {
    return JSON.stringify(json, null, 2);
  }


  /**
   * Button handler for edit questions
   */
  goToItemEditor(): void {
    this.setGuidingStep('item-editor');
  }
}
