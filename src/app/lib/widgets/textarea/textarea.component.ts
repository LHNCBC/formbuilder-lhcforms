import { ReactiveFormsModule } from '@angular/forms';
import { NgClass } from '@angular/common';
import { LabelComponent } from '../label/label.component';
import { LfbDisableControlDirective } from '../../directives/lfb-disable-control.directive';
import { Component } from '@angular/core';
import {StringComponent} from '../string/string.component';

@Component({
  imports: [ReactiveFormsModule, NgClass, LabelComponent, LfbDisableControlDirective],
  selector: 'lfb-textarea',
  templateUrl: './textarea.component.html',
  styleUrls: ['./textarea.component.css']
})
export class TextAreaComponent extends StringComponent {

}
