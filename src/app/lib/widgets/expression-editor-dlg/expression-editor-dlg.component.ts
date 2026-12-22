import { ExpressionEditorModule } from '@lhncbc/expression-editor/ngx-expression-editor';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import type { ExpressionValueType } from '@lhncbc/expression-editor/ngx-expression-editor';

@Component({
  imports: [ExpressionEditorModule],
  selector: 'lfb-expression-editor-dlg',
  // eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection -- Callers assign the questionnaire and linkId directly to the modal instance after opening it.
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './expression-editor-dlg.component.html',
  styles: [
    `::ng-deep .modal-dialog {
      margin: 0;
      min-width: 100%;
      min-height: 100%;
    }`
  ]
})
export class ExpressionEditorDlgComponent {
  private activeModal = inject(NgbActiveModal);

  linkId:string;
  expressionUri = "Output Expression";
  expressionValueType: ExpressionValueType = 'valueExpression';
  expressionParentIndex: number | null = null;
  userExpressionChoices: string;
  questionnaire:any;
  // Display the Expression Editor sections
  display: any;
  expressionLabel: string;

  /**
   * Close the Expression Editor modal dialog.
   */
  closeExpressionEditorDialog() {
    this.activeModal.close(false);
  }

  /**
   * Show a preview of the output questionnaire under the expression editor.
   */
  onSaveExpressionEditor(fhirResult): void {
    const fhirPreview = JSON.stringify(fhirResult, null, 2);

    this.activeModal.close(fhirResult);
  }
}
