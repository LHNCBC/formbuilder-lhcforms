/**
 * Handle side bar tree, item level fields editing in ui and editing in json
 */
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FaIconComponent } from '@fortawesome/angular-fontawesome';
import { LfbSpinnerComponent } from '../lib/widgets/lfb-spinner/lfb-spinner.component';
import { NgClass, CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  inject
} from '@angular/core';
import {ITreeOptions, KEYS, TREE_ACTIONS, TreeComponent, TreeModel, TreeNode, TreeModule} from '@bugsplat/angular-tree-component';
import {AutoCompleteLoincItem, FetchService, LoincItemType} from '../services/fetch.service';
import {MatInput} from '@angular/material/input';
import {FormService} from '../services/form.service';
import {NgxSchemaFormComponent} from '../ngx-schema-form/ngx-schema-form.component';
import {NgbActiveModal, NgbDropdown, NgbModal, NgbModalRef, NgbDropdownModule} from '@ng-bootstrap/ng-bootstrap';
import {BehaviorSubject, Observable, of, Subscription} from 'rxjs';
import {MatDialog} from '@angular/material/dialog';
import fhir, { QuestionnaireItem } from 'fhir/r4';
import {TreeService} from '../services/tree.service';
import {faEllipsisH, faExclamationTriangle, faInfoCircle} from '@fortawesome/free-solid-svg-icons';
import {environment} from '../../environments/environment';
import {NodeDialogComponent, DialogMode} from './node-dialog.component';
import {AddLoincItemDialogComponent} from './add-loinc-item-dialog.component';
import {Util} from '../lib/util';
import {MessageType} from '../lib/widgets/message-dlg/message-dlg.component';
import {LiveAnnouncer} from '@angular/cdk/a11y';
import copy from "fast-copy";
import traverse from "traverse";
import { ValidationService } from '../services/validation.service';
import {
  EXTENSION_URL_RENDERING_STYLE,
  EXTENSION_URL_RENDERING_XHTML
} from '../lib/constants/constants';

declare var LForms: any;

export class LinkIdCollection {
  linkIdHash = {};

  addLinkId(linkId, itemPath): boolean {
    let ret = false;
    if (linkId && linkId.trim().length > 0) {
      this.linkIdHash[linkId.trim()] = itemPath;
      ret = true;
    }

    return ret;
  }

  getItemPath(linkId): string {
    return this.linkIdHash[linkId];
  }

  hasLinkId(linkId): boolean {
    return this.linkIdHash.hasOwnProperty(linkId);
  }

  deleteLinkId(linkId): boolean {
    let ret = false;
    if (this.getItemPath(linkId)) {
      delete this.linkIdHash[linkId];
      ret = true;
    }
    return ret;
  }

  changeLinkId(oldLinkId, newLinkId): boolean {
    let ret = false;
    const itemPath = this.getItemPath(oldLinkId);
    if (itemPath) {
      this.deleteLinkId(oldLinkId);
      this.addLinkId(newLinkId, itemPath);
      ret = true;
    }
    return ret;
  }
}

export class ErrorTooltip {
  dropErrorMessage: string;
  showDropNotAllowedTooltip = false;
  tooltipMouseXLoc: number;
  tooltipMouseYLoc: number;
  tooltipXOffset: number;
  tooltipYOffset: number;

  constructor(dropErrorMessage: string = "Cannot drop into a node of type 'display' because it cannot contain children.") {
    this.dropErrorMessage = dropErrorMessage;
    this.tooltipMouseXLoc = 0;
    this.tooltipMouseYLoc = 0;
    this.tooltipXOffset = -15;
    this.tooltipYOffset = 20;
  }

  /**
   * Controls the visibility of the tooltip.
   * @param show - A boolean value indicating whether to show (true)
   *               or hide (false) the tooltip.
   */
  showTooltip(show: boolean) {
    this.showDropNotAllowedTooltip = show;
  }

  /**
   * Updates the position of the tooltip based on the current mouse
   * cursor location.
   * @param locX - The current x-coordinate of the mouse cursor.
   * @param locY - The current y-coordinate of the mouse cursor.
   */
  updateTooltipMouseLocation(locX: number, locY: number) {
    this.tooltipMouseXLoc = locX + this.tooltipXOffset;
    this.tooltipMouseYLoc = locY + this.tooltipYOffset;
  }

  /**
   * Updates the offset location for the tooltip in relation to the
   * cursor.
   * @param offsetX - The horizontal offset from the mouse cursor for
   *                  positioning the tooltip.
   * @param offsetY - The vertical offset from the mouse cursor for
   *                  positioning the tooltip.
   */
  updateTooltipOffset(offsetX: number, offsetY: number) {
    this.tooltipXOffset = offsetX;
    this.tooltipYOffset = offsetY;
  }
};

@Component({
  imports: [NgClass],
  selector: 'lfb-confirm-dlg',
  template: `
    <div class="modal-header" [ngClass]="{'bg-danger': type === MessageType.DANGER, 'bg-primary': type !== MessageType.DANGER}">
      <h4 class="modal-title text-white">{{title}}</h4>
      <button type="button" class="btn-close btn-close-white" aria-label="Close"
        (click)="activeModal.dismiss(false)"
        (keydown.enter)="activeModal.dismiss(false)"
      ></button>
    </div>
    <div class="modal-body">
      <p>{{message}}</p>
    </div>
    <div class="modal-footer">
      @if (type !== MessageType.DANGER) {
        <button type="button" class="btn btn-primary"
          (keydown.enter)="activeModal.dismiss(false)"
          (click)="activeModal.dismiss(false)"
        >No</button>
        <button type="button" class="btn btn-primary"
          (keydown.enter)="activeModal.close(true)"
          (click)="activeModal.close(true)"
        >Yes</button>
      } @else {
        <button type="button" class="btn btn-primary"
          (keydown.enter)="activeModal.dismiss(false)"
          (click)="activeModal.dismiss(false)"
        >Close</button>
      }
    </div>
    `
})
export class ConfirmDlgComponent {
  @Input()
  title: string;
  @Input()
  message: string;
  @Input()
  type: MessageType;

