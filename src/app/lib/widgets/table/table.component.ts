/**
 * Component to display array of object fields in a table format with field names at the top,
 * add button at the bottom, delete button for each row, label for the table at the left etc.
 *
 * It is optionally controlled by a boolean widget above the table.
 *
 * An optional selection column is provided to select rows with either radio buttons or checkboxes. For example,
 * It could be used as selection of rows for defaults in answer options table.
 * The checkbox selections are captured in an array of boolean values, while index of radio selection is captured
 * in an integer variable.
 */

import { BooleanControlledComponent } from '../boolean-controlled/boolean-controlled.component';
import { CommonModule } from '@angular/common';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { LabelComponent } from '../label/label.component';
import { TitleComponent } from '../title/title.component';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NgbCollapseModule, NgbDropdownModule, NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap';
import { AppFormElementComponent } from '../form-element/form-element.component';
import { FormsModule } from '@angular/forms';
import { IsDisabledPipe } from '../../pipes/is-disabled.pipe';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef, inject,
  OnChanges,
  OnInit, Renderer2,
  SimpleChanges
} from '@angular/core';
import {ArrayProperty, FormProperty, ObjectProperty, PropertyGroup} from '@lhncbc/ngx-schema-form';
import {faPlusCircle, faTrash, faAngleDown, faAngleRight, faUpLong, faDownLong, faEdit} from '@fortawesome/free-solid-svg-icons';
import {Util} from '../../util';
import {LfbArrayWidgetComponent} from '../lfb-array-widget/lfb-array-widget.component';
import {Observable, of, Subscription} from 'rxjs';
import {faExclamationTriangle, faLink} from '@fortawesome/free-solid-svg-icons';
import { TableService, TableStatus } from 'src/app/services/table.service';
import { DialogService } from 'src/app/services/dialog.service';
import { MessageType } from '../message-dlg/message-dlg.component';

export interface TableAddMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  title?: string;
}

export const TABLE_TEMPLATE_IMPORTS = [
  BooleanControlledComponent,
  CommonModule,
  FaIconComponent,
  LabelComponent,
  TitleComponent,
  MatTooltipModule,
  NgbCollapseModule,
  NgbDropdownModule,
  NgbPopoverModule,
  AppFormElementComponent,
  FormsModule,
  IsDisabledPipe,
];

@Component({
  imports: TABLE_TEMPLATE_IMPORTS,
  selector: 'lfb-table',
  templateUrl: './table.component.html', // Use separate files for possible reuse from a derived class
  styleUrls: ['./table.component.css']
})
export class TableComponent extends LfbArrayWidgetComponent implements OnInit, AfterViewInit, DoCheck, OnChanges {
  errors: {code: string, originalMessage: string, modifiedMessage: string} [] = null;
  static seqNum = 0;
  // Icons for buttons.
  faAdd = faPlusCircle;
  faRemove = faTrash;
  faRight = faAngleRight;
  faDown = faAngleDown;
  faMoveDown = faDownLong;
  faMoveUp = faUpLong;
  faEdit = faEdit;

  addEditAction = false;
  warningIcon = faExclamationTriangle;
  linkIcon = faLink;

  includeErrorColumn = false;
  showErrorTypeList = [];
  showErrorObject;
  includeStatusColumn = false;

  dataType = "string";
  includeActionColumn = false;
  isCollapsed = false;
  addButtonLabel = 'Add'; // Default label
  addMenuItems: TableAddMenuItem[] = [];
  /** A nonempty message suspends row actions and announces the pending operation. */
  pendingActionMessage = '';
  noCollapseButton = false;
  noTableLabel = false;
  noHeader = false;
  // Flag to control hiding of add/remove buttons.
  singleItem = false;
  addDefaultItemIfEmpty = true; // Flag to control whether to add default empty row when array is empty
  keyField = 'type'; // Key property of the object, based on which some fields could be hidden/shown.
  booleanControlledOption = false;
  booleanControlled = false;
  tableId = 'tableComponent'+TableComponent.seqNum++;

