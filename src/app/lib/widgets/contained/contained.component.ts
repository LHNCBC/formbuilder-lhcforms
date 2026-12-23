import { AfterViewInit, Component, DoCheck, inject, OnInit } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { TableAddMenuItem, TableComponent } from '../table/table.component';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef, NgbModule } from '@ng-bootstrap/ng-bootstrap';
import {ArrayProperty, SchemaFormModule} from '@lhncbc/ngx-schema-form';
import { AppFormElementComponent } from '../form-element/form-element.component';
import { LabelComponent } from '../label/label.component';
import { TitleComponent } from '../title/title.component';
import { BooleanControlledComponent } from '../boolean-controlled/boolean-controlled.component';
import { ResourceDlgComponent, ResourceData } from '../resource-dlg/resource-dlg.component';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import {MatTooltip} from "@angular/material/tooltip";
import {IsDisabledPipe} from "../../pipes/is-disabled.pipe";
import {MessageType} from '../message-dlg/message-dlg.component';
import {hasUsageContextLocalReference} from '../usage-context/usage-context-reference.util';
import type {UsageContextEditModel} from '../usage-context/usage-context.types';
import {hasTemplateExtractReference} from '../template-extract/template-extract.util';
import {
  ContainedResourceService,
  DuplicateContainedResourceIdError,
  PreparedContainedResource
} from '../../../services/contained-resource.service';
import {SharedObjectService} from '../../../services/shared-object.service';
import {Util} from '../../util';
import {faEye} from '@fortawesome/free-solid-svg-icons';
import {FhirServersDlgComponent} from '../fhir-servers-dlg/fhir-servers-dlg.component';
import {FhirSearchDlgComponent} from '../fhir-search-dlg/fhir-search-dlg.component';
import {FhirService} from '../../../services/fhir.service';
import {firstValueFrom, take} from 'rxjs';
import fhir from 'fhir/r4';
import {getContainedResourceDisplay} from './contained-resource-display.util';


@Component({
  selector: 'lfb-contained',
  imports: [
    AppFormElementComponent,
    BooleanControlledComponent,
    LabelComponent,
    TitleComponent,
    SchemaFormModule,
    FormsModule,
    ReactiveFormsModule,
    CommonModule,
    FontAwesomeModule,
    NgbModule,
    MatDialogModule,
    MatTooltip,
    IsDisabledPipe
  ],
  templateUrl: '../table/table.component.html',
  styleUrl: '../table/table.component.css',
  styles: [`
    lfb-contained .col-sm-half {
      width: 8.16667% !important;
      flex: 0 0  8.16667% !important;
      max-width: 8.16667% !important;
    }
    /* Keep long ids and display values from widening the table past the right margin. */
    :host table.lfb-table {
      table-layout: fixed;
    }
  `]
})
export class ContainedComponent extends TableComponent implements OnInit, AfterViewInit, DoCheck {

  private readonly referencedResourceButtons = [{label: 'Close', value: 'close'}];
  private readonly containedResourceService = inject(ContainedResourceService);
  private readonly modalService = inject(NgbModal);
  private readonly fhirService = inject(FhirService);
  private readonly sharedObjectService = inject(SharedObjectService);
  // Set when the table is removed, e.g. when the user switches to the question editor, or another
  // form is loaded. Its form property no longer updates the questionnaire then.
  private destroyed = false;
  private editor?: MatDialogRef<ResourceDlgComponent>;
  private serverDialog?: NgbModalRef;

  matDialogService: MatDialog = inject(MatDialog);
  faView = faEye;

  /**
   * Check whether a pending import or an open resource editor owns the table.
   *
   * @returns Whether a pending import or an open resource editor owns the table.
   */
  private get operationPending(): boolean {
    return !!this.pendingActionMessage || !!this.editor;
  }

  /**
   * Update the pending import message and refresh the table controls.
   *
   * @param message - Import status, or an empty string when finished.
   */
  private setPendingActionMessage(message: string): void {
    this.pendingActionMessage = message;
    this.cdr.markForCheck();
  }

