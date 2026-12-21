/**
 * Define auto complete options
 */
import {
  Component,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  ElementRef,
  OnDestroy,
  AfterViewInit,
  SimpleChanges,
  OnChanges
} from '@angular/core';
import {Subscription} from 'rxjs';
import fhir from 'fhir/r4';
import {fhirPrimitives} from '../../../fhir';
import integer = fhirPrimitives.integer;
declare var LForms: any;

export interface FhirOptions {
  fhirServer: fhirPrimitives.url;
  valueSetUri: fhirPrimitives.uri;
  operation?: string;
  count?: number;
}
export interface LhcAutoCompleteOptions {
  url?: fhirPrimitives.url;
  matchListValue?: boolean;
  maxSelect?: integer;
  suggestionMode?: integer;
  autocomp?: boolean;
  showListOnFocusIfEmpty?: boolean;
  sort?: boolean;
  fhir?: boolean;
  search?: (element, count) => Promise<any>;
  toolTip?: string;
}

export interface AutoCompleteOptions {
  acOptions: LhcAutoCompleteOptions;
  fhirOptions?: FhirOptions;
}
export interface AutoCompleteResult {
/**
 * Define result item for auto complete results
 */
  title: string;
  id: string;
}
@Component({
  standalone: true,
  selector: 'lfb-auto-complete',
  template: `
    <input #ac [attr.id]="elId" type="text" autocomplete="off" class="form-control form-control-sm"/>
  `
})
export class AutoCompleteComponent implements AfterViewInit, OnChanges, OnDestroy {

  static _serialNumber = 0;
  subscriptions: Subscription [] = [];
  @Input()
  model: fhir.Coding;
  @Input()
  options: AutoCompleteOptions;

  @Output()
  removed = new EventEmitter<fhir.Coding>();
  @Output()
  selected = new EventEmitter<fhir.Coding>();

  @ViewChild('ac') acElementRef: ElementRef;
  el: HTMLInputElement;
  autoComp: any;
  elId: string;
  autoCompleteEventsUnsubscribe: () => void;

  constructor() {
    this.elId = 'lfb-auto-complete-' + AutoCompleteComponent._serialNumber++;
  }

  /** Apply incoming options or coding values after the autocomplete has been initialized.
   * @param changes - The changed properties.
   */
  ngOnChanges(changes: SimpleChanges) {
    if (!this.autoComp) {
      return;
    }
    if (changes.options) {
      this.resetAutocomplete();
    } else if (changes.model && (changes.model.previousValue?.display !== this.model?.display ||
        changes.model.previousValue?.code !== this.model?.code)) {
      this.syncModel();
    }
  }

  ngAfterViewInit() {
    this.el = this.acElementRef.nativeElement;
    this.resetAutocomplete();
  }

  /**
   * Reset auto-completer with updated options.
   */
  resetAutocomplete() {
    this.destroyAutocomplete();
    if(this.options?.fhirOptions) {
      this.options.acOptions.fhir = true;
      this.options.acOptions.url = this.createValueSetUrl(this.options.fhirOptions);
    }
    this.autoComp = new LForms.Def.Autocompleter.Search(this.el.id, this.options.acOptions.url, this.options.acOptions);
    this.syncModel();

    this.autoCompleteEventsUnsubscribe = LForms.Def.Autocompleter.Event.observeListSelections(this.el.id, (data) => {
      if(data.removed) {
        this.removed.emit(this.autoComp.getItemData(data.final_val));
      }
      else if(this.options.acOptions.maxSelect === 1 && !(data.final_val?.trim())) {
        this.removed.emit(null);
      }
      else if(data.used_list) {
        const coding = this.autoComp.getItemData(data.final_val);
        this.selected.emit(this.convertLHCCoding(coding));
      }
      else {
        const prevDisplay = this.model?.display;
        if(prevDisplay && prevDisplay !== data.final_val.trim()) {
          const display = data.final_val?.trim();
          let coding: fhir.Coding = null;
          if(display) {
            coding = {code: display.replace(/\s+/g, '_'), display};
          }
          this.selected.emit(coding);
        }
      }
    });
  }

  /**
   * Display the bound coding and synchronize the autocomplete selection without emitting a user edit.
   */
  private syncModel(): void {
    const label = this.model?.display || this.model?.code || '';
    this.autoComp.setFieldVal(label, false);
    if (label) {
      this.autoComp.storeSelectedItem(label, this.model.code);
    } else if (this.autoComp.clearStoredSelection) {
      // Older LHC-Forms autocompleters (before autocomplete-lhc 18.4.0) lack this method.
      this.autoComp.clearStoredSelection();
    }
  }

  /**
   * Map internal format of an element from ValueSet expansion list, to fhir.Coding
   * @param lhcCoding - Selected object from Internal auto-complete selection.
   */
  convertLHCCoding(lhcCoding: any): fhir.Coding {
    if(!lhcCoding) {
      return null;
    }
    const coding: fhir.Coding = {};
    if(lhcCoding.code) {
      coding.code = lhcCoding.code;
    }
    if(lhcCoding.text) {
      coding.display = lhcCoding.text;
    }
    if(lhcCoding.code_system) {
      coding.system = lhcCoding.code_system;
    }
    return coding;
  }

  /**
   * Format url of the server request based on the request options.
   * @param fhirOptions - Options to make a request to FHIR server.
   */
  createValueSetUrl(fhirOptions: FhirOptions): fhirPrimitives.url {
    let ret = null;
    if(fhirOptions.fhirServer) {
      const baseUrl = fhirOptions.fhirServer.endsWith('/') ? fhirOptions.fhirServer : fhirOptions.fhirServer + '/';
      const url = new URL('ValueSet/'+fhirOptions.operation, baseUrl);
      if(fhirOptions.valueSetUri)  {
        // The valueSetUri is already encoded. URLSearchParams.set() encodes it again. Decode the original.
        url.searchParams.set('url', decodeURIComponent(fhirOptions.valueSetUri));
      }
      ret = url.toString();
    }
    return ret;
  }


  /**
   * Destroy autocomplete.
   * Make sure to reset value
   */
  destroyAutocomplete() {
    if(this.autoCompleteEventsUnsubscribe) {
      this.autoCompleteEventsUnsubscribe();
      this.autoCompleteEventsUnsubscribe = null;
    }
    if(this.autoComp) {
      this.autoComp.setFieldVal('', false); // autoComp.destroy() does not clear the input box for single-select
      this.autoComp.destroy();
      this.autoComp = null;
    }
  }

  /**
   * Clean up before destroy.
   * Destroy autocomplete, unsubscribe all subscriptions.
   */
  ngOnDestroy() {
    this.destroyAutocomplete();
    this.subscriptions.forEach((s) => {
      if(s) {
        s.unsubscribe();
      }
    });
  }
}