  // Row selection variables. Selections can be checkboxes or radio buttons.
  selectionRadio = -1; // Store array index of the radio button selection.
  selectionCheckbox: boolean [] = []; // Store an array of selected rows. Unselected elements are nulls or false.
  rowSelectionType = null; // 'radio' or 'checkbox'
  rowSelection = false; // If a row selection column is displayed. Default is no column.

  hideHeaderAriaLabel = true;

  renderer = inject(Renderer2);
  cdr = inject(ChangeDetectorRef);
  tableService = inject(TableService);
  dialogService = inject(DialogService);

  tableStatus: TableStatus;
  elementRef = inject(ElementRef);
  deleteConfirmButtons = [
    {label: 'Cancel', value: 'cancel'},
    {label: 'Delete', value: 'delete'}
  ];

  // Used to store the indexes of rows to be hidden.
  // Hiding is only for display purpose. The rows are still present in the form property.
  _hideRows: Set<number> = new Set<number>();

  isReordering = false;

  constructor() {
    super();
  }
  /**
   * Make sure at least one row is present for zero length array?
   */
  ngDoCheck(): void {
    if (this.addDefaultItemIfEmpty && this.formProperty.properties.length === 0 && this.booleanControlledOption) {
      this.addItem();
    }
    this.includeActionColumn = this.shouldIncludeActionColumn();
    this.includeStatusColumn = this.shouldIncludeStatusColumn();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if(this.booleanControlled) {
      this.booleanControlledOption = !Util.isEmpty(this.formProperty.value);
    }
  }


  /**
   * Initialize
   */
  ngOnInit() {
    super.ngOnInit();
    const widget = this.formProperty.schema.widget;
    this.addButtonLabel = widget && widget.addButtonLabel
      ? widget.addButtonLabel : 'Add';

    this.addEditAction = widget && widget.addEditAction || false;
    if(widget?.addDefaultItemIfEmpty !== undefined) {
      this.addDefaultItemIfEmpty = widget.addDefaultItemIfEmpty !== false;
    }
    this.noTableLabel = !!widget.noTableLabel;
    this.noCollapseButton = !!widget.noCollapseButton;
    this.singleItem = !!widget.singleItem;
    this.booleanControlled = !!widget.booleanControlled;
    if(widget.booleanControlled) {
      this.booleanControlledOption = !!widget.booleanControlledOption;
    }

    this.includeStatusColumn = this.shouldIncludeStatusColumn();


    this.booleanControlledOption = this.booleanControlledOption || !Util.isEmpty(this.formProperty.value);

    if(widget.rowSelection) {
      this.rowSelection = widget.rowSelection;
      this.rowSelectionType = widget.rowSelectionType || 'radio'; // Defaults to radio buttons.
    }
    this.selectionRadio = -1;
    this.selectionCheckbox = [];

    this.handleErrorColumnVisibility(widget);
  }

  /**
   * Manages the visibility of the error column based on the `schema.widget` configuration for
   * the given property.
   * @param widget - The widget configuration for the property.
   */
  handleErrorColumnVisibility(widget: any): void {
    if (this.dataType) {
      this.showErrorTypeList = widget?.showErrorTypeList || [];

      if (this.showErrorTypeList.length) {
        this.includeErrorColumn = this.showErrorTypeList.some(errorType =>
          errorType.type === this.dataType
        );

        this.showErrorObject = this.showErrorTypeList.find(errorType => errorType.type === this.dataType);
      }
    }
  }

  /**
   * Indicates whether the table should reserve an action column.
   */
  shouldIncludeActionColumn(): boolean {
    return (this.formProperty.properties as FormProperty[]).length > 0;
  }

  /**
   * Indicates whether the table should reserve a status column.
   */
  shouldIncludeStatusColumn(): boolean {
    return !!this.formProperty.schema.widget?.showLinkStatus;
  }

  /**
   * Indicates whether fixed-width columns follow the configured data fields.
   */
  hasTrailingColumns(): boolean {
    const hasSelectionColumn =
      (this.rowSelectionType === 'radio' || this.rowSelectionType === 'checkbox') &&
      this.id !== 'answerOption';

    return hasSelectionColumn || this.includeActionColumn ||
      this.includeStatusColumn || this.includeErrorColumn;
  }

