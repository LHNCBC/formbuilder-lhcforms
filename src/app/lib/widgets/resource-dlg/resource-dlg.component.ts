import { ViewChild, ChangeDetectorRef, Component, inject, ElementRef, OnDestroy } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA, MatDialogTitle, MatDialogClose, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTabsModule } from '@angular/material/tabs';
import { FormService } from 'src/app/services/form.service';
import { FormProperty, ISchema } from '@lhncbc/ngx-schema-form';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { ValueSetResourceComponent } from '../value-set-resource/value-set-resource.component';
import fhir from 'fhir/r4';
import {MessageDlgComponent, MessageDlgOptions, MessageType} from "../message-dlg/message-dlg.component";
import {NgbModal, NgbModalRef} from "@ng-bootstrap/ng-bootstrap";
import {merge, take} from 'rxjs';
import {hasUsageContextLocalReference} from '../usage-context/usage-context-reference.util';
import type {UsageContextEditModel} from '../usage-context/usage-context.types';
import {hasTemplateExtractReference} from '../template-extract/template-extract.util';
import {SharedObjectService} from '../../../services/shared-object.service';
import {Util} from '../../util';
import {AttachmentUtil} from '../../attachment-util';
import {ContainedResourceService} from '../../../services/contained-resource.service';

const DATA_ABSENT_REASON_URL = 'http://hl7.org/fhir/StructureDefinition/data-absent-reason';

/**
 * Define the data structure for the dialog input.
 */
export interface ResourceData {
  formProperty?: FormProperty | null,
  resourceType?: string | null,
  options?: any;
  indexInContained?: number;
  /** New resource to review before it is added. Used when there is no form property. */
  newResource?: fhir.Resource;
  /** Read the live table when validating the id of a new resource. */
  getContainedResources?: () => fhir.Resource[];
}
/**
 * Read-only presentation of a contained Binary.
 */
export interface BinaryView {
  contentType: string;
  size: string;
  previewKind: 'image' | 'audio' | 'video' | null;
  previewUrl: string | null;
  downloadUrl: string | null;
  downloadName: string;
}


@Component({
  selector: 'lfb-resource-dlg',
  imports: [MatDialogTitle, MatDialogContent, MatIconButton, MatDialogActions, MatIconModule, MatTabsModule, MatTooltip, ValueSetResourceComponent],
  templateUrl: './resource-dlg.component.html',
  styles: [`
    .close-button {
      float: right;
    }
    .binary-preview {
      max-width: 100%;
      max-height: 50vh;
    }
    .binary-id-edit mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
  `]
})
export class ResourceDlgComponent implements OnDestroy {
  input: fhir.Resource;
  changedValue: fhir.Resource;
  resourceType = 'ValueSet';
  schema: ISchema;
  binaryView: BinaryView | null = null;
  /** Whether the user confirmed the warning and can edit the Binary's id. */
  binaryIdEditable = false;
  /** Edited Binary id. */
  binaryId = '';
  /** Validation error of the edited Binary id, or ''. */
  binaryIdError = '';
  binaryIdTouched = false;
  /** Whether the Binary's file was replaced in this dialog. */
  binaryReplaced = false;
  /** Whether a replacement file is still being read. */
  binaryReplacementPending = false;
  private destroyed = false;
  private messageDialog?: NgbModalRef;
  /** HTML warning when the Binary has different values in content and data, or ''. */
  binaryConflictWarning = '';
  /** Object URL of the last downloaded FHIR Binary Resource, released on the next download. */
  private downloadObjectUrl: string | null = null;

  @ViewChild('vsForm', {read: ValueSetResourceComponent}) vsForm: ValueSetResourceComponent;
  @ViewChild('dlgContent', {static: false, read: ElementRef}) dlgContent: ElementRef;

