import { BrowserModule } from '@angular/platform-browser';
import {ApplicationRef, CUSTOM_ELEMENTS_SCHEMA, DoBootstrap, NgModule, inject, provideAppInitializer} from '@angular/core';
import { SchemaFormModule, WidgetRegistry } from '@lhncbc/ngx-schema-form';
import { ExpressionEditorModule, ENVIRONMENT_TOKEN } from '@lhncbc/expression-editor/ngx-expression-editor';
import { Util } from "./lib/util";
import { AutosaveStorageService } from './services/autosave-storage.service';

import { AppComponent } from './app.component';
import {FormsModule, ReactiveFormsModule} from '@angular/forms';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { LayoutModule } from '@angular/cdk/layout';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { ItemComponent, ConfirmDlgComponent } from './item/item.component';
import { MatButtonModule } from '@angular/material/button';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatCardModule} from '@angular/material/card';
import { MatDialogModule } from '@angular/material/dialog';
import { MatExpansionModule} from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatRadioModule } from '@angular/material/radio';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatStepperModule } from '@angular/material/stepper';
import { MatTabsModule} from '@angular/material/tabs';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { NgxSchemaFormComponent } from './ngx-schema-form/ngx-schema-form.component';
import { TreeModule } from '@bugsplat/angular-tree-component';
import { GridComponent } from './lib/widgets/grid.component/grid.component';
import { TableComponent } from './lib/widgets/table/table.component';
import { LformsWidgetRegistry} from './lib/lforms-widget-registry';
import { StringComponent } from './lib/widgets/string/string.component';
import { SelectComponent } from './lib/widgets/select/select.component';
import { CheckboxComponent } from './lib/widgets/checkbox.component/checkbox.component';
import { IntegerComponent } from './lib/widgets/integer/integer.component';
import { FontAwesomeModule} from '@fortawesome/angular-fontawesome';
import { AppFormElementComponent } from './lib/widgets/form-element/form-element.component';
import { TitleComponent } from './lib/widgets/title/title.component';
import { ElementChooserComponent } from './lib/widgets/element-chooser/element-chooser.component';
import { AutoCompleteComponent } from './lib/widgets/auto-complete/auto-complete.component';
import { HeaderComponent } from './header/header.component';
import { FooterComponent } from './footer/footer.component';
import {MatSelectModule} from '@angular/material/select';
import { EnableWhenSourceComponent } from './lib/widgets/enable-when-source/enable-when-source.component';
import { EnableOperatorComponent } from './lib/widgets/enable-operator/enable-operator.component';
import { LeftLabelFormGroupComponent } from './lib/widgets/left-label-form-group/left-label-form-group.component';
import { LfbControlWidgetComponent } from './lib/widgets/lfb-control-widget/lfb-control-widget.component';
import { LfbArrayWidgetComponent } from './lib/widgets/lfb-array-widget/lfb-array-widget.component';
import { SideLabelCheckboxComponent } from './lib/widgets/side-label-checkbox/side-label-checkbox.component';
import { EnablewhenAnswerCodingComponent } from './lib/widgets/enablewhen-answer-coding/enablewhen-answer-coding.component';
import { AppJsonPipe } from './lib/pipes/app-json.pipe';
import { BasePageComponent } from './base-page/base-page.component';
import { FormFieldsComponent } from './form-fields/form-fields.component';
import { LabelRadioComponent } from './lib/widgets/label-radio/label-radio.component';
import { RowLayoutComponent } from './lib/widgets/row-layout/row-layout.component';
import { BooleanControlledComponent } from './lib/widgets/boolean-controlled/boolean-controlled.component';
import { EnableBehaviorComponent } from './lib/widgets/enable-behavior/enable-behavior.component';
import { MessageDlgComponent } from './lib/widgets/message-dlg/message-dlg.component';
import { FhirServersDlgComponent } from './lib/widgets/fhir-servers-dlg/fhir-servers-dlg.component';
import { UserSpecifiedServerDlgComponent } from './lib/widgets/user-specified-server-dlg/user-specified-server-dlg.component';
import { FhirSearchDlgComponent } from './lib/widgets/fhir-search-dlg/fhir-search-dlg.component'
import { BooleanRadioComponent } from './lib/widgets/boolean-radio/boolean-radio.component';
import { UnitsComponent } from './lib/widgets/units/units.component';
import { UnitsDisplayComponent } from './lib/widgets/units-display/units-display.component';
import { AnswerOptionComponent } from './lib/widgets/answer-option/answer-option.component';
import { SfFormWrapperComponent } from './sf-form-wrapper/sf-form-wrapper.component';
import { PreviewDlgComponent } from './lib/widgets/preview-dlg/preview-dlg.component';
import { FhirExportDlgComponent } from './lib/widgets/fhir-export-dlg/fhir-export-dlg.component';
import { LoincNoticeComponent } from './lib/widgets/loinc-notice/loinc-notice.component';
import { StringWithCssComponent } from './lib/widgets/string-with-css/string-with-css.component';
import { RestrictionsComponent } from './lib/widgets/restrictions/restrictions.component';
import { RestrictionsOperatorComponent } from './lib/widgets/restrictions-operator/restrictions-operator.component';
import { RestrictionsValueComponent } from './lib/widgets/restrictions-value/restrictions-value.component';
import { ObservationLinkPeriodComponent } from './lib/widgets/observation-link-period/observation-link-period.component';
import { LfbDisableControlDirective } from './lib/directives/lfb-disable-control.directive';
import { LfbSpinnerComponent } from './lib/widgets/lfb-spinner/lfb-spinner.component';
import { EnableWhenComponent } from './lib/widgets/enable-when/enable-when.component';
import { QuantityUnitComponent } from './lib/widgets/quantity-unit/quantity-unit.component';
import { EwValidateDirective } from './lib/directives/ew-validate.directive';
import {NodeDialogComponent} from './item/node-dialog.component';
import {AddLoincItemDialogComponent} from './item/add-loinc-item-dialog.component';
import { NumberComponent } from './lib/widgets/number/number.component';
import { IntegerDirective } from './lib/directives/integer.directive';
import { PositiveIntegerComponent } from './lib/widgets/positive-integer/positive-integer.component';
import { AnswerOptionMethodsComponent } from './lib/widgets/answer-option-methods/answer-option-methods.component';
import { ObservationExtractComponent } from './lib/widgets/observation-extract/observation-extract.component';
import { TemplateExtractComponent } from './lib/widgets/template-extract/template-extract.component';
import { AnswerValueSetComponent } from './lib/widgets/answer-value-set/answer-value-set.component';
import { ItemControlComponent } from './lib/widgets/item-control/item-control.component';
import { DateComponent } from './lib/widgets/date/date.component';
import { DateRangeComponent } from './lib/widgets/date-range/date-range.component';
import { TextAreaComponent } from './lib/widgets/textarea/textarea.component';
import {DatetimeComponent} from './lib/widgets/datetime/datetime.component';
import {InstantComponent} from './lib/widgets/instant/instant.component';
import {LabelComponent} from './lib/widgets/label/label.component';
import { EditableLinkIdComponent } from './lib/widgets/editable-link-id/editable-link-id.component';
import {CdkCopyToClipboard} from "@angular/cdk/clipboard";
import {CodemirrorModule} from "@ctrl/ngx-codemirror";
import {HelpTextComponent} from "./lib/widgets/help-text/help-text.component";
import { ValueMethodComponent } from './lib/widgets/value-method/value-method.component';
import { PickAnswerComponent } from './lib/widgets/pick-answer/pick-answer.component';
import { AnswerExpressionComponent } from './lib/widgets/expression-editor/answer-expression/answer-expression.component';
import { ExpressionEditorDlgComponent } from './lib/widgets/expression-editor-dlg/expression-editor-dlg.component';