  /**
   * Initialize setting up observers.
   */
  ngAfterViewInit() {
    super.ngAfterViewInit();

    const singleItemEnableSource = this.formProperty.schema.widget ?
      this.formProperty.schema.widget.singleItemEnableSource : null;
    const multipleSelectionEnableSource = this.formProperty.schema.widget ?
      this.formProperty.schema.widget.multipleSelectionEnableSource : null;
    // Although intended to be source agnostic, it is mainly intended for 'repeats' field as source.
    // For example, when repeats is false, The initial field is only one row.
    // The requirement is:
    // . When source is false, hide add/remove buttons.
    // . Source if present and is true means show the buttons.
    // . Absence of source condition means the default behavior which is show the buttons.
    let prop = singleItemEnableSource ? this.formProperty.searchProperty(singleItemEnableSource) : null;
    let subscription: Subscription;
    if (prop) {
      subscription = prop.valueChanges.subscribe((newValue) => {
        if (newValue === false) {
          // If already has multiple items in the array, remove all items except first one.
          if (+this.formProperty.properties.length > 1) {
            this.formProperty.properties = (this.formProperty.properties as FormProperty[]).slice(0, 1);
            this.formProperty.updateValueAndValidity(false, true);
          }
        }
        this.singleItem = !newValue;
        this.noCollapseButton = this.singleItem;
        if(this.rowSelection) {
          this.rowSelectionType = this.singleItem ? 'radio' : 'checkbox';
        }
        this.cdr.markForCheck();
      });
      this.subscriptions.push(subscription);
    }

    prop = multipleSelectionEnableSource ? this.formProperty.searchProperty(multipleSelectionEnableSource) : null;
    if (prop) {
      subscription = prop.valueChanges.subscribe((newValue) => {
        if (newValue === false && this.rowSelection) {
          this.rowSelectionType = 'radio';
        }
        else if(newValue && this.rowSelection) {
          this.rowSelectionType = 'checkbox';
        }
        this.cdr.markForCheck();
      });
      this.subscriptions.push(subscription);
    }

    const keyField = this.formProperty.findRoot().schema.widget.keyField;
    if (keyField) {
      this.keyField = keyField;
    }
    // Lookout for any changes to key field
    subscription = this.formProperty.searchProperty(this.keyField)?.valueChanges.subscribe((newValue) => {
      const showFields = this.getShowTableFields();
      this.noHeader = showFields.some((f) => f.noHeader);
      this.cdr.markForCheck();
    });

    this.subscriptions.push(subscription);

    subscription = this.formProperty.valueChanges.subscribe((newValue) => {
      this.booleanControlledOption = this.booleanControlledOption || !Util.isEmpty(newValue);

      const widget = this.formProperty.schema.widget;
      const type = this.formProperty.findRoot().getProperty('type');
      if (type) {
        this.dataType = type.value;
        this.handleErrorColumnVisibility(widget);
      }
      this.cdr.markForCheck();
    });
    this.subscriptions.push(subscription);

    // Limit the subscription to only the "initial" component.
    if (this.tableService && this.formProperty?.path === "/initial") {
      subscription = this.tableService.tableStatusChanged$.subscribe((newValue: TableStatus) => {
        this.tableStatus = newValue;
        this.cdr.markForCheck();
      });
      this.subscriptions.push(subscription);
    }
  }

  /**
   * Get the style for the table row based on the table status.
   * @returns - An object containing the CSS styles.
   */
  getStatusStyle() {
    if (!this.tableStatus) {
      return {};
    }

    switch (this.tableStatus.type) {
      case 'error':
        return { color: 'red' };
      case 'warning':
        return { color: 'darkorange' };
      default:
        return { color: 'black' };
    }
  }