  MessageType = MessageType;
  activeModal = inject(NgbActiveModal);
}

@Component({
  imports: [
    CommonModule,
    MatSidenavModule,
    MatTooltipModule,
    FaIconComponent,
    TreeModule,
    LfbSpinnerComponent,
    NgxSchemaFormComponent,
    NgbDropdownModule,
  ],
  selector: 'lfb-item-component',
  templateUrl: './item.component.html',
  styleUrls: ['./item.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    ValidationService
  ]
})
export class ItemComponent implements AfterViewInit, OnChanges, OnDestroy {
  errorIcon = faExclamationTriangle;
  helpIcon = faInfoCircle;
  id = 1;
  nodeMenuIcon = faEllipsisH;

  @ViewChild('tree') treeComponent: TreeComponent;
  @ViewChild('uiEditor') uiItemEditor: NgxSchemaFormComponent;
  @ViewChild('formSearch') sInput: MatInput;
  @ViewChild('drawer', { read: ElementRef }) sidenavEl: ElementRef;
  // qItem: any;
  focusNode: TreeNode;
  itemData: fhir.QuestionnaireItem = null;
  treeOptions: ITreeOptions = {
    displayField: 'text',
    childrenField: 'item',
    idField: FormService.TREE_NODE_ID,
    actionMapping: {
      mouse: {
        dblClick: (tree, node, $event) => {
          if (node.hasChildren) { TREE_ACTIONS.TOGGLE_EXPANDED(tree, node, $event); }
        },
        click: TREE_ACTIONS.ACTIVATE,
        drop: (tree: TreeModel, node: TreeNode, $event:any, {from, to}) => {
          // Override the default drop behavior when a node is dropped as a child,
          // and instead call moveItem, which performs necessary validation.

          // Ensure that dropping onto itself does not trigger the move.
          if (from.data.__$treeNodeId !== to.parent.data.__$treeNodeId) {
            if (to?.dropOnNode && to.dropOnNode === true) {
              this.moveItem(from, to.parent, 'CHILD', 'DROP');
            } else {
              TREE_ACTIONS.MOVE_NODE(tree, node, $event, { from, to });
            }
          }
          delete node.data.__$isHovered;
        }
      },
      keys: {
        [KEYS.SPACE]: TREE_ACTIONS.TOGGLE_EXPANDED,
        [KEYS.ENTER]: (tree, node, $event) => {
          TREE_ACTIONS.ACTIVATE(tree, node, $event);
          this.focusActiveNode();
        }
      }
    },
    nodeHeight: 23,
    dropSlotHeight: 23,
    allowDrag: (node) => {
      return true;
    },
    allowDrop: (node, { parent, index }) => {
      // A node can be dragged and dropped without being selected first,
      // so we need to ensure the focus node is updated.
      if (this.focusNode.data.linkId !== node.data.linkId) {
        this.setFocusedNode(node);
        this.treeComponent.treeModel.setFocusedNode(node);
      }
      return true;
    },
    // allowDragoverStyling: true,
    levelPadding: 10,
    useVirtualScroll: false,
    animateExpand: true,
    scrollOnActivate: true,
    animateSpeed: 30,
    animateAcceleration: 1.2,
    scrollContainer: document.documentElement // HTML
  };
  errorTooltip = new ErrorTooltip();

  errorMessage = 'Error(s) exist in this item. The resultant form may not render properly.';
  errorMessageLite = 'One or more errors exist in this item.';
  childErrorMessage = 'A child item or one of its descendants has an error.';

  @Input()
  questionnaire: fhir.Questionnaire = {resourceType: 'Questionnaire', status: 'draft', item: []};
  itemList: any [];
  @Output()
  itemChange = new EventEmitter<any []>();
  isTreeExpanded = false;
  editor = 'ngx';
  errors$ = new EventEmitter<any []>(true); // Use async emitter.
  treeHelpMessage = 'You can drag and drop items in the tree to move them around in the hierarchy';


  linkIdCollection = new LinkIdCollection();
  itemLoading$ = new BehaviorSubject<boolean>(false);
  spinner$ = new BehaviorSubject<boolean>(false);

  subscriptions: Subscription [] = [];
  loadingTime = 0.0;
  startTime = Date.now();
  devMode = !environment.production;
  treeFirstFocus = false;

  isViewInited = false;
  isTreeNodeError = false;
  isChildTreeNodeError = false;

  spinnerCounter = 0;

  validationErrorsAllItemsErrorStr: string;
  private readonly renderingExtensionUrls = new Set([
    EXTENSION_URL_RENDERING_STYLE,
    EXTENSION_URL_RENDERING_XHTML
  ]);


  liveAnnouncer = inject(LiveAnnouncer);
  dialog = inject(MatDialog);
  private modalService = inject(NgbModal);
  private treeService = inject(TreeService);
  private formService = inject(FormService);
  private dataSrv = inject(FetchService);
  private validationService = inject(ValidationService);


