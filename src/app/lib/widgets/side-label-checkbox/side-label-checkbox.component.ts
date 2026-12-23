/**
 * Customize checkbox
 */
import { MatTooltipModule } from '@angular/material/tooltip';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { ReactiveFormsModule } from '@angular/forms';
import { AsyncPipe } from '@angular/common';
import {Component, Input, OnInit} from '@angular/core';
import {CheckboxWidget} from '@lhncbc/ngx-schema-form';
import {faInfoCircle} from '@fortawesome/free-solid-svg-icons';

@Component({
  imports: [MatTooltipModule, FaIconComponent, ReactiveFormsModule, AsyncPipe],
  selector: 'lfb-side-label-checkbox',
  template: `@if (schema.type !== 'array') {
  @let value = formProperty.valueChanges | async;
  <div class="widget row m-0">
    @if (!nolabel && schema.title) {
      <label [attr.for]="id" class="form-check-label {{labelWidthClass}}">
        {{ schema.title }}
        @if (schema.description) {
          <div tabindex="0" class="btn border-0 m-0 p-0"
            [attr.aria-label]="'Tooltip for '+schema.title+': '+schema.description" [matTooltip]="schema.description">
            <fa-icon [icon]="faInfo"></fa-icon>
          </div>
        }
      </label>
    }
    <input [formControl]="control" name="{{name}}"
      [attr.id]="id" [indeterminate]="value !== false && value !== true"
      type="checkbox" [attr.disabled]="schema.readOnly ? '' : null">
  </div>
}`,
  styles: [`
    input {
      margin-top: 0.5rem;
    }
  `]
})
export class SideLabelCheckboxComponent  extends CheckboxWidget implements OnInit {
  @Input()
  labelWidthClass: string;
  @Input()
  nolabel = false;
  faInfo = faInfoCircle;

  ngOnInit() {
    const widget = this.formProperty.schema.widget;
    // Input is priority followed by widget definition and default
    this.labelWidthClass =
      this.labelWidthClass
        ? this.labelWidthClass
        : (widget.labelWidthClass
          ? widget.labelWidthClass
          : 'col-sm');
  }

}