  /**
   * Get the CSS class for the table row based on the table status.
   * @returns - A string containing the CSS class.
   */
  getStatusClass() {
    if (!this.tableStatus) {
      return '';
    }

    switch (this.tableStatus.type) {
      case 'error':
        return 'text-danger';
      case 'warning':
        return 'text-warning';
      case 'success':
        return 'text-success';
      default:
        return '';
    }
  }

  /**
   * Handle booleanControlled event.
   * @param event - Angular event emitted value.
   */
  onBooleanControlledChange(event: boolean) {
    this.booleanControlledOption = event;
  }

  /**
   * Get fields to show.
   */
  getShowTableFields(): any [] {
    let ret: any [] = [];
    if (this.formProperty.schema.widget && this.formProperty.schema.widget.showFields) {
      const showFields = this.formProperty.schema.widget.showFields;
      ret = showFields.filter((field) => {
        return this.isVisible(field.field);
      });
    }
    return ret;
  }

  /**
   * Check visibility i.e. based on visibleIf of ngx-schema-form
   * @param propertyId - property id
   */
  isVisible(propertyId) {
    let ret = true;
    if (this.rowProperties.length > 0) {
      ret = Util.isVisible(this.rowProperties[0], propertyId);
    }
    return ret;
  }

  /**
   * Search for formProperty based on '.' delimited property ids, if
   *
   * @param property - Proper
   * @param descendantId - optional property id of a descendant property.
   */
  getProperty(property: FormProperty, descendantId?: string) {
    let p = property;
    if(p instanceof PropertyGroup && descendantId) {
      const path = descendantId?.split('.');
      for (const id of path) {
        p = (p as PropertyGroup).getProperty(id);
      }
    }
    return p;
  }

  /**
   * Get title of a field, given property id.
   * @param parentProperty -
   * @param propertyId -
   */
  getTitle(parentProperty, propertyId): string {
    return Util.getSchemaFromArrayProperty(this.formProperty, propertyId)?.title || Util.capitalize(propertyId);
  }

  getFieldDescription(propertyId: string) {
    return Util.getSchemaFromArrayProperty(this.formProperty, propertyId)?.description;
  }

  /**
   * Indicates whether a column should render as read-only display text.
   * Subclasses can override this to switch specific columns to display mode.
   */
  useDisplayRenderer(_showField: any): boolean {
    return false;
  }

  /**
   * Provides display text for read-only display-rendered columns.
   * Subclasses can override this to customize formatting.
   */
  getDisplayValue(_itemProperty: FormProperty, _showField: any): string {
    return '';
  }

  /**
   * When clicking add button, prevent adding multiple empty rows. Alert the user with a popover message.
   * @param popoverRef - popover reference template.
   */
  addItemWithAlert(popoverRef) {
    this.isCollapsed = false;
    const items = this.formProperty.properties as [];
    const lastItem: FormProperty = items.length ? items[items.length - 1] : null;
    if(!lastItem || !Util.isEmpty(lastItem.value)) { // If no lastItem or be not empty.
      this.addItem();
      setTimeout(() => {
        const props = this.formProperty.properties as FormProperty [];
        this.getInputElementInTable(props.length - 1, 0).focus();
      });
    }
    else {
      popoverRef.open();
    }
  }

  /**
   * Handle a configured add-menu selection.
   * Subclasses can override this to provide distinct creation or import actions.
   *
   * @param actionId - Identifier of the selected add-menu action.
   * @param popoverRef - Popover used by the default add-row behavior.
   */
  onAddMenuItem(actionId: string, popoverRef): void {
    this.addItemWithAlert(popoverRef);
  }

  /**
   * Explain why the add button is disabled. Browsers do not show the title of a disabled
   * button, so the table shows this text below the button and on its wrapper instead.
   * Subclasses can override this when they disable the add button.
   *
   * @returns Reason text, or an empty string when there is nothing to explain.
   */
  getAddButtonDisabledReason(): string {
    return '';
  }

  /**
   * Get the tooltip and accessible label for a row's edit action.
   *
   * @param index - Row index.
   * @returns Edit-action label.
   */
  getEditActionLabel(index: number): string {
    return 'Edit this row';
  }

