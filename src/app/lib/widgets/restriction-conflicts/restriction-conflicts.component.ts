import {Component, Input, inject} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {QuestionnaireRestrictionIssue} from '../../../services/restriction-validation.service';

/** List affected questions in import, Preview, and export warnings. */
@Component({
  selector: 'lfb-restriction-conflicts',
  template: `
    <div class="table-responsive">
      <table class="table table-sm mb-0">
        <caption class="visually-hidden">Questions with restriction validation errors</caption>
        <thead><tr><th scope="col">Question</th><th scope="col">Restriction issue</th></tr></thead>
        <tbody>
          @for (conflict of conflicts; track $index) {
            <tr>
              <th scope="row" class="fw-normal text-break">
                {{conflict.item.text || 'Untitled question'}}
                <div class="small">linkId: {{conflict.item.linkId || '(missing)'}}</div>
              </th>
              @if (conflict.kind !== 'pair') {
                <td>{{conflict.message}}</td>
              } @else {
              <td>Minimum {{conflict.minimumOperator === 'minLength' ? 'length' : 'value'}}
                <strong>{{conflict.minimum}}</strong> exceeds maximum
                <strong>{{conflict.maximum}}</strong>.</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `
})
export class RestrictionConflictsComponent {
  @Input() conflicts: QuestionnaireRestrictionIssue[] = [];
}

/** Continuing acknowledges errors and preserves both restriction values. */
@Component({
  selector: 'lfb-restriction-conflict-dlg',
  imports: [RestrictionConflictsComponent],
  template: `
    <div class="modal-header bg-primary">
      <h4 id="restrictionConflictTitle" class="modal-title text-white">{{hasInputErrors ? 'Invalid restrictions' : 'Conflicting restrictions'}}</h4>
    </div>
    <div class="modal-body">
      @if (hasInputErrors) {
        <p>These questions have restriction errors.
          The original values will be retained if you continue.
          @if (hasNumericErrors) { Some values are not valid FHIR. }</p>
      } @else {
        <p>These questions have minimum restrictions greater than their maximum restrictions.
          Both values will be retained if you continue.</p>
      }
      @if (action === 'import') {
        <p>You can correct these errors after importing.</p>
      } @else if (action === 'preview') {
        <p>These errors may affect how the form behaves in Preview.</p>
      } @else {
        <p>The exported questionnaire will contain these validation errors.</p>
      }
      <lfb-restriction-conflicts [conflicts]="conflicts" />
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-secondary" (click)="activeModal.dismiss()">Cancel</button>
      <button type="button" class="btn btn-primary" (click)="activeModal.close(true)">
        {{action === 'import' ? 'Continue import' : action === 'preview' ? 'Preview anyway' : 'Export anyway'}}
      </button>
    </div>
  `
})
export class RestrictionConflictDlgComponent {
  activeModal = inject(NgbActiveModal);
  @Input() conflicts: QuestionnaireRestrictionIssue[] = [];
  @Input() action: 'import' | 'preview' | 'export' = 'import';

  get hasNumericErrors(): boolean { return this.conflicts.some(issue => issue.kind === 'numeric'); }
  get hasInputErrors(): boolean { return this.conflicts.some(issue => issue.kind !== 'pair'); }
}