import { VariableComponent } from './lib/widgets/variable/variable.component';
import { InitialNumberDirective } from './lib/directives/initial-number.directive';
import { InitialNumberComponent } from './lib/widgets/initial-number/initial-number.component';
import { EntryFormatComponent } from './lib/widgets/entry-format/entry-format.component';
import { QuestionnaireHiddenComponent } from './lib/widgets/questionnaire-hidden/questionnaire-hidden.component';
import { AnswerValueSetCodingDisplayComponent } from './lib/widgets/answer-value-set-coding-display/answer-value-set-coding-display.component';
import { CodingSystemComponent } from './lib/widgets/coding-system/coding-system.component';
import { CodingDisplayComponent } from './lib/widgets/coding-display/coding-display.component';
import { EnableWhenMethodComponent } from './lib/widgets/enable-when-method/enable-when-method.component';
import { MetaProfileComponent } from './lib/widgets/meta-profile/meta-profile.component';
import { UnsignedIntegerComponent } from './lib/widgets/unsigned-integer/unsigned-integer.component';
import { InitialComponent } from './lib/widgets/initial/initial.component';
import { ExtensionPrimitiveComponent } from './lib/widgets/extension-primitive/extension-primitive.component';
import { environment } from '../environments/environment';
import {IsDisabledPipe} from "./lib/pipes/is-disabled.pipe";
import {registerPlaceholderArrayProperty} from './lib/placeholder-array-property';