  /**
   * Get the icon for a row's edit action.
   *
   * @param index - Row index.
   * @returns Edit-action icon.
   */
  getEditActionIcon(index: number) {
    return this.faEdit;
  }


  /**
   * Get input element in the table.
   * Assumes one input or select element in a single cell.
   *
   * @param row - Row index of the cell
   * @param col - Column index of the cell.
   * @returns The input or select element, or null when the cell has none, e.g. when it is
   *   rendered as display text.
   */
  getInputElementInTable(row, col): HTMLElement | null {
    return this.elementRef.nativeElement.querySelector('tbody')
      ?.querySelectorAll('tr')[row]
      ?.querySelectorAll('td')[col]
      ?.querySelector('input,select') || null;
  }

  /**
   * Focus the input in the first cell of a row after the rows are reordered, and end the
   * reordering state even if the row has no input.
   *
   * @param row - Row index after the move.
   */
  private focusRowAfterMove(row: number): void {
    try {
      this.getInputElementInTable(row, 0)?.focus();
    }
    finally {
      this.isReordering = false;
    }
  }


  /**
   * Get canonical path of the control located in a cell in the table.
   *
   * @param arrayProperties - ArrayProperty of the table
   * @param row - Row index of the cell
   * @param col - Column index of the cell.
   */
  getCanonicalPath(arrayProperties, row, col) {
    return this.getPropertyFromTable(arrayProperties, row, col)?.canonicalPathNotation;
  }


  /**
   * Get form property of the control located in a table cell.
   * @param arrayProperties - ArrayProperty of the table.
   * @param row - Row index of the cell.
   * @param col - Col index of the cell.
   */
  getPropertyFromTable(arrayProperties, row, col): FormProperty {
    let prop = arrayProperties[row];
    const fieldPath = this.getShowTableFields()[col].field;
    fieldPath.split('.').forEach((field) => {
      prop = prop.getProperty(field);
    });
    return prop;
  }


  /**
   * Overriding parent method.
   *
   * Remove a given item, i.e. a row in the table.
   *
   * Before calling parent class api to remove the item, we need to do some housekeeping with respect to table's
   * selection (radio/checkbox) indexes.
   *
   * @param index - Index of the formProperty to be removed from the array.
   */
  removeProperty(index: number) {
    const props = this.formProperty.properties as FormProperty [];

    if(index < 0 || index >= props.length) {
      return;
    }

    if(index >= 0) {
      if(this.selectionCheckbox.length > 0) {
        this.selectionCheckbox.splice(index, 1);
      }
      if(this.selectionRadio >= 0) {
        if(this.selectionRadio === index) {
          this.selectionRadio = -1; // selected row is deleted. No selected radio button.
        }
        else if (this.selectionRadio > index) {
          this.selectionRadio--;
        }
      }
    }
    super.removeItem(props[index]);
    this.cdr.markForCheck();
  }

  /**
   * Indicates whether the remove action should be disabled for the row.
   * Keeps the final empty row in place so the table continues to show an editable row.
   *
   * @param index - Index of the formProperty to be removed from the array.
   */
  isRemoveActionDisabled(index: number): boolean {
    return this.isRemoveButtonDisabled() || this.isOnlyEmptyRow(index);
  }

  /**
   * Indicates whether the row is the table's only row and contains no data.
   *
   * @param index - Index of the formProperty to inspect.
   */
  isOnlyEmptyRow(index: number): boolean {
    const props = this.formProperty.properties as FormProperty [];
    return props.length === 1 && index === 0 && Util.isEmpty(props[index]?.value);
  }

  /**
   * Ask the user to confirm before removing a row from the table action column.
   * @param index - Index of the formProperty to be removed from the array.
   */
  confirmRemoveProperty(index: number, message = 'Are you sure you want to delete this row?') {
    const props = this.formProperty.properties as FormProperty [];
    if(index < 0 || index >= props.length) {
      return;
    }

    if(this.isOnlyEmptyRow(index)) {
      return;
    }

    if(this.isEmpty(index)) {
      this.removeProperty(index);
      return;
    }

    const modalRef = this.dialogService.showDialog(
      MessageType.INFO,
      'Confirm deletion',
      message,
      this.deleteConfirmButtons
    );
    modalRef.closed.subscribe((result) => {
      if(result === 'delete') {
        this.removeProperty(index);
      }
    });
  }

