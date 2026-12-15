/**
 * An input box for enableWhen's source to search eligible source items listed in the tree.
 */
import { Component, OnInit, ViewChild, inject } from '@angular/core';
import {merge, Observable, Subject} from 'rxjs';
import {FormService} from '../../../services/form.service';
import {debounceTime, distinctUntilChanged, filter, map} from 'rxjs/operators';
import {TreeNode} from '@bugsplat/angular-tree-component';
import {faInfoCircle} from '@fortawesome/free-solid-svg-icons';
import {NgbHighlight, NgbTypeahead} from '@ng-bootstrap/ng-bootstrap';
import {LfbControlWidgetComponent} from '../lfb-control-widget/lfb-control-widget.component';
import {Util} from '../../util';
import {FormsModule, ReactiveFormsModule} from "@angular/forms";
import {LabelComponent} from "../label/label.component";
import {NgClass} from "@angular/common";
@Component({
  selector: 'lfb-choice',
  imports: [FormsModule, ReactiveFormsModule, NgbTypeahead, NgbHighlight, LabelComponent, NgClass],
  template: `
    <ng-template #rt let-r="result" let-t="term">
      <ngb-highlight [result]="r.name" [term]="t"></ngb-highlight>
    </ng-template>
    <div [ngClass]="{'row': labelPosition === 'left', 'm-0': true}">

      @if (!nolabel) {
        <lfb-label  [for]="id" [title]="schema.title" [helpMessage]="schema.description"></lfb-label>
      }
      @if (schema.type !== 'array') {
        <input
          name="{{name}}"
          [attr.id]="id"
          [attr.disabled]="schema.readOnly ? '' : null"
          type="text"
          [(ngModel)]="model"
          [ngbTypeahead]="search"
          [editable]="false"
          [inputFormatter]="inputFormatter"
          [resultFormatter]="resultListItemFormatter"
          class="form-control form-control-sm"
          (focus)="focus$.next($any($event).target.value)"
          (click)="click$.next($any($event).target.value)"
          (change)="validateQuestion()"
          (selectItem)="onSelect($event)"
          #instance="ngbTypeahead"
          popupClass="add-scrolling"
          >
      }

      @if (schema.readOnly) {
        <input name="{{name}}" type="hidden" [formControl]="control">
      }
    </div>
    `,
  styles: [
  ]
})
export class EnableWhenSourceComponent extends LfbControlWidgetComponent implements OnInit {
  private formService = inject(FormService);

  // Info icon.
  faInfo = faInfoCircle;
  nolabel = false;
  model: TreeNode;

  sources: TreeNode [];

  @ViewChild('instance') instance: NgbTypeahead;

  focus$ = new Subject<string>();
  click$ = new Subject<string>();

  /**
   * Search through text of the source items, with input string. For empty term, show all items.
   *
   * @param input$ - Observation for input string.
   */
  search = (input$: Observable<string>): Observable<TreeNode []> => {
    const debouncedText$ = input$.pipe(debounceTime(100), distinctUntilChanged());
    const clicksWithClosedPopup$ = this.click$.pipe(filter(() => !this.instance.isPopupOpen()));
    const inputFocus$ = this.focus$;

    return merge(debouncedText$, inputFocus$, clicksWithClosedPopup$).pipe(
      map(term => (term === '' ? this.sources
        : this.sources.filter(el => el.data.text.toLowerCase().indexOf(term.toLowerCase()) > -1)))
    );
  };


  /**
   * Initialize the component
   */
  ngOnInit(): void {
    super.ngOnInit();
    this.sources = this.formService.getSourcesExcludingFocusedTree();
    const value = this.formProperty.value; // Source is already assigned for this item.
    if (this.sources && this.sources.length > 0 && value) {
      const source = this.sources.find((el) => el.data.linkId === value);
      if (source) {
        this.model = source;
      }
    } else if (value === "" && this.formProperty.parent.value?.['__$answerType']?.trim()) {
      this.validateQuestion();
    }
    const sub = this.formProperty.valueChanges.subscribe((newValue) => {
      this.syncModelFromValue(newValue);
      this.widgetChangeDetector.markForCheck();
    });
    this.subscriptions.push(sub);

  }
  /**
   * Keep local typeahead model in sync with stored linkId.
   * @param value - Stored linkId value to sync from.
   */
  private syncModelFromValue(value: string): void {
    if (!value) {
      this.model = null;
      this.instance?.writeValue(this.model);
      return;
    }

    if (this.sources && this.sources.length > 0) {
      const source = this.sources.find((el) => el.data.linkId === value);
      if (source) {
        this.model = source;
        this.formProperty.searchProperty('__$answerType').setValue(source.data.type, true);
      }
    }
  }

  /**
   * Handle user selection event
   * @param $event - Source tree node object
   */
  onSelect($event): void {
    const previousType = this.formProperty.searchProperty('__$answerType').value;
    const nextType = $event.item.data.type;
    if(previousType && previousType !== nextType) {
      const previousAnswerField = Util.getAnswerFieldName(previousType);
      this.formProperty.parent.getProperty(previousAnswerField)?.setValue(null, false);
    }
    this.formProperty.setValue($event.item.data.linkId, false);
    this.formProperty.searchProperty('__$answerType').setValue(nextType, false);
  }


  /**
   * Format the input after selection
   * @param item - TreeNode object of the item.
   */
  inputFormatter(item: TreeNode): string {
    let ret: string;
    if (item && item.data) {
      ret = Util.getIndexPath(item).join('.') + ' - ' + item.data.text;
    }
    return ret;
  }


  /**
   * Format item in the results popup.
   * @param item - TreeNode object of the item.
   */
  resultListItemFormatter(item: TreeNode): string {
    let indent = '';
    let ret: string;
    if (item && item.data) {
      for (let i = 1; i < item.level; i++) {
        indent = indent + '  ';
      }
      ret = indent + Util.getIndexPath(item).join('.') + ' - ' + item.data.text;
    }
    return ret;
  }

  /**
   * Validates the state of a form property associated with a question model.
   * If 'this.model' is falsy, it sets 'this.model' to null. It clears the
   * current value of the form property by setting it to an empty string.
   * Finally, it triggers re-validation of the form property.
   */
  validateQuestion(): void {
    if (!this.model) {
      this.model = null;

      const enableWhenObj = this.formProperty.parent.value;
      enableWhenObj['question'] = '';
      enableWhenObj['operator'] = '';

      const answerType = this.formProperty.parent.getProperty('__$answerType').value;

      if (answerType && answerType !== "coding") {
        const answerKeyName = Util.getAnswerFieldName(answerType);
        if (answerKeyName && this.formProperty.parent.getProperty(answerKeyName).value) {
          enableWhenObj[answerKeyName] = '';
        }
      } else if (!answerType) {
        enableWhenObj['__$answerType'] = 'string';
      }

      this.formProperty.parent.setValue(enableWhenObj, false);
      this.formProperty.updateValueAndValidity();
    }
  }
}
