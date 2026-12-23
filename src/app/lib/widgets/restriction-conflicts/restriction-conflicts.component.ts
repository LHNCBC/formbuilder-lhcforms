import {Component, Input, inject, signal} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {QuestionnaireRestrictionIssue} from '../../../services/restriction-validation.service';

/** List affected questions in Preview and export warnings. */
@Component({
  selector: 'lfb-restriction-conflicts',
  template: `
    <div class="table-responsive">
      <table class="table table-sm mb-0">
        <caption class="visually-hidden">Questions with restriction validation errors</caption>
        <thead><tr><th scope="col">Question</th><th scope="col">Restriction</th><th scope="col">Issue</th></tr></thead>
        <tbody>
          @for (conflict of conflicts; track $index) {
            <tr>
              <th scope="row" class="fw-normal text-break">
                {{conflict.item.text || 'Untitled question'}}
                <div class="small">linkId: {{conflict.item.linkId || '(missing)'}}</div>
              </th>
              <td>{{conflict.name}}</td>
              <td>{{conflict.message}}</td>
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
        <p>These questions have restrictions that cannot be satisfied together.
          The original values will be retained if you continue.</p>
      }
      <p>The exported questionnaire will contain these validation errors.</p>
      <lfb-restriction-conflicts [conflicts]="conflicts" />
    </div>
    <div class="modal-footer">
      <button type="button" class="btn btn-secondary" (click)="activeModal.dismiss()">Cancel</button>
      <button type="button" class="btn btn-primary" (click)="activeModal.close(true)">
        Export anyway
      </button>
    </div>
  `
})
export class RestrictionConflictDlgComponent {
  activeModal = inject(NgbActiveModal);
  private readonly conflictList = signal<QuestionnaireRestrictionIssue[]>([]);

  /** Issues shown in the dialog and its table.
   * @returns The list of conflicts.
   */
  get conflicts(): QuestionnaireRestrictionIssue[] {
    return this.conflictList();
  }

  /**
   * Refresh the view when the export flow assigns issues through NgbModalRef.componentInstance.
   * @param issues - Restrictions reported for the questionnaire being exported.
   */
  @Input() set conflicts(issues: QuestionnaireRestrictionIssue[]) {
    this.conflictList.set(issues);
  }

  get hasNumericErrors(): boolean { return this.conflicts.some(issue => issue.kind === 'numeric'); }
  get hasInputErrors(): boolean { return this.conflicts.some(issue => issue.kind !== 'pair' && issue.kind !== 'valueLength'); }
}