  /**
   * Initialize component
   */
  ngAfterViewInit() {
    this.treeOptions.scrollContainer = this.sidenavEl.nativeElement;
    this.formService.setTreeModel(this.treeComponent.treeModel);

    setTimeout(() => {
      this.treeComponent.treeModel.update();

      this.formService.loadTreeNodeStatusMap();
      this.formService.loadLinkIdTracker();
    }, 0);
    this.isViewInited = true;

    const sub = this.formService.validationStatusChanged$.subscribe(() => {
      this.onValidationErrorsChanged(null);
    });
    this.subscriptions.push(sub);
  }

  /**
   * Recursively populates each node item in the provided array with a unique node id (if not available).
   * @param items - An array of Questionnaire items that may contain nested sub-items.
   */
  populateTreeNodeIds(items: any[]): void {
    items.forEach(item => {
      if (!item[FormService.TREE_NODE_ID]) {
        item[FormService.TREE_NODE_ID] = Util.generateUniqueId();
      }
      if (item.item?.length > 0) {
        this.populateTreeNodeIds(item.item);
      }
    });
  }


  ngOnChanges(changes: SimpleChanges) {
    this.itemList = changes.questionnaire.currentValue?.item;
    this.itemList = this.itemList || [];
    if(this.itemList.length === 0) {
      this.itemList.push({text: 'Item 0', type: 'string', [FormService.TREE_NODE_ID]: Util.generateUniqueId()});
    } else {
      this.populateTreeNodeIds(this.itemList);
    }
    if(this.treeComponent?.treeModel) {
      this.treeComponent?.treeModel.update();
    }
  }

  /**
   * Inform the change to host element.
   */
  itemChanged(item) {
    if(this.itemData) {
      const currentItem = this.itemData as any;
      ['_text', '_prefix'].forEach((elementName) => {
        const mergedElement = this.preserveNonRenderingExtensions(
          currentItem[elementName], item[elementName]
        );
        if(mergedElement) {
          item[elementName] = mergedElement;
        }
      });
      if(currentItem.__$helpText && item.__$helpText) {
        item.__$helpText._text = this.preserveNonRenderingExtensions(
          currentItem.__$helpText._text, item.__$helpText._text
        );
      }
      for (const key of Object.keys(this.itemData)) {
        if(key !== 'item') {
          delete this.itemData[key];
        }
      }
      Object.assign(this.itemData, item);
    }
    if (typeof this.itemData?.linkId === 'number') {
      this.itemData.linkId = ''+this.itemData.linkId;
    }
    this.loadingTime = (Date.now() - this.startTime)/1000;
    if(!this.formService.loading) {
      this.itemChange.emit(this.itemList);
    }
  }

  /**
   * Preserve primitive extensions that are not managed by the string-with-css control while using
   * the control's current rendering-style and rendering-xhtml extensions.
   *
   * @param sourceElement - Primitive element from the current questionnaire item.
   * @param targetElement - Primitive element emitted by the item editor.
   * @returns The merged primitive element, or the unchanged target when there is nothing to preserve.
   */
  private preserveNonRenderingExtensions(sourceElement: fhir.Element | undefined,
                                         targetElement: fhir.Element | undefined): fhir.Element | undefined {
    const preservedExtensions = sourceElement?.extension?.filter((extension) => {
      return !this.renderingExtensionUrls.has(extension.url);
    }) ?? [];
    if(!preservedExtensions.length) {
      return targetElement;
    }

    const renderingExtensions = targetElement?.extension?.filter((extension) => {
      return this.renderingExtensionUrls.has(extension.url);
    }) ?? [];
    return {
      ...(targetElement ?? {}),
      extension: [...preservedExtensions, ...renderingExtensions]
    };
  }

  /**
   * Handles tree update event
  */
  onTreeUpdated() {
    this.focusNode = this.treeComponent.treeModel.getFocusedNode();
    if(!this.focusNode) {
      const node = this.treeComponent.treeModel.getFirstRoot();
      if(node) {
        this.treeComponent.treeModel.setFocusedNode(node);
        this.treeComponent.treeModel.setActiveNode(node, true);
        this.setNode(node, true);
      }
    }
    else {
      this.treeComponent.treeModel.setActiveNode(this.focusNode, true);
    }
  }

  /**
   * Handle tree events
   * @param event - The event.
   */
  onTreeEvent(event) {
    switch(event.eventName) {
      case 'toggleExpanded':
        if(event.isExpanded) {
          this.liveAnnouncer.announce(`"${Util.formatNodeForDisplay(event.node)}" is expanded.`);
        }
        else {
          this.liveAnnouncer.announce(`"${Util.formatNodeForDisplay(event.node)}" is collapsed.`);
        }
        break;

      case 'activate':
        this.startSpinner();
        setTimeout(() => {
          this.setNode(event.node);
          this.stopSpinner();
          this.liveAnnouncer.announce(`"${Util.formatNodeForDisplay(event.node)}" is selected`);
        });
        break;

      case 'updateData':
        this.startSpinner();
        setTimeout(() => {
          this.onTreeUpdated();
          this.stopSpinner();
        });
        break;

      case 'moveNode':
        // Notify after moveItem() has also restored the focused node. A moved item can stay
        // selected, so its editor is not reloaded, yet settings inherited from ancestors change.
        setTimeout(() => {
          this.formService.notifyTreeNodeMoved();
        });
        break;

      case 'focus':
        this.treeComponent.treeModel.setFocus(true);
        this.treeNodeFocusAnnounce(event.node);
        break;

      case 'initialized':
        this.startSpinner();
        this.validationErrorsAllItemsErrorStr = '';
        this.formService.clearAutoSavedTreeNodeStatusMap();
        this.formService.clearLinkIdTracker();
        this.validationService.validateAllItems(this.formService.loadValidationNodes(), 1)
          .then((validationResults) => {
            const validationErrorIndexPaths = validationResults.filter(result => Array.isArray(result) && result.length > 0)
                                                               .map(err => Array.isArray(err[0]) ? err[0][0].indexPath : err[0].indexPath);
            if (validationErrorIndexPaths.length > 0) {
              if (validationErrorIndexPaths.length === 1) {
                this.validationErrorsAllItemsErrorStr = `One validation error was found for the item located at position ${validationErrorIndexPaths[0]} in the question tree.`;
              } else {
                this.validationErrorsAllItemsErrorStr = `${validationErrorIndexPaths.length} validation errors were found for items located at positions ` +
                                                        `${validationErrorIndexPaths.slice(0, -1).join(', ')}, and ` +
                                                        `${validationErrorIndexPaths[validationErrorIndexPaths.length - 1]} in the question tree.`;
              }
            }
          })
          .finally(() => {
            this.stopSpinner();
          });
        break;
      default:
        break;
    }
  }


