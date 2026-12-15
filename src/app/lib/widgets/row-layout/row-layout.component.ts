/**
 * For layout of fields in rows. Field width could be entire 12 columns (bootstrap grid size),
 * in which case next field starts on next line.
 */
import { NgClass } from '@angular/common';
import { AppFormElementComponent } from '../form-element/form-element.component';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { NgbCollapseModule } from '@ng-bootstrap/ng-bootstrap';
import {Component, inject, OnInit} from '@angular/core';
import {GridComponent} from '../grid.component/grid.component';
import {faAngleDown, faAngleUp} from '@fortawesome/free-solid-svg-icons';
import {FormService} from '../../../services/form.service';
import {SharedObjectService} from "../../../services/shared-object.service";

@Component({
  imports: [NgClass, AppFormElementComponent, FaIconComponent, NgbCollapseModule],
  selector: 'lfb-row-layout',
  template: `
    @for (field of basicVisibleFields; track field.field) {
      <div [ngClass]="gridClass(field)" class="lfb-row" [class.lfb-row-object]="getWidgetId(field.field) === 'lfb-object'">
        <lfb-form-element [formProperty]="getShowFieldProperty(field)"></lfb-form-element>
      </div>
    }
    @if(advancedVisibleFields?.length) {
      <div class="d-flex pt-3">
        <button type="button" class="btn btn-link text-decoration-none ps-0 fw-bold" (click)="collapse.toggle()"
              [attr.aria-expanded]="!collapseAdvanced"
              aria-controls="advancedFields"
          >Advanced fields <fa-icon [icon]="collapseAdvanced ? faDown : faUp" aria-hidden="true"></fa-icon>
        </button>
      </div>
      <div #collapse="ngbCollapse" [(ngbCollapse)]="collapseAdvanced" (ngbCollapseChange)="handleAdvPanelCollapse($event)" id="advancedFields">
        <hr>
        @for (field of advancedVisibleFields; track field.field) {
          <div [ngClass]="gridClass(field)" class="lfb-row" [class.lfb-row-object]="getWidgetId(field.field) === 'lfb-object'">
            <lfb-form-element [formProperty]="getShowFieldProperty(field)"></lfb-form-element>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .lfb-row {
      border-bottom: lightgrey solid 1px;
      padding: 2px 0 2px 0;
    }
    .lfb-row:hover {
      background-color: lightgoldenrodyellow;
    }
    .lfb-row.lfb-row-object:hover {
      background-color: transparent;
    }
    .hideRow {
      border: none !important;
      padding: 0 !important;
      display: none;
    }
  `]
})
export class RowLayoutComponent extends GridComponent implements OnInit {

  widgetId: string;
  basicRows: any = [];
  advancedRows: any = [];
  basicVisibleFields: any [] = [];
  advancedVisibleFields: any [] = [];

  collapseAdvanced = true;
  faUp = faAngleUp;
  faDown = faAngleDown;
  formService = inject(FormService);
  modelService = inject(SharedObjectService);

  /**
   * Initialize
   */
  ngOnInit() {
    this.widgetId = this.formProperty.schema.formLayout.targetPage;
    // Read rows from schema layout
    this.basicRows = this.formProperty.schema.formLayout.basic || [];
    this.advancedRows = this.formProperty.schema.formLayout.advanced || [];
    this.collapseAdvanced = (this.formService.isFocusNodeHasError()) ? false : !!this.formService[this.widgetId];
    let sub = this.formProperty.valueChanges.subscribe((val) => {
      if(this.formService.loading) {
        return;
      }
      this.init();
    });
    this.subscriptions.push(sub);

    sub = this.modelService.modelInitialized$.subscribe((model) => {
      this.init();
    });
    this.subscriptions.push(sub);
  }

  /**
   * Initialize visible fields
   */
  init() {
    this.basicVisibleFields = this.getVisibleFields(this.basicRows);
    this.advancedVisibleFields = this.getVisibleFields(this.advancedRows);
    this.layoutChangeDetector.markForCheck();
  }

  /**
   * Get visible fields from form the list of rows. The rows are typically
   * specified in /src/assets/*-layout.json files.
   *
   * @param rows - An array defined in layout file.
   * @return - Array of fields, after filtering out non-visible.
   */
  getVisibleFields(rows) {
    const ret = [];
    rows.forEach((row) => {
      const fields = this.getShowFields(row);

      if(fields) {
        ret.push(...fields);
      }
    });
    return ret;
  }


  /**
   * Handle advance panel collapse/expand button.
   */
  handleAdvPanelCollapse(event: boolean) {
    this.collapseAdvanced = event;
    if(this.widgetId in this.formService) {
      this.formService[this.widgetId] = event;
    }
  }

  /**
   * Check to see if it is a hidden field. Intended to apply hideRow class.
   * @param field - Field id.
   */
  isHidden(field): boolean {
    return this.getWidgetId(field) === 'hidden';
  }
}