  /**
   * Ng OnInit lifecycle hook. Configure the Add menu choices (create a ValueSet, upload
   * a file, import from a FHIR server, or add a binary file) and suppress the default empty row.
   */
  ngOnInit() {
    this.addDefaultItemIfEmpty = false; // Avoid adding default row.
    this.addMenuItems = [
      {id: 'create-value-set', label: 'Create ValueSet Resource...'},
      {id: 'add-binary', label: 'Upload a binary (images, audio, video etc.) from a local file...'},
      {id: 'upload-file', label: 'Upload any FHIR Resource from a local file...'},
      {id: 'import-server', label: 'Import any FHIR Resource from a FHIR server...'}
    ] satisfies TableAddMenuItem[];
    super.ngOnInit();
  }

  /**
   * Ng DoCheck lifecycle hook. The cells in this component are all read only.
   * Use the hook to set the attribute on all the inputs.
   */
  ngDoCheck(): void {
    this.includeActionColumn = true;
    const inputs = this.elementRef.nativeElement.querySelectorAll("input");
    inputs.forEach((input) => {
      input.setAttribute("readonly", true);
    });
  }

  /**
   * Ng OnDestroy lifecycle hook. Record that resources read or reviewed afterwards can no
   * longer be added. Cancel a pending server import, close the Binary editor and
   * explain any discarded Binary changes.
   */
  override ngOnDestroy(): void {
    this.destroyed = true;
    this.serverDialog?.dismiss();
    const editor = this.editor?.componentInstance;
    if(editor?.resourceType === 'Binary') {
      if(editor.hasUnsavedBinaryChanges) {
        // Material must restore the editor's accessibility before the notice takes focus.
        this.editor.afterClosed().subscribe(() => {
          this.dialogService.showDialog(MessageType.WARNING, 'Binary changes discarded',
            'The form-level editor was closed or another questionnaire was loaded. ' +
            'Your Binary changes were discarded. To reapply them, open the Binary in the current questionnaire.');
        });
      }
      editor.closeForRefresh();
    }
    super.ngOnDestroy();
  }

  /**
   * Check that a resource that was read or reviewed asynchronously can still be added. The
   * table is removed when the user switches to the question editor, or another form is loaded,
   * e.g. while a file is read; a resource added to its form property then would be lost.
   *
   * @throws Error when the table was removed.
   */
  private assertCanAddResource(): void {
    if(this.destroyed) {
      throw new Error('The form-level editor was closed, or another form was loaded, before the resource ' +
        'could be added. Add it again.');
    }
  }

  /**
   * Override the click handler on edit button. Open the row's resource in a dialog and
   * replace the row while its table is still active, removing fields that the dialog removed, such
   * as the STU3 content of a Binary whose file was replaced. Rebuilding the rows removes
   * the row's edit button, to which the dialog returned the focus, so the focus is moved to
   * the new button.
   *
   * @param index -  Index of the row in the table.
   */
  override onEditProperty(index: number) {
    if(this.operationPending) return;
    const formProperty = this.rowProperties[index];
    const resourceType = formProperty?.getProperty('resourceType')?.value;
    this.editor = this.openDialog({
      formProperty,
      resourceType,
      indexInContained: index
    });

    this.editor.afterClosed().pipe(take(1)).subscribe((resourceValue) => {
      this.editor = undefined;
      if (resourceValue && !this.destroyed) {
        const hadFocus = this.elementRef.nativeElement.contains(document.activeElement);
        // Reset the array so the row is rebuilt; setting the row object would keep fields
        // that are absent from the saved resource.
        const resources = [...(this.formProperty.value || [])];
        resources[index] = resourceValue;
        this.formProperty.reset(resources, false);
        if(hadFocus) {
          // Wait until the rows are rendered again.
          setTimeout(() => this.focusEditButton(index));
        }
      }
    });
  }

  /**
   * Move a row up only while its position is free to change.
   *
   * @param index - Current row index.
   */
  override onMoveUp(index: number): void {
    if(!this.operationPending) super.onMoveUp(index);
  }

  /**
   * Move a row down only while its position is free to change.
   *
   * @param index - Current row index.
   */
  override onMoveDown(index: number): void {
    if(!this.operationPending) super.onMoveDown(index);
  }

  /**
   * Focus the edit or view button of a row.
   *
   * @param index - Index of the row in the table.
   */
  private focusEditButton(index: number): void {
    const label = this.getEditActionLabel(index);
    const row = this.elementRef.nativeElement.querySelector('tbody')?.querySelectorAll(':scope > tr')[index];
    const buttons: HTMLElement[] = Array.from(row?.querySelectorAll('td.action-column button') ?? []);
    buttons.find((button) => button.getAttribute('aria-label') === label)?.focus();
  }