  /**
   * Trigger spinner. It is a modal dialog disabling user actions.
   * Match this with stopSpinner.
   *
   * There are three 'startSpinner' calls in this class. The 'spinnerCounter'
   * increments with each call to track the number of active operations.
   * The spinner is set to display only on the first 'startSpinner' call.
   */
  startSpinner() {
    if (!this.spinnerCounter++)
      this.spinner$.next(true);
  }


  /**
   * Stop spinner.
   *
   * There are three 'stopSpinner' calls in this class. The 'spinnerCounter'
   * decrements with each call to track the number of active operations.
   * The spinner is set to hide only on the last 'stopSpinner' call.
   */
  stopSpinner() {
    if (--this.spinnerCounter === 0)
      this.spinner$.next(false);
  }

  /**
   * Set selected node, typically invoked when user clicks a node on the tree.
   * @param node - Selected node.
   * @param checkForEmptyLinkId - A flg that indiciates whether to validate for an empty 'linkId'.
   *                              If set to 'true', the function will check if the 'linkId' is empty and
   *                              assign a default value. If set to 'false', the validation will be skipped.
   */
  setNode(node: TreeNode, checkForEmptyLinkId: boolean = false): void {
    this.startTime = Date.now();
    this.focusNode = node;
    this.itemData = this.focusNode ? this.focusNode.data : null;

    /*
      The 'checkForEmptyLinkId' is only set to true when there is a change to the 'linkId' and
      only in that situation that the default linkId will be assigned if the 'linkId' is empty.
      So in the case where the 'linkId' is intentionally blanked out, it will not remain that way
      when the field is in focus again.
    */
    if(this.focusNode?.data && checkForEmptyLinkId
      && (this.focusNode.data.linkId === undefined )) {
      this.focusNode.data.linkId = this.createLinkId();
    }
    this.treeService.nodeFocus.next(node);
  }

  /**
   * Handle tree expansion/collapse
   */
  toggleTreeExpansion() {
    if (this.treeComponent) {
      if (this.isTreeExpanded) {
        this.treeComponent.treeModel.collapseAll();
        this.isTreeExpanded = false;
      } else {
        this.treeComponent.treeModel.expandAll();
        this.isTreeExpanded = true;
      }
    }
  }


  /**
   * Returns the tree node id as the default linkId.
   */
  defaultLinkId(node: TreeNode): string {
    return node.data[FormService.TREE_NODE_ID];
  }


  /**
   * Compute tree hierarchy sequence numbering.
   * @param node - Target node of computation
   */
  getIndexPath(node: TreeNode): number[] {
    return Util.getIndexPath(node);
  }


  /**
   * Handle add item button
   */
  addItem(event): void {
    this.insertAnItem({text: 'New item ' + this.id++, [FormService.TREE_NODE_ID]: Util.generateUniqueId()});
  }

  insertAnItem(item, index?: number) {
    this.startSpinner();
    setTimeout(() => {
      if(this.itemList.length === 0) {
        this.itemList.push(item);
      }
      else {
        if (typeof index === 'undefined') {
          index = this.focusNode ? this.focusNode.index + 1 : 0;
        }
        this.focusNode.parent.data.item.splice(index, 0, item);
      }

      this.treeComponent.treeModel.update();

      // this.treeComponent.treeModel.focusNextNode() may not work here if the focused node
      // has children. FocusNextNode will move to the first child rather than the next sibling.
      const newNode = this.treeComponent.treeModel.getNodeById(item.__$treeNodeId);
      this.treeComponent.treeModel.setFocusedNode(newNode);

      this.setNode(this.treeComponent.treeModel.getFocusedNode(), true);
      this.formService.addTreeNodeStatus(this.focusNode.id.toString(), this.focusNode.data.linkId);
      this.formService.addLinkIdToLinkIdTracker(this.focusNode.id.toString(), this.focusNode.data.linkId);
      this.stopSpinner();
    });
  }