  data = inject<ResourceData>(MAT_DIALOG_DATA);
  matDialogRef = inject(MatDialogRef<ResourceDlgComponent>);
  formService: FormService = inject(FormService);
  ngbModalService: NgbModal = inject(NgbModal);
  private sharedObjectService = inject(SharedObjectService);
  private containedResourceService = inject(ContainedResourceService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly originalResourceId: string | undefined;

  /**
   * Initialize the edited resource and its original id. The resource is the form property's
   * value, or the new resource to be added. The resource type comes from the resource itself,
   * then the form property schema, then the dialog data, then 'ValueSet'; it selects the
   * editor schema. A Binary's read-only view is computed once here, because its data may be
   * large, with a warning when its content and data fields differ. The id of a new Binary is
   * editable right away, since nothing references it yet.
   */
  constructor() {
    this.input = this.data.formProperty?.value ?? this.data.newResource;
    this.changedValue = this.input;
    this.originalResourceId = this.input?.id;
    this.resourceType = this.data.formProperty?.value?.resourceType ||
      this.data.formProperty?.schema.properties.resourceType?.enum?.[0] ||
      this.data.resourceType ||
      this.resourceType;
    this.schema = this.formService.getResourceSchema(this.resourceType);
    if(this.resourceType === 'Binary') {
      this.binaryView = ResourceDlgComponent.createBinaryView(this.input as fhir.Binary);
      this.binaryConflictWarning = this.containedResourceService.hasConflictingBinaryContent(this.input)
        ? 'This Binary has different values in <code>data</code> (R4 and R5) and <code>content</code> (STU3). ' +
          'Both are kept in the output of every FHIR version, which is not valid FHIR. ' +
          'The preview uses <code>data</code>. Use Replace to keep only the selected file.'
        : '';
      if(this.isNewResource) {
        this.onBinaryIdInput(this.originalResourceId ?? '');
        this.binaryIdEditable = true;
      }
    }
  }

  /**
   * Check whether the dialog reviews a new resource before it is added.
   *
   * @returns True when the dialog was opened with a new resource and no form property.
   */
  get isNewResource(): boolean {
    return !this.data?.formProperty && !!this.data?.newResource;
  }

  /** Whether validation or a pending Binary replacement prevents saving the edited resource. */
  get saveDisabled(): boolean {
    if(this.resourceType === 'ValueSet') {
      return this.vsForm ? this.vsForm.emptyId || this.vsForm.hasErrors() : !this.input?.id;
    }
    return this.binaryReplacementPending || !!this.binaryIdError;
  }

  /**
   * Whether closing this dialog would discard a Binary id edit or a replacement file.
   *
   * @returns True when there are unsaved changes to the Binary.
   */
  get hasUnsavedBinaryChanges(): boolean {
    return this.isBinaryIdChanged() || this.binaryReplaced || this.binaryReplacementPending;
  }

  /** Ignore unfinished file reads and release the download URL. */
  ngOnDestroy(): void {
    this.destroyed = true;
    this.revokeDownloadObjectUrl();
  }

  /** Discard the stale edit, closing any child confirmation before the Binary editor restores focus. */
  closeForRefresh(): void {
    this.destroyed = true;
    if(this.messageDialog) {
      this.messageDialog.hidden.subscribe(() => this.matDialogRef.close());
      this.messageDialog.dismiss();
    }
    else {
      this.matDialogRef.close();
    }
  }

  /**
   * Create the read-only view of a Binary. Data URLs are used instead of blob URLs, so
   * that opening the content cannot run HTML or SVG in the application's origin. Only
   * image, audio and video content is previewed, and downloads use a generic content type.
   * The content type may have parameters, such as "image/svg+xml; charset=utf-8"; the
   * preview uses its type and subtype only.
   *
   * @param binary - Binary resource.
   * @returns Content type, formatted size, and preview and download URLs; the URLs are null
   *   when the data is missing or is not valid base64, and the preview URL is also null when
   *   the content type is malformed or is not an image, audio or video type.
   */
  static createBinaryView(binary: fhir.Binary | undefined): BinaryView {
    const contentType = typeof binary?.contentType === 'string' ? binary.contentType.trim() : '';
    const data = typeof binary?.data === 'string' ? binary.data.replace(/\s/g, '') : '';
    const validData = AttachmentUtil.isValidBase64(data);
    const mediaType = validData ? AttachmentUtil.parseMediaType(contentType) : null;
    // Only RFC 6838 restricted-name characters are allowed in the subtype placed in the data URL.
    const previewKind = mediaType && /^(image|audio|video)$/.test(mediaType.type) &&
      /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(mediaType.subtype)
      ? mediaType.type as BinaryView['previewKind']
      : null;
    return {
      contentType,
      size: validData ? AttachmentUtil.formatByteSize(AttachmentUtil.base64ByteLength(data)) : '',
      previewKind,
      previewUrl: previewKind ? `data:${mediaType.essence};base64,${data}` : null,
      downloadUrl: validData ? `data:application/octet-stream;base64,${data}` : null,
      downloadName: binary?.id || 'binary'
    };
  }

  /**
   * Serialize a clean copy of the resource for the read-only JSON viewer.
   *
   * @returns Pretty-printed JSON without Form Builder's internal __$ fields. Resources other
   *   than ValueSets are otherwise unchanged.
   */
  get resourceJson(): string {
    return JSON.stringify(Util.convertContainedResourceToJSON(this.input), null, 2);
  }


  /**
   * Handle the dialog save and close event. For a ValueSet, block saving when the id is
   * empty or invalid, the form has errors, or a referenced id was changed. Recheck
   * uniqueness against the live table at save time. For a Binary, see saveBinary().
   */
  save() {
    if(this.resourceType === 'Binary') {
      this.saveBinary();
      return;
    }
    if(this.resourceType === 'ValueSet') {
      if(this.vsForm.emptyId) {
        this.alertErrors('Please enter a value for Id before saving the resource.');
        return;
      }
      else if(this.vsForm.hasErrors()) {
        this.alertErrors('There are errors in the form. Please correct them before closing.');
        return;
      }
      const idError = this.containedResourceService.getResourceIdError(
        this.changedValue.id, this.getContainedResources(), this.data.indexInContained
      );
      if(idError) {
        this.alertErrors(this.containedResourceService.escapeHtml(idError));
        return;
      }
      if(this.isReferencedResourceIdChanged()) {
        const referenceType = this.isReferencedByUsageContext() ? 'Usage Context' : 'Template-based extraction';
        this.alertErrors(
          `Id cannot be changed because ${referenceType} references #${this.originalResourceId}.`
        );
        return;
      }
      this.changedValue['date'] = new Date().toISOString();
    }
    this.matDialogRef.close(this.changedValue);
  }

  /**
   * Warn that changing a Binary's id breaks references to it, and make the id editable
   * when the user confirms.
   */
  editBinaryId(): void {
    const id = this.containedResourceService.escapeHtml(this.originalResourceId ?? '');
    const modalRef = this.openMessageDialog();
    const options: MessageDlgOptions = {
      title: 'Edit Id',
      message: `Other parts of the form may refer to this resource as #${id}, e.g. images in ` +
        'item text or help text, extensions, or other contained resources. These references ' +
        'are not updated when the Id changes. The Id cannot be saved while it is referenced; ' +
        'remove the references first and add them again with the new Id.',
      type: MessageType.WARNING,
      buttons: [{
        label: 'Edit Id',
        value: 'edit'
      }, {
        label: 'Cancel',
        value: 'cancel'
      }]
    };
    modalRef.componentInstance.options = options;
    modalRef.closed.subscribe((result) => {
      if(result === 'edit') {
        this.onBinaryIdInput(this.originalResourceId ?? '');
        this.binaryIdEditable = true;
        this.changeDetector.markForCheck();
      }
    });
  }

  /**
   * Update and validate the edited Binary id.
   *
   * @param value - Value of the id input.
   */
  onBinaryIdInput(value: string): void {
    this.binaryId = value;
    this.binaryIdError = this.containedResourceService.getResourceIdError(
      this.binaryId,
      this.getContainedResources(),
      this.data.indexInContained ?? -1
    );
  }

  /**
   * Check whether the Binary's id was edited.
   *
   * @returns True when the id is editable and differs from the original id.
   */
  isBinaryIdChanged(): boolean {
    return !!this.binaryIdEditable && this.binaryId !== this.originalResourceId;
  }

  /**
   * Save a Binary whose id was edited or whose file was replaced, or add a new Binary.
   * Saving is blocked when the id is invalid, or when the original id of an existing Binary
   * is referenced and was changed, because the reference would break. The dialog closes with
   * a copy of the resource that has the current id and file, or with false when an existing
   * Binary was not changed.
   */
  private saveBinary(): void {
    if(this.binaryReplacementPending) {
      return;
    }
    if(!this.isNewResource && !this.isBinaryIdChanged() && !this.binaryReplaced) {
      this.matDialogRef.close(false);
      return;
    }
    if(this.binaryIdEditable) {
      this.onBinaryIdInput(this.binaryId);
      if(this.binaryIdError) {
        this.alertErrors(this.containedResourceService.escapeHtml(this.binaryIdError));
        return;
      }
    }
    const referenceLocation = !this.isNewResource && this.isBinaryIdChanged()
      ? this.findBinaryReferenceLocation()
      : '';
    if(referenceLocation) {
      this.alertErrors(this.containedResourceService.escapeHtml(
        `Id cannot be changed because #${this.originalResourceId} is referenced by ${referenceLocation}. ` +
        'Remove the reference first.'
      ));
      return;
    }
    this.matDialogRef.close({...this.input, id: this.binaryIdEditable ? this.binaryId : this.input?.id});
  }

  /** Open a browser file picker for one local file of any type, to replace the Binary's file. */
  openReplacementFilePicker(): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', (event) => void this.onReplacementFileSelected(event));
    input.click();
  }