// Keep null placeholders of repeating primitive elements in the form models. This replaces
// the global array and object property factories of ngx-schema-form for every form; Karma
// specs that create forms without importing this module get the stock properties.
registerPlaceholderArrayProperty();

@NgModule({
  imports: [
    AppComponent,
    NodeDialogComponent,
    AddLoincItemDialogComponent,
    ItemComponent,
    BasePageComponent,
    HeaderComponent,
    FooterComponent,
    FormFieldsComponent,
    ConfirmDlgComponent,
    SelectComponent,
    RestrictionsOperatorComponent,
    AnswerValueSetComponent,
    NgxSchemaFormComponent,
    TextAreaComponent,
    EditableLinkIdComponent,
    StringWithCssComponent,
    ObservationLinkPeriodComponent,
    NumberComponent,
    InitialNumberComponent,
    UnitsDisplayComponent,
    QuantityUnitComponent,
    BooleanRadioComponent,
    SideLabelCheckboxComponent,
    CheckboxComponent,
    ValueMethodComponent,
    TableComponent,
    UnitsComponent,
    AnswerOptionComponent,
    MetaProfileComponent,
    GridComponent,
    RowLayoutComponent,
    LeftLabelFormGroupComponent,
    LfbArrayWidgetComponent,
    LoincNoticeComponent,
    ExpressionEditorDlgComponent,
    AnswerExpressionComponent,
    EnableBehaviorComponent,
    MessageDlgComponent,
    FhirServersDlgComponent,
    UserSpecifiedServerDlgComponent,
    FhirExportDlgComponent,
    AppFormElementComponent,
    AppJsonPipe,
    BooleanControlledComponent,
    BrowserModule,
    DateComponent,
    DatetimeComponent,
    DateRangeComponent,
    InstantComponent,
    InitialComponent,
    ElementChooserComponent,
    EnableWhenComponent,
    EwValidateDirective,
    FormsModule,
    FontAwesomeModule,
    InitialNumberDirective,
    IntegerComponent,
    IntegerDirective,
    LayoutModule,
    CodingSystemComponent,
    LfbDisableControlDirective,
    LfbSpinnerComponent,
    MatButtonModule,
    MatCardModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatListModule,
    MatMenuModule,
    MatRadioModule,
    MatSidenavModule,
    MatStepperModule,
    MatTabsModule,
    MatToolbarModule,
    MatTooltipModule,
    NgbModule,
    ObservationExtractComponent,
    TemplateExtractComponent,
    PositiveIntegerComponent,
    UnsignedIntegerComponent,
    PreviewDlgComponent,
    RestrictionsComponent,
    RestrictionsValueComponent,
    SchemaFormModule.forRoot(),
    StringComponent,
    TitleComponent,
    TreeModule,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatSelectModule,
    MatDialogModule,
    AutoCompleteComponent,
    LabelComponent,
    CdkCopyToClipboard,
    CodemirrorModule,
    ExpressionEditorModule,
    IsDisabledPipe,
    EnableWhenMethodComponent,
    AnswerOptionMethodsComponent,
    AnswerValueSetCodingDisplayComponent,
    CodingDisplayComponent,
    EnableOperatorComponent,
    EnablewhenAnswerCodingComponent,
    EnableWhenSourceComponent,
    EntryFormatComponent,
    ExtensionPrimitiveComponent,
    HelpTextComponent,
    ItemControlComponent,
    LabelRadioComponent,
    PickAnswerComponent,
    QuestionnaireHiddenComponent,
    SfFormWrapperComponent,
    VariableComponent,
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  providers: [
    // Keep Material dialogs in the document's stacking order with ng-bootstrap modals and autocomplete lists.
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    { provide: WidgetRegistry, useClass: LformsWidgetRegistry },
    { provide: ENVIRONMENT_TOKEN, useValue: environment },
    AppJsonPipe,
    provideHttpClient(withXhr()),
    // Load the autosaved form before any component reads it.
    provideAppInitializer(() => inject(AutosaveStorageService).init())
  ],
})
export class AppModule implements DoBootstrap {
  ngDoBootstrap(appRef: ApplicationRef) {
    // bootstrap AppComponent ourselves
    appRef.bootstrap(AppComponent);
    if (window.navigator.webdriver) {
      // and save the application reference!
      // @ts-ignore
      window.appRef = appRef;
      window["basePageComponent"] = (<AppComponent>(
        appRef.components[0].instance
      )).basePageComponent;
      window["fbUtil"] = Util;
    }
  }
}