  /**
   * Update the data structure based on context node and position.
   * @param dropdown - NgbDropdown object.
   * @param domEvent - DOM event object.
   * @param contextNode - Context node
   * @param position - Insertion point.
   */
  onInsertItem(dropdown: NgbDropdown, domEvent: Event, contextNode: TreeNode, position: ('BEFORE'|'AFTER'|'CHILD') = 'AFTER') {
    const newItem: any = {
      text: 'New item ' + this.id++,
      type: 'string',
      linkId: this.createLinkId(),
      [FormService.TREE_NODE_ID]: Util.generateUniqueId()
    };
    this.addNewItem(position, newItem, contextNode);
    this.treeComponent.treeModel.update();
    this.setFocusedNode(position);

    this.formService.addTreeNodeStatus(newItem[FormService.TREE_NODE_ID], newItem.linkId);
    this.formService.addLinkIdToLinkIdTracker(newItem[FormService.TREE_NODE_ID], newItem.linkId);

    domEvent.stopPropagation();
    dropdown.close();
  }

  /**
   * Set focus on the next node based on position.
   * @param position - Position around the target node.
   */
  setFocusedNode(position: string) {
    setTimeout(() => {
      const contextNode = this.treeComponent.treeModel.getFocusedNode();
      switch (position) {
        case 'CHILD':
          contextNode.getLastChild(false).setActiveAndVisible(false);
          break;
        case 'BEFORE':
          contextNode.findPreviousSibling(false).setActiveAndVisible(false);
          break;
        case 'AFTER':
          contextNode.findNextSibling(false).setActiveAndVisible(false);
          break;
      }
      setTimeout(() => {
        this.focusActiveNode();
      });
    });
  }