  /**
   * Replace the Binary's content type and data with a selected local file, keeping its id and
   * unrelated fields, and refresh the preview. Remove the STU3 content field and absence
   * markers on the two primitives that now have values. The change is kept only when the
   * dialog is saved. Invalid, empty or too large files are reported and leave the Binary unchanged.
   *
   * @param event - Change event emitted by the temporary file input.
   */
  async onReplacementFileSelected(event: Event): Promise<void> {
    const input = event?.target as HTMLInputElement;
    const file = input?.files?.[0];
    if(!file || this.binaryReplacementPending) {
      return;
    }

    this.binaryReplacementPending = true;
    this.changeDetector.markForCheck();
    try {
      const selectedFile = Util.validateFile(file);
      if(!selectedFile) {
        throw new Error(`Invalid file name: ${file.name || ''}`);
      }
      const replacement = await this.containedResourceService.createBinaryResource(selectedFile);
      if(this.destroyed) {
        return;
      }
      const {content: _content, _content: _contentElement, ...binary} = this.input as fhir.Binary & {
        content?: string, _content?: fhir.Element
      };
      binary.contentType = replacement.contentType;
      binary.data = replacement.data;
      for(const key of ['_data', '_contentType'] as const) {
        const metadata = ResourceDlgComponent.withoutDataAbsentReason(binary[key]);
        if(metadata) {
          binary[key] = metadata;
        }
        else {
          delete binary[key];
        }
      }
      this.input = binary;
      this.binaryView = ResourceDlgComponent.createBinaryView(binary);
      this.binaryConflictWarning = '';
      this.binaryReplaced = true;
    }
    catch(error) {
      if(!this.destroyed) {
        this.alertErrors(
          this.containedResourceService.escapeHtml(error instanceof Error ? error.message : String(error)),
          'Unable to replace file'
        );
      }
    }
    finally {
      this.binaryReplacementPending = false;
      input.value = '';
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Remove a primitive's absence markers once the primitive has a value.
   * @param metadata - Existing primitive id and extensions.
   * @returns The remaining primitive metadata, or undefined when none remains.
   */
  private static withoutDataAbsentReason(metadata: fhir.Element | undefined): fhir.Element | undefined {
    if(!Array.isArray(metadata?.extension)) {
      return metadata;
    }
    const extension = metadata.extension.filter((entry) => entry?.url !== DATA_ABSENT_REASON_URL);
    if(extension.length === metadata.extension.length) {
      return metadata;
    }
    const remaining = {...metadata};
    if(extension.length) {
      remaining.extension = extension;
    }
    else {
      delete remaining.extension;
    }
    return Object.keys(remaining).length ? remaining : undefined;
  }

  /**
   * Download the current Binary as FHIR R5 JSON without Form Builder's internal fields.
   * Ignore requests while a replacement is pending to avoid exporting the previous file.
   * Ask before preserving incompatible fields in the file. Dismissing the warning cancels
   * the download. Failures are shown in an error dialog.
   */
  async downloadBinaryResource(): Promise<void> {
    if(this.binaryReplacementPending) {
      return;
    }

    try {
      const resource = Util.convertContainedResourceToJSON({...this.input, id: this.binaryDownloadName});
      const warning = this.containedResourceService.getBinaryCompatibilityWarning([resource], 'R5');
      if(warning) {
        const modalRef = this.openMessageDialog();
        const options: MessageDlgOptions = {
          title: 'FHIR R5 Binary compatibility',
          type: MessageType.WARNING,
          message: warning + '<p>Do you want to download this Binary anyway?</p>',
          buttons: [
            {label: 'Cancel', value: 'cancel'},
            {label: 'Download anyway', value: 'download'}
          ]
        };
        modalRef.componentInstance.options = options;
        const result = await modalRef.result.catch(() => 'cancel');
        if(result !== 'download' || this.destroyed) {
          return;
        }
      }

      this.revokeDownloadObjectUrl();
      this.downloadObjectUrl = URL.createObjectURL(
        new Blob([JSON.stringify(resource, null, 2)], {type: 'application/json;charset=utf-8'})
      );
      const anchor = document.createElement('a');
      anchor.href = this.downloadObjectUrl;
      anchor.download = `${resource.id}.json`;
      anchor.dispatchEvent(new MouseEvent('click'));
    }
    catch(error) {
      this.alertErrors(
        this.containedResourceService.escapeHtml(error instanceof Error ? error.message : String(error)),
        'Download failed'
      );
    }
  }

  /** Release the object URL of the last FHIR Binary Resource download, if any. */
  private revokeDownloadObjectUrl(): void {
    if(this.downloadObjectUrl) {
      URL.revokeObjectURL(this.downloadObjectUrl);
      this.downloadObjectUrl = null;
    }
  }

  /**
   * Find a reference to the Binary's original id, using the same checks as deleting it, and also
   * searching the Binary itself, since a reference in it would no longer resolve to it.
   *
   * @returns Description of the first referencing location, or '' when there is none.
   */
  private findBinaryReferenceLocation(): string {
    if(!this.data.formProperty) {
      return '';
    }
    if(this.isReferencedByUsageContext()) {
      return 'Usage Context';
    }
    if(this.isReferencedByTemplateExtraction()) {
      return 'Template-based extraction';
    }
    return this.containedResourceService.findLocalReferencePath(
      this.sharedObjectService.composeQuestionnaire(this.data.formProperty.findRoot()?.value),
      this.originalResourceId,
      false
    );
  }

  /**
   * Get the current contained resources, including the one being edited.
   *
   * @returns Contained resources passed for a new resource, otherwise from the contained
   *   table, or from the current Questionnaire when the dialog has no form property.
   */
  private getContainedResources(): fhir.Resource[] {
    if(this.data.getContainedResources) {
      return this.data.getContainedResources();
    }
    const tableValue = this.data.formProperty?.parent?.value;
    return Array.isArray(tableValue)
      ? tableValue
      : this.sharedObjectService.questionnaire?.contained ?? [];
  }

  /**
   * Get the base file name for downloading the Binary, following a valid edited id. It is
   * also the id of the downloaded FHIR Binary Resource.
   *
   * @returns Download file name without an extension.
   */
  get binaryDownloadName(): string {
    return this.binaryIdEditable && this.binaryId && !this.binaryIdError
      ? this.binaryId
      : this.binaryView?.downloadName ?? 'binary';
  }

  /**
   * Get the file name for downloading the Binary's file: the base name with the extension
   * of its content type, unless the name already ends with it or the extension is unknown.
   *
   * @returns Download file name, e.g. "logo.png".
   */
  get binaryFileDownloadName(): string {
    const name = this.binaryDownloadName;
    const extension = AttachmentUtil.getFileExtension(this.binaryView?.contentType);
    return extension && !name.toLowerCase().endsWith(`.${extension}`) ? `${name}.${extension}` : name;
  }

  /**
   * Check whether an edited id would break a local Usage Context or template-based
   * extraction reference.
   *
   * @returns True when the original id is referenced and the edited id differs.
   */
  private isReferencedResourceIdChanged(): boolean {
    if(!this.data.formProperty || this.changedValue?.id === this.originalResourceId) {
      return false;
    }
    return this.isReferencedByUsageContext() || this.isReferencedByTemplateExtraction();
  }

  /**
   * Check whether Usage Context targets the original contained resource id.
   *
   * @returns True when a Usage Context valueReference targets the original id.
   */
  private isReferencedByUsageContext(): boolean {
    const usageContexts = this.data.formProperty.findRoot()
      ?.getProperty('useContext')
      ?.value as UsageContextEditModel[] | undefined;
    return hasUsageContextLocalReference(usageContexts, this.originalResourceId);
  }

  /**
   * Check whether template-based extraction targets the original contained resource id,
   * at the Questionnaire root or on any item. Contained resources are edited from the
   * form-level editor, whose model excludes items, so items are read from the current
   * Questionnaire.
   *
   * @returns True when a templateExtract extension references the original id.
   */
  private isReferencedByTemplateExtraction(): boolean {
    return hasTemplateExtractReference(
      this.sharedObjectService.composeQuestionnaire(this.data.formProperty.findRoot()?.value),
      this.originalResourceId
    );
  }

  /**
   * Get the input value as a ValueSet.
   */
  get inputValueSet() {
    return this.input as fhir.ValueSet;
  }


  /**
   * Handle the ValueSet change event.
   * @param event - The ValueSet object that has changed.
   */
  onValueSetChanged(event: fhir.ValueSet) {
    this.changedValue = event;
  }

  /**
   * Handle the cancel button event. Ask for confirmation when a field or the Binary's id
   * or file was changed.
   */
  cancel() {
    const isDirty = this.hasUnsavedBinaryChanges || !!this.dlgContent.nativeElement.querySelector('.ng-dirty');
    if (!isDirty) {
      this.matDialogRef.close(false);
      return;
    } else {
      const modalRef = this.openMessageDialog();
      const options: MessageDlgOptions = {
        title: 'Confirm',
        message: 'Are you sure you want to discard the changes you made?',
        type: MessageType.INFO,
        buttons: [{
          label: 'Discard changes',
          value: 'yes'
        }, {
          label:  'Do not discard changes',
          value: 'no'
        }]};
      modalRef.componentInstance.options = options;

      modalRef.closed.subscribe((result) => {
        if (result === 'yes') {
          this.matDialogRef.close(false);
        }
      });
    }
  }

  /**
   * Alert the user with a message dialog for errors.
   * @param message - The error message to display, as HTML.
   * @param title - Title of the message dialog.
   * @returns Reference to the opened message dialog.
   */
  alertErrors(message: string, title = 'Fix errors') {
    const modalRef = this.openMessageDialog();
    const options: MessageDlgOptions = {
      title,
      message,
      type: MessageType.DANGER,
      buttons: [{
        label: 'OK',
        value: 'ok'
      }]
    };
    modalRef.componentInstance.options = options;
    return modalRef;
  }

  /**
   * Open a message that will be dismissed if the resource editor is closed by a host refresh.
   *
   * @returns Reference to the opened message dialog.
   */
  private openMessageDialog(): NgbModalRef {
    const modal = this.ngbModalService.open(MessageDlgComponent, {scrollable: true});
    this.messageDialog = modal;
    merge(modal.closed, modal.dismissed).pipe(take(1)).subscribe(() => {
      if(this.messageDialog === modal) this.messageDialog = undefined;
    });
    return modal;
  }
}