  /**
   * Handle edit button click.
   * @param index - Index of the formProperty to edit.
   */
  onEditProperty(index: number) {
    // Nothing by default. Override this method to implement for specific table.
  }

  /**
   * Possible method for handling row selections for radio buttons.
   */
  radioSelection(event) {
  }


  /**
   * Possible method for handling row selections for checkboxes.
   */
  checkboxSelection(event) {
  }

  /**
   * Possible method for handling clear selections for both radio buttons and checkboxes.
   */
  clearSelections() {
  }

  /**
   * Returns an aria-label string for the 'Clear Selection' button based on the 'rowSelectionType',
   * indicating whether it is a single selection (radio button) or a multi-selection (checkboxes).
   * @param col - table column where the button is located.
   * @returns - a descriptive string to be used as an aria-label for the 'Clear Selection' button.
   */
  getClearSelectionLabel(col: number): string {
    if (this.rowSelectionType === 'radio')
      return `Column ${col} Clear Selection button - used to clear Default radio button selection.`;
    else
      return `Column ${col} Clear Selection button - used to clear Default checkbox selections.`;
  }

  /**
   * Updates the aria-hidden attribute for the 'Clear Selection' button based on the provided status.
   * @param status - If true, set the aria-hidden attribute to true, which making the 'Clear Selection'
   *                 button aria-label unannounced by the screen reader.
   */
  onHideHeaderAriaLabel(status: boolean): void {
    this.hideHeaderAriaLabel = status;
  }

  /**
   * Handle moving the row up in the table.
   * @param index - Index of the row to be moved up.
   */
  onMoveUp(index) {
    this.isReordering = true;
    const props = this.formProperty.properties as FormProperty [];
    if(props.length > 1) {
      this.changeSelectionOnMove(index, -1);
      const deletedProps = props.splice(index, 1);
      props.splice(index - 1, 0, deletedProps[0]);
      this.formProperty.updateValueAndValidity();
      setTimeout(() => this.focusRowAfterMove(index - 1));
    }
  }

  /**
   * Handle moving the row down in the table.
   * @param index - Index of the row to be moved down.
   */
  onMoveDown(index) {
    this.isReordering = true;
    const props = this.formProperty.properties as FormProperty [];
    if(props.length > 1) {
      this.changeSelectionOnMove(index, 1);
      const deletedProps = props.splice(index, 1);
      props.splice(index + 1, 0, deletedProps[0]);
      this.formProperty.updateValueAndValidity();
      setTimeout(() => this.focusRowAfterMove(index + 1));
    }
  }

  /**
   * Change the selection on move up or down.
   * @param index - Index of the row.
   * @param direction - Relative position from the index i.e -1 for up and 1 for down.
   */
  changeSelectionOnMove(index: number, direction: number) {
    if(this.rowSelectionType === 'radio') {
      if(this.selectionRadio === index) {
        this.selectionRadio = index + direction;
      }
      else if(this.selectionRadio === index + direction) {
        this.selectionRadio = index;
      }
    }
    else {
      const thisValue = this.selectionCheckbox[index];
      this.selectionCheckbox[index] = this.selectionCheckbox[index + direction];
      this.selectionCheckbox[index + direction] = thisValue;
    }
  }

  /**
   * Check if the field is empty. Used to hide the delete button for the last row.
   * @param index - Index of the row.
   */
  isEmpty(index: number) {
    return Util.isEmpty(this.formProperty.properties[index].value);
  }

  /**
   * Check if the next item is empty. Used to disable down arrow.
   * @param index - Index of the row.
   */
  isNextItemEmpty(index: number) {
    const count = (this.formProperty.properties as FormProperty []).length;
    let ret = false;
    if(index < count - 1) {
      ret = Util.isEmpty(this.formProperty.properties[index + 1].value);
    }
    return ret;
  }