  /**
   * Render contained-resource columns as read-only summary values.
   *
   * @param showField - Configured table field.
   * @returns Always true because contained-resource rows are edited or viewed in a dialog.
   */
  override useDisplayRenderer(showField: any): boolean {
    return true;
  }

  /**
   * Keep every configured type-neutral summary column visible for all resource types.
   *
   * @param propertyId - Configured summary-field identifier.
   * @returns Always true because some summary fields are derived rather than schema properties.
   */
  override isVisible(propertyId: string): boolean {
    return true;
  }

  /**
   * Get a display value for a type-neutral contained-resource table column.
   *
   * @param itemProperty - Form property holding the contained resource.
   * @param showField - Configured table field.
   * @returns Human-readable cell value.
   */
  override getDisplayValue(itemProperty, showField: any): string {
    const resource = itemProperty?.value || {};
    switch(showField?.field) {
      case 'resourceType':
        return resource.resourceType || '';
      case 'id':
        return resource.id || '';
      case '__$resourceDisplay':
        return getContainedResourceDisplay(resource);
      case '__$fhirVersionInfo.version': {
        const info = this.containedResourceService.getVersionInfo(resource);
        return info?.version || (info?.confidence === 'ambiguous' ? 'Ambiguous' : 'Unknown');
      }
      default:
        return '';
    }
  }

  /**
   * Get an accurate action label for editable ValueSets and Binaries, and for read-only
   * opaque resources.
   *
   * @param index - Contained-resource row index.
   * @returns Row action label.
   */
  override getEditActionLabel(index: number): string {
    const resourceType = this.formProperty?.properties[index]?.value?.resourceType;
    return resourceType === 'ValueSet'
      ? 'Edit this row'
      : resourceType === 'Binary'
        ? 'Edit contained binary resource'
        : 'View contained resource JSON';
  }

  /**
   * Use the edit icon for editable ValueSets and Binaries, and an eye icon for read-only
   * opaque resources.
   *
   * @param index - Contained-resource row index.
   * @returns View or edit action icon.
   */
  override getEditActionIcon(index: number) {
    const resourceType = this.formProperty?.properties[index]?.value?.resourceType;
    return resourceType === 'ValueSet' || resourceType === 'Binary'
      ? this.faEdit
      : this.faView;
  }

  /**
   * Prevent deletion from leaving a dangling local reference, e.g. from Usage Context,
   * template-based extraction, an answerValueSet, an extension's valueReference, an image
   * in XHTML text, or another contained resource. Referenced rows show a warning instead
   * of the confirmation.
   *
   * @param index - Index of the contained resource to delete.
   * @param message - Standard confirmation message used for unreferenced rows.
   */
  override confirmRemoveProperty(index: number, message = 'Are you sure you want to delete this row?'): void {
    if(this.operationPending) return;
    const resourceId = this.formProperty?.properties?.[index]?.value?.id as string | undefined;
    if(this.isReferencedByUsageContext(resourceId)) {
      this.showReferencedResourceWarning(
        `The contained resource #${resourceId} is referenced by Usage Context and cannot be deleted.`
      );
      return;
    }
    if(this.isReferencedByTemplateExtraction(resourceId)) {
      this.showReferencedResourceWarning(
        `The contained resource #${resourceId} is referenced by Template-based extraction and cannot be deleted.`
      );
      return;
    }
    const referencePath = this.containedResourceService.findLocalReferencePath(
      this.getCurrentQuestionnaire(),
      resourceId
    );
    if(referencePath) {
      this.showReferencedResourceWarning(
        `The contained resource #${resourceId} is referenced at ` +
        `${referencePath} and cannot be deleted.`
      );
      return;
    }

    super.confirmRemoveProperty(index, message);
  }

  /**
   * Explain why a referenced contained resource cannot be deleted.
   *
   * @param message - Plain-text message, escaped here because the dialog renders HTML.
   */
  private showReferencedResourceWarning(message: string): void {
    this.dialogService.showDialog(
      MessageType.WARNING,
      'Contained resource is in use',
      this.containedResourceService.escapeHtml(message),
      this.referencedResourceButtons
    );
  }

