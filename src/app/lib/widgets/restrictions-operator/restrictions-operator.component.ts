import { NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap';
import { Component, EventEmitter, OnInit, Output, ViewChild, inject } from '@angular/core';
import {NgModel, FormsModule} from '@angular/forms';
import {FormProperty, PropertyGroup} from '@lhncbc/ngx-schema-form';
import {SelectComponent} from '../select/select.component';
import {RestrictionsComponent} from '../restrictions/restrictions.component';
import {RestrictionOperatorService} from '../../../services/restriction-operator.service';
import {fhirPrimitives} from '../../../fhir';

/**
 * Used to get acceptance from parent component. The parent should subscribe to service
 * and set reject to true to cancel the change.
 */
export interface AcceptChange {
  newValue: string,
  oldValue: string,
  source: FormProperty,
  reject: boolean
}


/**
 * Restriction pull down list. Operates based data type selected.
 */
@Component({
  imports: [FormsModule, NgbPopoverModule],
  selector: 'lfb-restrictions-operator',
  templateUrl: './restrictions-operator.component.html',
  styleUrls: ['./restrictions-operator.component.css']
})
export class RestrictionsOperatorComponent extends SelectComponent implements OnInit {
  private operatorService = inject(RestrictionOperatorService);

  options: {extUrl: string, display: string}[];
  model: string;
  disable = false;
  @Output()
  rejectChange = new EventEmitter<{reject: boolean}>();
  @ViewChild('mySelect', {static: true, read: NgModel}) mySelect: NgModel;

  /** Keep the operator selection and its available options in sync with the restriction rows. */
  ngOnInit() {
    super.ngOnInit();
    // Set model based on the property value.
    this.subscriptions.push(this.formProperty.valueChanges.subscribe((opt) => {
      this.model = opt;
      this.clearUnavailableModel();
      this.widgetChangeDetector.markForCheck();
    }));

    // Select options list based on type.
    this.subscriptions.push(this.formProperty.root.getProperty('type').valueChanges.subscribe((type) => {
      this.options = RestrictionsComponent.typeToOptions[type];
      this.clearUnavailableModel();
      this.widgetChangeDetector.markForCheck();
    }));

    // A sibling row can claim or release an operator while this row stays selected.
    this.subscriptions.push(this.formProperty.parent.parent.valueChanges.subscribe(() => {
      this.widgetChangeDetector.markForCheck();
    }));
  }

  /**
   * Get operators for the current item type, retaining this row's selection and
   * excluding other operators selected in another row.
   * MIME type restrictions can be repeated for attachment items.
   * @returns Available operator options with their extension URLs and display labels,
   * or an empty array when no options are defined for the current item type.
   */
  get availableOptions(): {extUrl: string, display: string}[] {
    const otherOperators = new Set(
      (this.formProperty.parent.parent.properties as PropertyGroup[])
        .filter((row) => row !== this.formProperty.parent)
        .map((row) => row.getProperty('operator').value)
    );
    const attachment = this.formProperty.root.getProperty('type').value === 'attachment';
    return (this.options || []).filter((option) => {
      const operator = this.getOption(option.extUrl);
      return operator === this.model || (attachment && operator === 'mimeType') || !otherOperators.has(operator);
    });
  }

  /**
   * Clear an operator that is not offered for the current item type. Array rows
   * can receive the schema enum's first value after the type subscription runs,
   * so validation is required from both subscriptions.
   */
  private clearUnavailableModel(): void {
    const modelIsAvailable = this.options?.some((option) => {
      return this.getOption(option.extUrl) === this.model;
    });
    if(this.model && this.options && !modelIsAvailable) {
      this.model = null;
      this.formProperty.setValue(null, false);
    }
  }

  /**
   * Handle model change event.
   * @param event - Angular event object.
   * @param alertSelected - Popover template reference to show alert message.
   */
  modelChanged(event, alertSelected) {
    // Setup acceptance info for any controlling component.
    const rejectChange: AcceptChange = {newValue: event, oldValue: this.model, source: this.formProperty, reject: false};
    this.operatorService.next(rejectChange); // Listener will change reject flag to reject.
    if(rejectChange.reject) {
      // Restore previous value and display alert.
      // Angular encodes [ngValue] options; restore through the control rather than a raw DOM value.
      this.mySelect.control.setValue(this.model, {emitEvent: false, emitViewToModelChange: false});
      alertSelected.open();
    }
    else {
      alertSelected.close();
      this.model = event;
      this.formProperty.setValue(this.model, false);
    }
    return this.model;
  }

  /**
   * Return option based on uri.
   * @param extUrl - FHIR extension uri.
   */
  getOption(extUrl: fhirPrimitives.url) {
    return RestrictionsComponent.extUrlToOptionsMap[extUrl];
  }
}