  /**
   * Checks if the given node or any of its ancestors is of type 'display'. It should
   * never occur that a node of type 'display' contains children, but just in case.
   * @param node - The node to check.
   * @returns True if node or any ancestor is of type 'display', otherwise false.
   */
  private isDisplayTypeNodeOrAncestor(node: TreeNode): boolean {
    let current = node;
    while (current) {
      if (current.data && current.data.type === 'display') {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

    /**
     * Checks the target node and its ancestors for enableWhen validation errors related to the source node.
     * If any such error is found, returns the errors and an appropriate error message describing the issue.
     *
     * @param sourceNode - The node being moved or referenced as the source.
     * @param targetNode - The node to check for enableWhen validation errors, including its ancestors.
     * @returns An object containing an array of errors and an optional error message if a validation error is found.
     */
  private getEnableWhenAncestorValidationError(sourceNode: TreeNode, targetNode: TreeNode): { errors: any[], errorMessage?: string } {
    let currentNode = targetNode;
    let allEnableWhenErrors = [];
    let errorMessage;
    while (currentNode) {
      if (currentNode.data && currentNode.data.enableWhen) {
        const errors = this.validationService.validateEnableWhenAll({
          'value': currentNode.data.enableWhen,
          'id': currentNode.data.__$treeNodeId,
          'linkId': currentNode.data.linkId
        }, false, false);
        if (Array.isArray(errors) && errors.length > 0) {
          allEnableWhenErrors = allEnableWhenErrors.concat(errors);
          if (currentNode.data.linkId === targetNode.data.linkId) {
            errorMessage = `Cannot drop into item '${targetNode.data.text}' (linkId: ${ targetNode.data.linkId }) that contains an enableWhen question reference to the source node '${sourceNode.data.text}' (linkId: ${ sourceNode.data.linkId }) or any ancestor of the source node.`;
          } else {
            errorMessage = `Cannot drop into a descendant of item '${currentNode.data.text}'(linkId: ${ currentNode.data.linkId }) that contains an enableWhen question reference to the source node.`;
          }
          break; // Exit loop if any error is found
        }
      }
      currentNode = currentNode.parent;
    }
    return { errors: allEnableWhenErrors, errorMessage };
  }

  /**
   * Move the item in the data structure.
   * @param contextNode - The node to move
   * @param targetNode - Destination node
   * @param position - ('AFTER'|'BEFORE'|'CHILD')
   * @param action - ('MOVE' | 'DROP')
   */
  moveItem(contextNode: TreeNode, targetNode: TreeNode, position: ('AFTER'|'BEFORE'|'CHILD') = 'AFTER', action: ('MOVE'|'DROP') = 'MOVE') {
    let errorMessage;
    let hasError = false;
    if (this.isDisplayTypeNodeOrAncestor(targetNode)) {
      hasError = true;
      if (targetNode.data.type === 'display') {
        errorMessage = `Cannot drop into item '${targetNode.data.text}' (linkId: ${targetNode.data.linkId}) of type 'display' because it cannot contain children.`;
      } else {
        errorMessage = `Cannot drop into item '${targetNode.data.text}' (linkId: ${targetNode.data.linkId}) because it has an ancestor of type 'display', which cannot contain children.`;
      }
    } else if (targetNode.data.linkId && contextNode.data.linkId !== targetNode.data.linkId) {
      const enableWhenResult = this.getEnableWhenAncestorValidationError(contextNode, targetNode);
      if (enableWhenResult.errorMessage) {
        hasError = true;
        errorMessage = enableWhenResult.errorMessage;
      }
    }

    if (hasError) {
      this.showDropNotAllowedDialog(action.charAt(0).toUpperCase() + action.slice(1).toLowerCase(), errorMessage);
      setTimeout(() => {
        this.liveAnnouncer.announce(errorMessage);
      }, 0);
    } else {

      let moveIndex = targetNode.index + (position === 'AFTER' ? 1 : 0);
      let moveParent = position === 'CHILD' ? targetNode : targetNode.parent;
      if (position === 'CHILD') {
        // Place as last child
        moveIndex = (targetNode.data.item && Array.isArray(targetNode.data.item)) ? targetNode.data.item.length : 0;
      }
      this.treeComponent.treeModel.moveNode(contextNode, {
        dropOnNode: position === 'CHILD',
        parent: moveParent,
        index: moveIndex
      });
      this.treeComponent.treeModel.setFocusedNode(contextNode);
      this.treeComponent.treeModel.getFocusedNode().setActiveAndVisible(false);
    }
  }

  /**
   * Menu item handler for move tasks.
   * @param domEvent - DOM event.
   * @param contextNode - Context node.
   */
  onMoveDlg(domEvent: Event, contextNode: TreeNode) {
    const modalRef = this.openNodeDlg(contextNode, 'Move');
    modalRef.result.then((result) => {
      this.moveItem(contextNode, result.target, result.location, 'MOVE');
    }, (reason) => {
    })
      .finally(() => {
        setTimeout(() => {
          this.focusActiveNode();
        });
    });
    domEvent.stopPropagation();
  }

  /**
   * Menu item handler for copy tasks.
   * @param domEvent - DOM event.
   * @param contextNode - Context node.
   */
  onCopyDlg(domEvent: Event, contextNode: TreeNode) {
    const modalRef = this.openNodeDlg(contextNode, 'Copy');
    modalRef.result.then((result) => {
      this.copyItem(contextNode, result.target, result.location);
    }, (reason) => {
    })
      .finally(() => {
        setTimeout(() => {
          this.focusActiveNode();
        });
      });
    domEvent.stopPropagation();
  }
  /**
   * Dialog box to interact with target node searching.
   * @param contextNode - Context node
   * @param mode - Move or insert.
   */
  openNodeDlg(contextNode: TreeNode, mode: DialogMode): NgbModalRef {
    const modalRef = this.modalService.open(NodeDialogComponent, {ariaLabelledBy: 'modal-move-title'});
    modalRef.componentInstance.node = contextNode;
    modalRef.componentInstance.item = this;
    modalRef.componentInstance.mode = mode;
    return modalRef;
  }

  /**
   * Delete sidebar item with confirmation dialog.
   */

  confirmItemDelete(): Promise<any> {
    const modalRef = this.modalService.open(ConfirmDlgComponent);
    let errors = [];
    let hasEnableWhenError = false;
    if (this.focusNode.data.linkId) {
      errors = this.validationService.validateItemDeletionForEnableWhenDependency(this.focusNode);
      hasEnableWhenError = Array.isArray(errors) && errors.length > 0;
    }

    if (hasEnableWhenError) {
      modalRef.componentInstance.title = 'Unable to delete item';
      modalRef.componentInstance.message = errors[0].message;
      modalRef.componentInstance.type = MessageType.DANGER;
    } else {
      modalRef.componentInstance.title = 'Confirm deletion';
      modalRef.componentInstance.message = 'Are you sure you want to delete this item?';
      modalRef.componentInstance.type = MessageType.INFO;
    }
    return modalRef.result.then(() => {
      this.deleteFocusedItem();
    })
      .finally(() => {
        setTimeout(() => {
          this.focusActiveNode();
        });
    });
  }


  /**
   * Handle delete item button
   */
  deleteFocusedItem() {
    const index = this.focusNode.index; // Save the index of the node to delete.
    // Figure out what should be the next node to focus.
    // Next sibling if exists
    let nextFocusedNode = this.focusNode.findNextSibling(true);
    // previous sibling if exists
    nextFocusedNode = nextFocusedNode ? nextFocusedNode : this.focusNode.findPreviousSibling(true);
    // Parent could be a virtual one for root nodes.
    nextFocusedNode = nextFocusedNode ? nextFocusedNode : this.focusNode.parent;
    this.startSpinner();
    setTimeout(() => {
      // Change the focus first
      if(!nextFocusedNode.data.virtual) {
        this.treeComponent.treeModel.setFocusedNode(nextFocusedNode);
      }
      // Remove the node and update the tree.
      this.formService.deleteTreeNodeStatus(this.focusNode.id.toString());
      this.formService.removeLinkIdFromLinkIdTracker(this.focusNode.id.toString(), this.focusNode.data.linkId);

      this.focusNode.parent.data.item.splice(index, 1);
      this.treeComponent.treeModel.update();
      // Set the model for item editor.
      nextFocusedNode = this.treeComponent.treeModel.getFocusedNode();
      this.setNode(nextFocusedNode);
      if(nextFocusedNode) {
        this.treeComponent.treeModel.getFocusedNode().setActiveAndVisible(false);
      }
      this.stopSpinner();
    });
  }

  /**
   * Invoke the dialog which returns selected lforms item from the search box.
   */
  addLoincItem(): void {
    const modalRef = this.modalService.open(AddLoincItemDialogComponent, {ariaLabelledBy: 'modal-basic-title'});
    modalRef.result.then((autoCompResult) => {
      const subscription = this.getLoincItem(autoCompResult.loincItem, autoCompResult.loincType).subscribe((item) => {
        item[FormService.TREE_NODE_ID] = Util.generateUniqueId();
        this.formService.updateFhirQuestionnaire(item);
        this.insertAnItem(item);
      });
      this.subscriptions.push(subscription);
    }, (reason) => {
    });
  }

  /**
   * Get loinc item using selected auto completion result.
   * If the selected item is a panel, use its loinc number to get the panel from the server, otherwise
   * return the selected item.
   *
   * @param autoCompResult - Auto completion item selected from the search box.
   *
   * @param loincType - Loinc item type: panel or question.
   *
   * @return An observable emitting the LOINC item: the panel fetched from the
   *   server when the type is panel, or the selected auto completion item when
   *   the type is question.
   */
  getLoincItem(autoCompResult: AutoCompleteLoincItem, loincType: LoincItemType): Observable<any> {
    let ret: Observable<any>;
    if(loincType === LoincItemType.PANEL) {
      ret = this.dataSrv.getLoincPanel(autoCompResult.LOINC_NUM);
    }
    else if(loincType === LoincItemType.QUESTION) {
      ret = of(autoCompResult);
    }

    return ret;
  }

  /**
   * Fetch loinc item by id
   * @param loincNum - Loinc number of the item.
   *
   */
  getItem(loincNum: string) {
  }


  /**
   * Truncate a long string to display in the sidebar node tree.
   * @param text - Text of the string
   * @param limit - Limit the length to truncate.
   */
  truncate(text, limit: number = 15): string {
    return Util.truncateString(text, limit);
  }

  /**
   * Handle errorsChanged event from <lfb-ngx-schema-form>
   * @param errors - Event object from <lfb-ngx-schema-form>
   */
  onErrorsChanged(errors: any []) {
    this.errors$.next(errors);

    if (!this.focusNode)
      return;
    const nodeIdStr = this.focusNode.id.toString();
    const nodeStatus = this.formService.getTreeNodeStatusById(nodeIdStr);

    this.isTreeNodeError = (nodeStatus && 'hasError' in nodeStatus) ? nodeStatus['hasError'] : false;
    this.isChildTreeNodeError = (nodeStatus && 'childHasError' in nodeStatus) ? nodeStatus['childHasError'] : false;
  }

  /**
   * Handle validationErrorsChanged event from <lfb-ngx-schema-form>
   * @param errors - Event object from <lfb-ngx-schema-form>
   */
  onValidationErrorsChanged(errors: any []) {
    if (this.focusNode) {
      const nodeIdStr = this.focusNode.id.toString();
      const nodeStatus = this.formService.getTreeNodeStatusById(nodeIdStr);
      this.isTreeNodeError = (nodeStatus && 'hasError' in nodeStatus) ? nodeStatus['hasError'] : false;
      this.isChildTreeNodeError = (nodeStatus && 'childHasError' in nodeStatus) ? nodeStatus['childHasError'] : false;
    }
  }

  /**
   * Stop the event propagation
   * @param domEvent - Event object
   */
  preventEventPropagation(domEvent: Event) {
    domEvent.stopPropagation();
    return false;
  }

  /**
   * Keep track of context menu open status.
   * @param open - True is opened, false is closed
   */
  handleContextMenuOpen(open: boolean) {
    if(open) {
      setTimeout(() => {
        this.liveAnnouncer.announce(`Use tab and then up or down arrow keys to navigate the menu items`);
      }, 1000);
    }
  }

  /**
   * Put the focus on the active node. Intended for use after clicking context menu items.
   */
  focusActiveNode() {
    setTimeout(() => {
      const activeNode = document.querySelector('.node-content-wrapper-active') as HTMLElement;
      if(activeNode) {
        this.treeComponent.treeModel.setFocus(true);
        activeNode.focus();
      }
    });
  }


  /**
   * Handle focus event on tree wrapper element
   * @param domEvent - DOM event object.
   */
  treeInitialFocus(domEvent: Event) {
    if(!this.treeFirstFocus) {
      this.treeFirstFocus = true;
      this.liveAnnouncer.announce(
        `You can use up and down arrow keys to move the focus on the tree nodes. ` +
        `You may use enter key to select the focused node for editing. ` +
        `The Right or left arrow keys to will expand or collapse a selected node if it has children. ` +
        `Space bar will toggle expansion and collapse of tree node. `
      );
    }
  }

  /**
   * Read out for screen reader when the tree node is focused.
   * @param node - Focused node.
   */
  treeNodeFocusAnnounce(node: TreeNode) {
    const promises = [];
    if (node?.data && node.id !== this.treeComponent.treeModel.getActiveNode()?.id) {
      // console.log(`${Util.formatNodeForDisplay(node)} is focused`);
      const messageList = [];
      messageList.push(`${Util.formatNodeForDisplay(node)}`);
      if (node.hasChildren) {
        if(node.isExpanded) {
          messageList.push(`has children and is expanded.`);
        }
        else {
          messageList.push(`has children and is collapsed.`);
        }
      }

      const nodeStatus = this.formService.getTreeNodeStatusById(node.id.toString());
      const hasTreeNodeError = (nodeStatus && 'hasError' in nodeStatus) ? nodeStatus['hasError'] : false;
      const hasChildTreeNodeError = (nodeStatus && 'childHasError' in nodeStatus) ? nodeStatus['childHasError'] : false;
      if (hasTreeNodeError) {
        messageList.push(this.errorMessageLite);
      }
      if (hasChildTreeNodeError) {
        messageList.push(this.childErrorMessage)
      }

      this.liveAnnouncer.announce(messageList.join(' '));
    }
  }


  /**
   * Debug dom event.
   * @param domEvent - DOM event object.
   */
  logEvent(domEvent: Event) {
    console.log(domEvent.type,
      domEvent.target instanceof HTMLElement ? '"'+domEvent.target.nodeName+':'+domEvent.target.className+'"' : null,
      domEvent.currentTarget instanceof HTMLElement ? '"'+domEvent.currentTarget.nodeName+':'+domEvent.currentTarget.className+'"' : null,
      domEvent instanceof FocusEvent ?
        domEvent.relatedTarget instanceof HTMLElement ? '"'+domEvent.relatedTarget.nodeName+':'+domEvent.relatedTarget.className+'"' : null
        : null);
  }


  /**
   * Unsubscribe any subscriptions.
   */
  ngOnDestroy() {
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
  }

  /**
   * Add/insert item in the tree.
   *
   * @param position - ('AFTER' || 'BEFORE' || 'CHILD' )
   * @param newItem - QuestionnaireItem to add.
   * @param targetNode - Context node where the item to add.
   */
  private addNewItem(position: 'AFTER' | 'BEFORE' | 'CHILD',
                     newItem: QuestionnaireItem, targetNode: TreeNode) {
    switch (position) {
      case 'CHILD':
        if (!targetNode.data.item) {
          targetNode.data.item = [];
        }
        targetNode.data.item.push(newItem);
        break;

      case 'BEFORE':
        targetNode.parent.data.item.splice(targetNode.index, 0, newItem);
        break;

      case 'AFTER':
        targetNode.parent.data.item.splice(targetNode.index + 1, 0, newItem);
        break;
    }
  }


  /**
   * Copy the item in the data structure.
   * @param contextNode - The node to copy
   * @param targetNode - Destination node
   * @param position - ('AFTER'|'BEFORE'|'CHILD')
   */
  private copyItem(contextNode: TreeNode, targetNode: TreeNode, position: ('AFTER' | 'BEFORE' | 'CHILD') = 'AFTER') {
    const nodeData = contextNode.data;
    const newItem = copy(nodeData);
    newItem.text = 'Copy of ' + newItem.text;
    traverse(newItem).forEach(node => {
      if (node) {
        if (node.linkId)
          node.linkId = this.createLinkId();
        if (node[FormService.TREE_NODE_ID])
          node[FormService.TREE_NODE_ID] = Util.generateUniqueId();
      }
    });
    this.addNewItem(position, newItem, targetNode);
    this.treeComponent.treeModel.update();
    const result = this.formService.getTreeNodeByLinkId(newItem.linkId);
    if (result) {
      this.treeComponent.treeModel.setFocusedNode(result);
      this.formService.addTreeNodeStatus(result.id.toString(), result.data.linkId);
      this.formService.addLinkIdToLinkIdTracker(this.focusNode.id.toString(), this.focusNode.data.linkId);
    }
  }

  /**
   * Create a new linkId
   * @returns A randomized number converted to string.
   */
  private createLinkId() {
    return Math.floor(100000000000 + Math.random() * 900000000000).toString();
  }

  /**
   * Identify if the selected node has an error.
   * @param node - Selected node.
   * @returns True if the select node contains error, otherwise false.
   */
  hasError(node: TreeNode): boolean {
    if (this.isViewInited)
      return this.formService.isTreeNodeHasErrorById(node.id.toString(), true);
    return false;
  }

  /**
   * Display a dialog indicating that the drop operation cannot be performed.
   * @param action - Action being performed.
   * @param message Optional custom message for the dialog.
   */
  showDropNotAllowedDialog(action: string, message?: string): void {
    const modalRef = this.modalService.open(ConfirmDlgComponent);
    modalRef.componentInstance.title = `${action} Not Allowed`;
    modalRef.componentInstance.message = message || "This item cannot be dropped here due to validation or type restrictions.";
    modalRef.componentInstance.type = MessageType.DANGER;
    // No further action needed on close; dialog is for information only.
  }

  /**
   * Handles the 'dragover' event when an item is dragged over a specific element.
   * Updates the mouse location to ensure the custom tooltip is displayed
   * correctly under the mouse cursor.
   * @param event - the 'dragover' event triggered by the mouse.
   */
  onMouseDragOver(event: MouseEvent): void {
    this.errorTooltip.updateTooltipMouseLocation(event.pageX, event.pageY);
  }

  /**
   * Handles the 'mouseover' event when the mouse hovers over a specific element.
   * Hides the tooltip that was displayed during the drag process.
   * @param event - the 'mouseover' event triggered by the mouse.
   */
  onMouseOver(event: MouseEvent): void {
    this.errorTooltip.showTooltip(false);
  }



  /**
   * Sets the __$isHovered property to true on the node's data when a drag-over event occurs.
   * This can be used to visually highlight the node as a potential drop target.
   * @param node - The TreeNode being dragged over.
   */
  onDragOver(node: TreeNode): void {
    node.data.__$isHovered = true;
  }

  /**
   * Sets the __$isHovered property to false on the node's data when a drag-leave event occurs.
   * This removes any visual highlight from the node as a drop target.
   * @param node - The TreeNode that the drag has left.
   */
  onDragLeave(node: TreeNode) {
    delete node.data.__$isHovered;
  }

  /**
   * Retrieves all error messages for the currently focused node.
   * Collects both field messages for restriction conflicts and the first message for other error keys.
   * @returns An array of error message strings for display in the UI.
   */
  getNodeErrors(): string[] {
    const nodeIdStr = this.focusNode.id.toString();
    const nodeStatus = this.formService.getTreeNodeStatusById(nodeIdStr);
    const errorMessages = [];
    if (nodeStatus && nodeStatus.errors) {
      const errorKeys = Object.keys(nodeStatus.errors);
      for (const key of errorKeys) {
        const errors = nodeStatus.errors[key] || [];
        const displayedErrors = ['restrictionPairs', 'restrictionNumbers', 'restrictionRegex', 'restrictionMime', 'restrictionDuplicates'].includes(key) ? errors : errors.slice(0, 1);
        for (const error of displayedErrors) {
          if (error?.message) {
            errorMessages.push(`${error.message}`);
          }
        }
      }
    }
    return errorMessages;
  }
}