  /**
   * Check if the previous item is empty. Used to disable up arrow.
   * @param event - Index of the row.
   */
  highlight(event: Event) {
    this.renderer.addClass(event.currentTarget, 'row-highlight');
  }

  /**
   * Check if the previous item is empty. Used to disable up arrow.
   * @param event - Index of the row.
   */
  unHighlight(event: Event) {
    this.renderer.removeClass(event.currentTarget, 'row-highlight');
  }

  /**
   * Retrieves the error messages for the given row index.
   * @param index - Index of the row.
   * @returns - observable that emits a string created by joining the 'errorMessage' array.
   */
  getFieldErrorsByIndex(index: number): Observable<string> {
    const rowProperty = this.formProperty.properties[index] as ObjectProperty;
    return this.getRowPropertyFieldErrors(rowProperty);
  }

  /**
   * Loop through each of the 'property' fields and return any errors. This refers to
   * any 'property' fields that display in a table structure.
   * @param rowProperty - Object property.
   * @returns - observable that emits a string created by joining the 'errorMessage' array.
   */
  getRowPropertyFieldErrors(rowProperty: ObjectProperty): Observable<string> {
    let errorMessages: string [] = [];
    const fields = this.showErrorObject.properties;

    for (const field of fields) {
      const fieldValue = rowProperty.getProperty(field)?.value;
      if (fieldValue || fieldValue === null) {
        const fieldName = field;
        const errors = this.getFieldErrors(rowProperty.getProperty(fieldName));

        if (errors) {
          errorMessages.push(...errors);
          break;
        }
      }
    }

    return of(errorMessages.length ? errorMessages.join() : null);
  }

  /**
   * Collect field related errors based on the specified error codes.
   * @param fieldProperty - FormProperty representing the field.
   * @returns - Array of error messages or null.
   */
  getFieldErrors(fieldProperty: FormProperty): string [] {
    const codes = this.showErrorObject.codes;
    const messages = fieldProperty?._errors?.reduce((acc, error) => {
      if (codes.includes(error.code)) {
        acc.push(error.message);
      }
      return acc;
    }, []);
    return messages?.length ? messages : null;
  }

  /**
   * Get the row properties.
   */
  get rowProperties(): ObjectProperty [] {
    return this.formProperty.properties as ObjectProperty[];
  }

  /**
   * Check if the edit button should be disabled for a given row.
   *
   * Default implementation returns false. The subclasses can override this method
   * to determine whether the edit button should be disabled for a given row.
   *
   * Returns false by default, but can be overridden in derived classes.
   * @param index - Index of the row in the table.
   * @param arrayProperty - ArrayProperty representing the table data.
   */
  isDisabled(arrayProperty: ArrayProperty, index: number): boolean {
    return false;
  }

  /**
   * Get the map of hidden rows.
   *
   */
  get hideRows(): Set<number> {
    return this._hideRows;
  }

  filterOutClasses(formProperty: FormProperty, classPrefix: string) {
    const classes = formProperty?.schema.widget?.controlClasses;
    const otherClasses = classes?.split(/\s+/).filter((cls) => {
      return !cls.startsWith(classPrefix);
    });
    return otherClasses?.join(' ');
  }


  /**
   * Handles the edit action for a table row at the specified index.
   * This method is intended to be overridden in derived components to implement
   * custom edit logic for individual rows. By default, it logs the event.
   *
   * @param event - The DOM event triggered by the edit action.
   * @param index - The index of the row to edit.
   */
  onEdit(event: Event, index: number) {
    // Nothing by default. Override this method to implement for specific table.
  }

  /**
   * Determines whether the row at the specified index is referenced by another item.
   * This base implementation always returns false and is intended to be overridden
   * in derived components where reference tracking is required (e.g., for conditional logic).
   *
   * @param index - The index of the row to check.
   * @returns False by default; override in subclasses to provide actual reference logic.
   */
  isReferencedByOtherItem(index: number): boolean {
    return false;
  }
}