  /**
   * Override the default add behavior to create a ValueSet in the existing resource editor.
   * The saved ValueSet is marked as an internal R5 resource before it is added.
   *
   * @param popover - Unused standard table popover reference.
   */
  addItemWithAlert(popover): void {
    if(this.operationPending) return;
    this.editor = this.openDialog({
      resourceType: 'ValueSet',
      getContainedResources: () => this.formProperty.value || []
    });
    this.editor.afterClosed().pipe(take(1)).subscribe((resourceValue) => {
      this.editor = undefined;
      if(resourceValue && !this.destroyed) {
        this.containedResourceService.annotateEditorResource(resourceValue);
        this.formProperty.addItem(resourceValue);
      }
    });
  }

  /**
   * Handle a selection from the contained-resource Add menu.
   *
   * @param actionId - Selected action identifier.
   * @param popover - Standard table popover reference used by ValueSet creation.
   */
  override onAddMenuItem(actionId: string, popover): void {
    if(this.operationPending) return;
    if(actionId === 'create-value-set') {
      this.addItemWithAlert(popover);
    }
    else if(actionId === 'upload-file') {
      this.openResourceFilePicker();
    }
    else if(actionId === 'import-server') {
      void this.importResourceFromFHIRServer();
    }
    else if(actionId === 'add-binary') {
      this.openBinaryFilePicker();
    }
  }

  /** Open a browser file picker for one local file of any type, to add as a contained Binary. */
  openBinaryFilePicker(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', (event) => void this.onBinaryFileSelected(event));
    input.click();
  }

  /**
   * Read a selected local file, such as an image, audio or video, into a new contained
   * Binary with a unique default id, and open it for review. The user can change the id
   * there. Keep the table locked until the dialog closes with Add or Cancel. If the table is
   * removed before then, e.g. when the user switches to the question editor while the file
   * is read, an error is shown instead, because the Binary cannot be added.
   *
   * @param event - Change event emitted by the temporary file input.
   */
  async onBinaryFileSelected(event: Event): Promise<void> {
    const input = event?.target as HTMLInputElement;
    const file = input?.files?.[0];
    if(!file || this.operationPending) {
      return;
    }

    this.setPendingActionMessage('Importing binary file...');
    try {
      const selectedFile = Util.validateFile(file);
      if(!selectedFile) {
        this.showImportError(`Invalid file name: ${file.name || ''}`, 'Unable to add binary file');
        return;
      }
      const getContainedResources = () => this.formProperty.value || [];
      const binary = await this.containedResourceService.createBinaryResource(selectedFile, getContainedResources);
      this.assertCanAddResource();
      const dialog = this.openDialog({
        resourceType: 'Binary',
        newResource: binary,
        getContainedResources,
        indexInContained: -1
      });
      const resource = await firstValueFrom(dialog.afterClosed());
      if(resource) {
        this.assertCanAddResource();
        this.formProperty.addItem(resource);
      }
    }
    catch(error) {
      this.showImportError(error instanceof Error ? error.message : String(error), 'Unable to add binary file');
    }
    finally {
      this.setPendingActionMessage('');
      input.value = '';
    }
  }

  /**
   * Select a FHIR server and import one searched resource into Questionnaire.contained.
   * The server dialogs change the shared FHIR server, which is also where the questionnaire
   * is saved, so the original server is restored afterwards, whether or not a resource
   * was imported. The search dialog returns the full resource. Keep the table locked
   * until the dialog has closed and any import confirmations have finished.
   */
  private async importResourceFromFHIRServer(): Promise<void> {
    if(this.operationPending) return;
    const originalServer = this.fhirService.getFhirServer();
    this.setPendingActionMessage('Importing resource from FHIR server...');
    try {
      this.serverDialog = this.modalService.open(FhirServersDlgComponent, {size: 'lg'});
      const serverSelected = await this.serverDialog.result.catch(() => false);
      if(!serverSelected || this.destroyed) {
        return;
      }

      this.serverDialog = this.modalService.open(FhirSearchDlgComponent, {
        size: 'lg',
        scrollable: true
      });
      this.serverDialog.componentInstance.configureForContainedResourceImport();
      const hidden = firstValueFrom(this.serverDialog.hidden);
      const resource: fhir.Resource | false = await this.serverDialog.result.catch(() => false);
      this.serverDialog = undefined;
      // Wait for the search dialog to leave the DOM before opening an import confirmation.
      await hidden;
      if(!resource || this.destroyed) {
        return;
      }

      await this.importResource(resource, '', this.fhirService.getFhirServer().version);
    }
    catch(error) {
      this.showImportError(error instanceof Error ? error.message : String(error));
    }
    finally {
      this.serverDialog = undefined;
      this.setPendingActionMessage('');
      if(this.fhirService.getFhirServer() !== originalServer) {
        this.fhirService.setFhirServer(originalServer);
      }
    }
  }

