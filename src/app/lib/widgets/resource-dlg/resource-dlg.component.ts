import { ViewChild, Component, inject, ElementRef } from '@angular/core';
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
import {NgbModal} from "@ng-bootstrap/ng-bootstrap";
import {hasUsageContextLocalReference} from '../usage-context/usage-context-reference.util';
import type {UsageContextEditModel} from '../usage-context/usage-context.types';
import {hasTemplateExtractReference} from '../template-extract/template-extract.util';
import {SharedObjectService} from '../../../services/shared-object.service';
import {Util} from '../../util';
import {AttachmentUtil} from '../../attachment-util';
import {ContainedResourceService} from '../../../services/contained-resource.service';

/**
 * Define the data structure for the dialog input.
 */
export interface ResourceData {
  formProperty?: FormProperty | null,
  resourceType?: string | null,
  options?: any;
  indexInContained?: number;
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
  `]
})
export class ResourceDlgComponent {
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

  @ViewChild('vsForm', {read: ValueSetResourceComponent}) vsForm: ValueSetResourceComponent;
  @ViewChild('dlgContent', {static: false, read: ElementRef}) dlgContent: ElementRef;

  data = inject<ResourceData>(MAT_DIALOG_DATA);
  matDialogRef = inject(MatDialogRef<ResourceDlgComponent>);
  formService: FormService = inject(FormService);
  ngbModalService: NgbModal = inject(NgbModal);
  private sharedObjectService = inject(SharedObjectService);
  private containedResourceService = inject(ContainedResourceService);
  private readonly originalResourceId: string | undefined;

  /**
   * Initialize the edited resource and its original id. The resource type comes from the
   * resource itself, then the form property schema, then the dialog data, then 'ValueSet';
   * it selects the editor schema. A Binary's read-only view is computed once here, because
   * its data may be large.
   */
  constructor() {
    this.input = this.data.formProperty?.value;
    this.changedValue = this.input;
    this.originalResourceId = this.input?.id;
    this.resourceType = this.data.formProperty?.value?.resourceType ||
      this.data.formProperty?.schema.properties.resourceType?.enum?.[0] ||
      this.data.resourceType ||
      this.resourceType;
    this.schema = this.formService.getResourceSchema(this.resourceType);
    if(this.resourceType === 'Binary') {
      this.binaryView = ResourceDlgComponent.createBinaryView(this.input as fhir.Binary);
    }
  }

  /**
   * Create the read-only view of a Binary. Data URLs are used instead of blob URLs, so
   * that opening the content cannot run HTML or SVG in the application's origin. Only
   * image, audio and video content is previewed, and downloads use a generic content type.
   *
   * @param binary - Binary resource.
   * @returns Content type, formatted size, and preview and download URLs; the URLs are null
   *   when the data is missing or is not valid base64.
   */
  static createBinaryView(binary: fhir.Binary | undefined): BinaryView {
    const contentType = typeof binary?.contentType === 'string' ? binary.contentType.trim() : '';
    const data = typeof binary?.data === 'string' ? binary.data.replace(/\s/g, '') : '';
    const validData = AttachmentUtil.isValidBase64(data);
    const previewMatch = validData
      ? /^(image|audio|video)\/[A-Za-z0-9.+-]+$/i.exec(contentType)
      : null;
    const previewKind = previewMatch
      ? previewMatch[1].toLowerCase() as BinaryView['previewKind']
      : null;
    return {
      contentType,
      size: validData ? AttachmentUtil.formatByteSize(AttachmentUtil.base64ByteLength(data)) : '',
      previewKind,
      previewUrl: previewKind ? `data:${contentType};base64,${data}` : null,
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
   * empty, the form has errors, or the id of a resource referenced by Usage Context or
   * template-based extraction was changed. For a Binary, see saveBinary().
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
      else if(this.isReferencedResourceIdChanged()) {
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
    const modalRef = this.ngbModalService.open(MessageDlgComponent, {scrollable: true});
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
        this.binaryId = this.originalResourceId ?? '';
        this.binaryIdError = '';
        this.binaryIdEditable = true;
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
   * Save a Binary whose id was edited. Saving is blocked when the id is invalid, or when the
   * original id is referenced, because the reference would break. The dialog closes with a
   * copy of the resource that has the new id, or with false when the id was not changed.
   */
  private saveBinary(): void {
    if(!this.isBinaryIdChanged()) {
      this.matDialogRef.close(false);
      return;
    }
    this.onBinaryIdInput(this.binaryId);
    if(this.binaryIdError) {
      this.alertErrors(this.containedResourceService.escapeHtml(this.binaryIdError));
      return;
    }
    const referenceLocation = this.findBinaryReferenceLocation();
    if(referenceLocation) {
      this.alertErrors(this.containedResourceService.escapeHtml(
        `Id cannot be changed because #${this.originalResourceId} is referenced by ${referenceLocation}. ` +
        'Remove the reference first.'
      ));
      return;
    }
    this.matDialogRef.close({...this.input, id: this.binaryId});
  }

  /**
   * Find a reference to the Binary's original id, using the same checks as deleting it.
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
      this.originalResourceId
    );
  }

  /**
   * Get the current contained resources, including the one being edited.
   *
   * @returns Contained resources from the contained table, or from the current
   *   Questionnaire when the dialog has no form property.
   */
  private getContainedResources(): fhir.Resource[] {
    const tableValue = this.data.formProperty?.parent?.value;
    return Array.isArray(tableValue)
      ? tableValue
      : this.sharedObjectService.questionnaire?.contained ?? [];
  }

  /**
   * Get the file name for downloading the Binary, following a valid edited id.
   *
   * @returns Download file name.
   */
  get binaryDownloadName(): string {
    return this.binaryIdEditable && this.binaryId && !this.binaryIdError
      ? this.binaryId
      : this.binaryView?.downloadName ?? 'binary';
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
   * was changed.
   */
  cancel() {
    const isDirty = this.isBinaryIdChanged() || !!this.dlgContent.nativeElement.querySelector('.ng-dirty');
    if (!isDirty) {
      this.matDialogRef.close(false);
      return;
    } else {
      const modalRef = this.ngbModalService.open(MessageDlgComponent, {scrollable: true});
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
   * @param message - The error message to display.
   */
  alertErrors(message: string) {
    const modalRef = this.ngbModalService.open(MessageDlgComponent, {scrollable: true});
    const options: MessageDlgOptions = {
      title: 'Fix errors',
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
}
