import { ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { LabelComponent } from '../label/label.component';
import { LfbDisableControlDirective } from '../../directives/lfb-disable-control.directive';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import {AfterViewInit, Component, OnInit, ViewEncapsulation} from '@angular/core';
import {StringComponent} from '../string/string.component';
import fhir from 'fhir/r4';
import {fhirPrimitives} from '../../../fhir';
import {Util} from '../../util';
import { EXTENSION_URL_RENDERING_STYLE, EXTENSION_URL_RENDERING_XHTML } from '../../constants/constants';
import {After} from "node:v8";

@Component({
  imports: [
    ReactiveFormsModule,
    CommonModule,
    LabelComponent,
    LfbDisableControlDirective,
    NgbDropdownModule,
  ],
  selector: 'lfb-string-with-css',
  encapsulation: ViewEncapsulation.None,
  templateUrl: './string-with-css.component.html'
})
export class StringWithCssComponent extends StringComponent implements OnInit, AfterViewInit {

  Util = Util;
  extValObj = {};
  elName: string;
  elementTypeField: fhir.Element;
  EXTENSION_URL_RENDERING_STYLE = EXTENSION_URL_RENDERING_STYLE;
  EXTENSION_URL_RENDERING_XHTML = EXTENSION_URL_RENDERING_XHTML;

  constructor() {
    super();
    this.extValObj[EXTENSION_URL_RENDERING_STYLE] = '';
    this.extValObj[EXTENSION_URL_RENDERING_XHTML] = '';
  }


  /**
   * Initialize member variables.
   */
  ngOnInit() {
    super.ngOnInit();
    this.name = this.formProperty.canonicalPathNotation;
    this.elName = '_' + this.name.replace(/^.*\./, '');
    this.readRenderingExtensions(this.formProperty.parent.getProperty(this.elName)?.value);
  }


  /** Refresh the style editors when the sibling primitive metadata changes. */
  ngAfterViewInit() {
    super.ngAfterViewInit();
    this.subscriptions.push(this.formProperty.parent.getProperty(this.elName).valueChanges.subscribe((value) => {
      this.readRenderingExtensions(value);
      this.widgetChangeDetector.markForCheck();
    }));
  }

  /** Read the current CSS and XHTML values without writing a model change back to the form.
   * @param element - The FHIR element containing the extensions.
   */
  private readRenderingExtensions(element: fhir.Element): void {
    this.elementTypeField = element;
    for (const url of [EXTENSION_URL_RENDERING_STYLE, EXTENSION_URL_RENDERING_XHTML]) {
      this.extValObj[url] = Util.findExtensionByUrl(element?.extension || [], url)?.valueString || '';
    }
  }

  /**
   * Handle change of css/xhtml extension value input
   * @param extValue - new extension value
   * @param extUrl - Util.RENDERING_STYLE_EXT_URL || Util.RENDERING_XHTML_EXT_URL
   */
  extChanged(extValue: string, extUrl: fhirPrimitives.url) {
    const value = (extValue ?? '').trim();
    if(this.extValObj[extUrl] === value) {
      return;
    }

    if(!this.elementTypeField) {
      return;
    }
    this.elementTypeField.extension = this.elementTypeField.extension ?? [];
    const ind = Util.findExtensionIndexByUrl(this.elementTypeField.extension, extUrl);
    let ext: fhir.Extension;
    this.extValObj[extUrl] = value;
    if(this.extValObj[extUrl]) {
      if(ind < 0) {
        ext = {url: extUrl};
        this.elementTypeField.extension.push(ext);
      }
      else {
        ext = this.elementTypeField.extension[ind];
      }
      ext.valueString = this.extValObj[extUrl];
    }
    else if(ind >= 0) { // Empty value, delete the extension.
      this.elementTypeField.extension.splice(ind, 1);
    }

    this.formProperty.parent.getProperty(this.elName)?.reset(this.elementTypeField, false);
  }
}