  /** Open a browser file picker for one local FHIR JSON resource. */
  openResourceFilePicker(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,application/fhir+json';
    input.addEventListener('change', (event) => void this.onResourceFileSelected(event));
    input.click();
  }

  /**
   * Lock the table while reading a local FHIR resource and confirming its import.
   *
   * @param event - Change event emitted by the temporary file input.
   */
  async onResourceFileSelected(event: Event): Promise<void> {
    const input = event?.target as HTMLInputElement;
    const file = input?.files?.[0];
    if(!file || this.operationPending) {
      return;
    }

    this.setPendingActionMessage('Importing FHIR resource file...');
    try {
      const selectedFile = Util.validateFile(file);
      if(!selectedFile) {
        throw new Error(`Invalid file name: ${file.name || ''}`);
      }
      await this.importResource(await selectedFile.text(), selectedFile.type);
    }
    catch(error) {
      this.showImportError(error instanceof Error ? error.message : String(error));
    }
    finally {
      this.setPendingActionMessage('');
      input.value = '';
    }
  }

  /**
   * Validate an imported resource and add it, or, when a resource of the same type already
   * uses its id, replace that resource's contents after confirmation. Replacing keeps the id,
   * so Usage Context and template-based extraction references stay valid.
   *
   * @param input - JSON file contents or a resource read from a FHIR server.
   * @param contentType - Browser-provided file MIME type, when available.
   * @param serverVersion - Known version of the source FHIR server, when applicable.
   * @throws Error when the resource is invalid, or its id is used by a resource of another type, or when the
   *   table was removed while the resource was read or confirmed (see assertCanAddResource()).
   */
  private async importResource(
    input: string | fhir.Resource,
    contentType = '',
    serverVersion?: string
  ): Promise<void> {
    this.assertCanAddResource();
    const existingResources: fhir.Resource[] = this.formProperty.value || [];
    let replaceIndex = -1;
    let prepared: PreparedContainedResource;
    try {
      prepared = this.containedResourceService.prepareImportedResource(
        input, existingResources, contentType, serverVersion
      );
    }
    catch(error) {
      if(!(error instanceof DuplicateContainedResourceIdError)) {
        throw error;
      }
      replaceIndex = error.existingIndex;
      // Validate against the other resources, as if the matching one were already removed.
      prepared = this.containedResourceService.prepareImportedResource(
        input,
        existingResources.filter((_resource, index) => index !== replaceIndex),
        contentType,
        serverVersion
      );
      const existingType = existingResources[replaceIndex].resourceType;
      if(existingType !== prepared.resource.resourceType) {
        throw new Error(
          `A contained ${existingType} with id "${error.resourceId}" already exists. ` +
          `It can only be replaced by a ${existingType} resource.`
        );
      }
      if(!await this.confirmReplacement(existingType, error.resourceId)) {
        return;
      }
    }

    if(!await this.confirmNormalization(prepared)) {
      return;
    }
    this.assertCanAddResource();
    const current = this.formProperty.value || [];
    const idError = this.containedResourceService.getResourceIdError(prepared.resource.id, current, replaceIndex);
    if(idError) {
      throw new Error(idError);
    }
    if(replaceIndex < 0) {
      this.formProperty.addItem(prepared.resource);
    }
    else {
      // Reset the array so the row is rebuilt; resetting the row object would keep fields
      // that are absent from the new contents.
      const target = current[replaceIndex];
      if(target?.id !== prepared.resource.id || target.resourceType !== prepared.resource.resourceType) {
        throw new Error('The resource selected for replacement has changed. Import it again.');
      }
      const resources = [...current];
      resources[replaceIndex] = prepared.resource;
      this.formProperty.reset(resources, false);
    }
  }

  /**
   * Ask whether an imported resource should replace the existing resource with the same id.
   *
   * @param resourceType - Type shared by the existing and imported resources.
   * @param resourceId - Id shared by the existing and imported resources.
   * @returns True when the existing resource should be replaced.
   */
  private async confirmReplacement(resourceType: string, resourceId: string): Promise<boolean> {
    const modalRef = this.dialogService.showDialog(
      MessageType.WARNING,
      'Replace contained resource',
      `A contained ${resourceType} with id <strong>${resourceId}</strong> already exists. ` +
      'Replace its contents with the imported resource? The id is kept, so references to it remain valid.',
      [{label: 'Cancel', value: 'cancel'}, {label: 'Replace', value: 'replace'}]
    );
    return modalRef.result.then((result) => result === 'replace').catch(() => false);
  }

