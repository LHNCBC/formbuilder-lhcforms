import { ReactiveFormsModule } from '@angular/forms';
import { NgClass } from '@angular/common';
import { LabelComponent } from '../label/label.component';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { Component, OnInit, AfterViewInit, OnDestroy } from '@angular/core';
import { StringComponent } from '../string/string.component';
import { faExclamationTriangle } from '@fortawesome/free-solid-svg-icons';

@Component({
  imports: [ReactiveFormsModule, NgClass, LabelComponent, FaIconComponent],
  selector: 'lfb-editable-link-id',
  templateUrl: './editable-link-id.component.html'
})
export class EditableLinkIdComponent extends StringComponent implements OnInit, AfterViewInit, OnDestroy {
  linkId;
  errorIcon = faExclamationTriangle;

  constructor() {
    super();
  }

  /**
   * Initialize the component
   */
  ngOnInit() {
    super.ngOnInit();
  }

  /**
   * Setup required observers
   */
  ngAfterViewInit() {
    super.ngAfterViewInit();

    const sub = this.formProperty.errorsChanges.subscribe((errors) => {
      this.errors = null;
      if(errors?.length) {
        // For some reason, errors have duplicates. Remove them.
        const errorsObj = {};
        errors.reduce((acc, error) => {
          if (error.path === "#linkId" && error.code !== "OBJECT_MISSING_REQUIRED_PROPERTY") {
            if (error.code !== "PATTERN" || (error.code === "PATTERN" && this.formProperty.value)) {
              if(!acc[error.code]) {
                acc[error.code] = error;
              }
            }
          }
          return acc;
        }, errorsObj);
        this.errors = Object.values(errorsObj).map((e: any) => {
            const modifiedMessage = null;
          return {code: e.code, originalMessage: e.message, modifiedMessage};
        });
      }
    });
    this.subscriptions.push(sub);
  }

}
