/**
 * Customize layout of checkbox from ngx-schema-form.
 */
import { ReactiveFormsModule } from '@angular/forms';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { AsyncPipe } from '@angular/common';
import { Component, Input } from '@angular/core';
import {CheckboxWidget} from '@lhncbc/ngx-schema-form';
import {faInfoCircle} from '@fortawesome/free-solid-svg-icons';

@Component({
  imports: [ReactiveFormsModule, MatTooltipModule, FaIconComponent, AsyncPipe],
  selector: 'lfb-checkbox',
  template: `<div class="widget">
	  @let value = formProperty.valueChanges | async;
	  @if (schema.type !== 'array') {
	    <div [attr.class]="'form-check '+lfbClass">
	      <input class="form-check-input" [formControl]="control" name="{{name}}"
	        [attr.id]="id" [indeterminate]="value !== false && value !== true"
	        type="checkbox" [attr.disabled]="schema.readOnly ? '' : null">
	      @if (schema.readOnly) {
	        <input name="{{name}}" type="hidden" [formControl]="control">
	      }
	      @if (!nolabel && schema.title) {
	        <label [attr.for]="id" class="form-check-label control-label">
	          {{ schema.title }}
	          @if (schema.description) {
	            <div tabindex="0"
	              class="btn border-0 m-0 p-0"
	              [attr.aria-label]="'Tooltip for '+schema.title+': '+schema.description"
	              [matTooltip]="schema.description">
	              <fa-icon [icon]="faInfo"></fa-icon>
	            </div>
	          }
	        </label>
	      }
	    </div>
	  }
	  @if (schema.type==='array') {
	    @for (option of schema.items.oneOf; track option[0]) {
	      <div class="checkbox">
	        <label class="horizontal control-label">
	          <input name="{{name}}"
	            value="{{option.enum[0]}}" type="checkbox"
	            [attr.disabled]="schema.readOnly ? '' : null"
	            (change)="onCheck($event.target)"
	            [attr.checked]="checked[option.enum[0]] ? true : null"
	            [attr.id]="id + '.' + option.enum[0]"
	            >
	          {{option.description}}
	        </label>
	      </div>
	    }
	  }
	</div>`
})
export class CheckboxComponent extends CheckboxWidget {
  @Input()
  nolabel = false;
  faInfo = faInfoCircle;
  @Input()
  lfbClass = 'text-center';
}