  /**
   * Ask for confirmation when importing required a generated id or removal of prohibited metadata,
   * or when an imported Binary has different values in its content and data fields.
   *
   * @param prepared - Prepared resource and normalization details.
   * @returns True when the resource may be added.
   */
  private async confirmNormalization(prepared: PreparedContainedResource): Promise<boolean> {
    const changes: string[] = [];
    if(prepared.generatedId) {
      changes.push(`A contained id was generated: <strong>${prepared.resource.id}</strong>.`);
    }
    if(prepared.removedMetadata.length) {
      changes.push(`FHIR does not permit these fields on contained resources, so they will be removed: <strong>${prepared.removedMetadata.join(', ')}</strong>.`);
    }
    const binaryWarning = this.containedResourceService.getConflictingBinaryContentWarning([prepared.resource]);
    if(!changes.length && !binaryWarning) {
      return true;
    }

    const modalRef = this.dialogService.showDialog(
      MessageType.WARNING,
      'Normalize contained resource',
      changes.map((change) => `<p>${change}</p>`).join('') + binaryWarning +
        '<p>The source file will not be changed.</p>',
      [{label: 'Cancel', value: 'cancel'}, {label: 'Import resource', value: 'import'}]
    );
    return modalRef.result.then((result) => result === 'import').catch(() => false);
  }

  /**
   * Show a contained-resource import error. The message is plain text, but it can contain
   * imported values such as an invalid id or a file name, so it is escaped because the
   * message dialog renders HTML.
   *
   * @param message - Plain-text error message to display.
   * @param title - Dialog title.
   */
  private showImportError(message: string, title = 'Unable to import contained resource'): void {
    this.dialogService.showDialog(
      MessageType.DANGER,
      title,
      this.containedResourceService.escapeHtml(message)
    );
  }

  /**
   * Open the dialog to edit the resource.
   * @param resourceProp - Resource data to be passed to the dialog.
   * @returns MatDialogRef - Reference to the opened dialog.
   */
  openDialog(resourceProp: ResourceData) {
    const matDialogRef = this.matDialogService.open(ResourceDlgComponent, {
      data: resourceProp,
      width: '80vw',
      height: '80vh',
      disableClose: true,
      closeOnNavigation: false
    });
    return matDialogRef;
  }

  /**
   * Check if the edit button should be disabled for a given row.
   * @param arrayProperty - The ArrayProperty containing the rows.
   * @param index - Row index in the table.
   * @returns True when the row has no resourceType, so there is nothing to view or edit.
   */
  _isDisabled(arrayProperty: ArrayProperty, index: number): boolean {
    return !arrayProperty?.properties[index]?.value?.resourceType;
  }

  override isDisabled = this._isDisabled.bind(this);

  /**
   * Check whether Usage Context currently targets a contained resource id.
   *
   * @param resourceId - Contained resource id.
   * @returns True when a Usage Context valueReference targets the resource.
   */
  private isReferencedByUsageContext(resourceId: string | undefined): boolean {
    const usageContexts = this.formProperty
      ?.findRoot()
      ?.getProperty('useContext')
      ?.value as UsageContextEditModel[] | undefined;
    return hasUsageContextLocalReference(usageContexts, resourceId);
  }

  /**
   * Check whether template-based extraction targets a contained resource id, at the
   * Questionnaire root or on any item.
   *
   * @param resourceId - Contained resource id.
   * @returns True when a template extraction targets the resource.
   */
  private isReferencedByTemplateExtraction(resourceId: string | undefined): boolean {
    return hasTemplateExtractReference(this.getCurrentQuestionnaire(), resourceId);
  }

  /**
   * Get the current Questionnaire. This table is in the form-level editor, whose model
   * excludes items, so items are read from the current Questionnaire.
   *
   * @returns Form-level fields combined with the current items.
   */
  private getCurrentQuestionnaire(): fhir.Questionnaire {
    return this.sharedObjectService.composeQuestionnaire(this.formProperty?.findRoot()?.value);
  }
}
