import { NgClass } from '@angular/common';
import { LabelComponent } from '../../label/label.component';
import { FormsModule } from '@angular/forms';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { Component, OnInit, AfterViewInit } from '@angular/core';
import {
  EXTENSION_URL_ANSWER_EXPRESSION,
  ANSWER_OPTION_METHOD_ANSWER_EXPRESSION
} from '../../../constants/constants';
import {ExpressionEditorComponent} from "../expression-editor.component";

@Component({
  imports: [NgClass, LabelComponent, FormsModule, FaIconComponent],
  selector: 'lfb-expression-editor',
  templateUrl: '../expression-editor.component.html',
  styleUrl: '../answer-expression.component.css'
})
export class AnswerExpressionComponent extends ExpressionEditorComponent implements OnInit, AfterViewInit {

  /**
   * Initialize the component
   */
  ngOnInit(): void {
    super.ngOnInit();
    let sub = this.formProperty.searchProperty('__$answerOptionMethods').valueChanges.subscribe((value) => {
      if(this.formService.loading) {
        return;
      }
      if(value === ANSWER_OPTION_METHOD_ANSWER_EXPRESSION ) {
        this.extensionsService.updateExtension(this.extension);
      }
      else {
        this.extensionsService.removeExtensionsByUrl(EXTENSION_URL_ANSWER_EXPRESSION);
      }
    });
    this.subscriptions.push(sub);

    sub = this.modelService.modelInitialized$.subscribe((model) => {
      this.init();
    });
    this.subscriptions.push(sub);
  };
}

