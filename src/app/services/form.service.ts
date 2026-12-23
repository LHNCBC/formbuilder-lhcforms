/**
 * Form related helper functions.
 */
import {DOCUMENT, inject, Injectable, SimpleChange} from '@angular/core';
import {TreeModel, TreeNode} from '@bugsplat/angular-tree-component';
import fhir from 'fhir/r4';
import {NgbModal, NgbModalRef} from '@ng-bootstrap/ng-bootstrap';
import {MessageDlgComponent, MessageDlgOptions, MessageType} from '../lib/widgets/message-dlg/message-dlg.component';
import {Observable, Subject, firstValueFrom} from 'rxjs';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {JsonPointer} from 'json-ptr';
import {JSONPath} from 'jsonpath-plus';
import {getSupportedLFormsVersions, loadLForms} from 'lforms-loader';

import {FHIR_VERSION_TYPE, FHIR_VERSIONS, GuidingStep, Util} from '../lib/util';
import {FetchService} from './fetch.service';
import {ExtensionsService} from './extensions.service';
import {SchemaService} from './schema.service';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import {ISchema} from "@lhncbc/ngx-schema-form";
import {ImportQuestionnaireService} from "./import.questionnaire.service";
import {PREFERRED_TERMINOLOGY_SERVER_URI} from "../lib/constants/constants";
import {AttachmentUtil} from '../lib/attachment-util';
import JSON5 from 'json5';
import copy from 'fast-copy';
import {
  ContainedResourceService,
  ContainedResourceVersionRecord
} from './contained-resource.service';
import {AutosaveStorageService} from './autosave-storage.service';

declare var LForms: any;

export interface ErrorNode {
  [fieldName:string]: any [];
}

export interface TreeNodeStatus{
  treeNodeId: string;
  linkId: string;
  hasError?: boolean;
  childHasError?: boolean;
  errorMessage?: string;
  errors?: ErrorNode;
}

export type TreeNodeStatusMap = {
  [key:string]: TreeNodeStatus;
}

export type LinkIdTrackerMap = {
  [linkIdKey:string] : string[];
}

export type Layout = {
  formLayout: any,
  widgets: any,
  widgetsMap: any,
  overridePropertyLabels: any,
  widgetPresetMap?: {[widgetName: string]: string}
}

@Injectable({
  providedIn: 'root'
})
export class FormService {
  // Safety cap for total Identifier levels rendered by schema expansion.
  // Level count includes the top-level Identifier row itself.
  private static readonly IDENTIFIER_RECURSION_LEVELS = 10;
  static readonly R5_QUANTITY_COMPARATOR_ERROR =
    'Quantity comparator "ad" is supported only in FHIR R5. Choose another comparator before exporting to R4 or STU3.';
  // Optional deployment configuration of the LHC-Forms source, relative to the base href.
  static readonly LFORMS_CONFIG_URL = 'assets/lforms-config.json5';
  // Oldest LHC-Forms major version supported. FHIR R5, which the builder uses to import and convert forms,
  // requires 36.0.0; the autocomplete-lhc version the builder's styles and tests rely on requires 36.20.1.
  static readonly MIN_CONFIGURED_LFORMS_MAJOR_VERSION = 37;
  // The lforms-loader functions used by loadLFormsLib(), held here so tests can stub them; ES module
  // exports cannot be spied on.
  static readonly lformsLoader = {getSupportedLFormsVersions, loadLForms};

  private _document = inject<Document>(DOCUMENT);
  private modalService = inject(NgbModal);
  private http = inject(HttpClient);
  private liveAnnouncer = inject(LiveAnnouncer);
  private schemaService = inject(SchemaService);

  static _lformsLoaded$ = new Subject<string>();
  static readonly TREE_NODE_ID = "__$treeNodeId";
  _validationStatusChanged$: Subject<void> = new Subject<void>();

  private _loading = false;
  private windowOpenerNotificationError = '';
  // Set when the window-open API session ended with a 'closed' or 'canceled' message.
  private windowOpenerSessionEnded = false;
  _guidingStep$: Subject<GuidingStep> = new Subject<GuidingStep>();
  _formReset$: Subject<void> = new Subject<void>();
  _formChanged$: Subject<SimpleChange> = new Subject<SimpleChange>();
  _treeNodeMoved$: Subject<void> = new Subject<void>();
  _advPanelState = {
    formLevel: true,
    itemLevel: true,
    valueSet: true,
    binary: true
  }

  // Whether the user was warned that autosave failed; see reportAutoSaveError().
  private autoSaveErrorReported = false;
  // Whether the user was warned that no browser storage is accessible; see reportStorageUnavailable().
  private storageUnavailableReported = false;
  treeModel: TreeModel;
  itemSchema: any = {properties: {}};
  flSchema: any = {properties: {}};
  valueSetSchema: any = {properties: {}};
  extensionSchema: any = {properties: {}};
  usageContextSchema: any = {properties: {}};
  binarySchema: any = {properties: {}};
  identifierSchema: any = {properties: {}};

  snomedUser = false;
  _lformsVersion = '';
  _lformsErrorMessage = null;
  _windowOpenerUrl: string = null;
  // Origin of _windowOpenerUrl, the only origin messages are exchanged with.
  private _windowOpenerOrigin: string = null;
  _windowOpenerFhirVersion: FHIR_VERSION_TYPE = "R4";

  fetchService = inject(FetchService);
  formLevelExtensionService = inject(ExtensionsService);

  treeNodeStatusMap: TreeNodeStatusMap;
  linkIdTracker:LinkIdTrackerMap = {};

  // All operators
  operatorOptions: any [] = [
    {option: 'exists', label: 'Not empty'},
    {option: 'notexists', label: 'Empty'},
    {option: '=', label: '='},
    {option: '!=', label: '!='},
    {option: '>', label: '>'},
    {option: '<', label: '<'},
    {option: '>=', label: '>='},
    {option: '<=', label: '<='}
  ];

  // A subset of operators for certain types
  operatorOptions2: any [] = this.operatorOptions.filter((e) => {
    return (
      e.option === 'exists' ||
      e.option === 'notexists' ||
      e.option === '=' ||
      e.option === '!='
    );
  });

  // Attachment enableWhen conditions only test whether an answer exists.
  attachmentOperatorOptions: any [] = this.operatorOptions.filter((e) => {
    return e.option === 'exists' || e.option === 'notexists';
  });

  // Operators based on type.
  enableWhenOperatorOptions = {
    decimal: this.operatorOptions,
    integer: this.operatorOptions,
    quantity: this.operatorOptions,
    date: this.operatorOptions,
    dateTime: this.operatorOptions,
    time: this.operatorOptions,
    string: this.operatorOptions,
    text: this.operatorOptions,
    url: this.operatorOptions2,
    boolean: this.operatorOptions2,
    coding: this.operatorOptions2,
    attachment: this.attachmentOperatorOptions,
    reference: this.operatorOptions2
  };
  private importService = inject(ImportQuestionnaireService);
  private containedResourceService = inject(ContainedResourceService);
  private autosaveStorage = inject(AutosaveStorageService);

  /**
   * Disable the autosave unload confirmation when a window-open host receives the changes.
   * A prompt that lets the user stay could otherwise follow a "closed" notification.
   */
  constructor() {
    this.autosaveStorage.isUnloadGuardEnabled = () => !this.hasWindowOpenerHost();
  }

  /**
   * Check whether a window-open host page receives the changes of the form.
   *
   * @returns True when the form builder was opened by a host page that is still available.
   */
  private hasWindowOpenerHost(): boolean {
    return !!(this.windowOpenerOrigin && this.getHostWindow());
  }

  /**
   * Load and prepare editor schemas, layouts, and the LHC-Forms library.
   * @returns Whether all editor resources were initialized successfully.
   */
  async initialize(): Promise<boolean> {
    try {
      // Load configuration files
      let fhirSchemaDefinitions: ISchema,
        flLayout: Layout,
        itemLayout: Layout,
        ngxFlSchema: ISchema,
        ngxItemSchema: ISchema,
        ngxVSSchema: ISchema,
        vsLayout: Layout,
        extLayout: Layout,
        usageContextLayout: Layout,
        identifierLayout: Layout;

      const assetPaths = [
        'assets/fhir-definitions.schema.json5',
        'assets/fl-fields-layout.json5',
        'assets/items-layout.json5',
        'assets/ngx-fl.schema.json5',
        'assets/ngx-item.schema.json5',
        'assets/ngx-vs.schema.json5',
        'assets/value-set-fields-layout.json5',
        'assets/extension-fields-layout.json5',
        'assets/usage-context-fields-layout.json5',
        'assets/identifier-fields-layout.json5',
        'assets/shared-widget-presets.json5',
      ];
      const results = await Util.loadJson5Assets(this.http, assetPaths);
      fhirSchemaDefinitions = results[assetPaths[0]];
      flLayout = results[assetPaths[1]];
      itemLayout = results[assetPaths[2]];
      ngxFlSchema = results[assetPaths[3]];
      ngxItemSchema = results[assetPaths[4]];
      ngxVSSchema = results[assetPaths[5]];
      vsLayout = results[assetPaths[6]];
      extLayout = results[assetPaths[7]];
      usageContextLayout = results[assetPaths[8]];
      identifierLayout = results[assetPaths[9]];
      const sharedWidgetPresets = results[assetPaths[10]]?.presets || {};
      [
        flLayout,
        itemLayout,
        vsLayout,
        extLayout,
        usageContextLayout,
        identifierLayout
      ].forEach((layout) => this.applyWidgetPresets(layout, sharedWidgetPresets));
      const extSchema = JSON.parse(JSON.stringify(fhirSchemaDefinitions.definitions.Extension));
      const binarySchema = JSON.parse(JSON.stringify(fhirSchemaDefinitions.definitions.Binary));

      [
        {schema: ngxItemSchema as any, layout: itemLayout},
        {schema: ngxFlSchema as any, layout: flLayout},
        {schema: ngxVSSchema as any, layout: vsLayout},
        {schema: extSchema as any, layout: extLayout},
        {schema: binarySchema as any, layout: {} as Layout} // TODO - Place holder for Binary layout
      ].forEach((obj) => {
        if(!obj.schema.definitions) {
          obj.schema.definitions = {};
        }
        obj.schema.definitions = JSON.parse(JSON.stringify(fhirSchemaDefinitions.definitions));
        this.schemaService.addAttachmentPrimitiveMetadata(obj.schema);
        this.schemaService.addPrimitiveElementArrays(obj.schema);
        obj.schema.formLayout = obj.layout.formLayout;
        this.overrideSchemaWidgetFromLayout(obj.schema, obj.layout);
        this.overrideFieldLabelsFromLayout(obj.schema, obj.layout);
      });
      this.addIdentifierToValueSetReferences(ngxVSSchema);
      extSchema.widget = {id: 'row-layout', keyField: '/__$valueType'};
      this.schemaService.addDefaultWidgets(extSchema, extLayout);
      this.addValueXFieldsToExtensionLayout(extSchema);
      this.addVisibleIfToExtensionSchema(extSchema);
      this.schemaService.setValueXCategoryMap(extSchema);

      this.itemSchema = ngxItemSchema;
      this.flSchema = ngxFlSchema;
      const baseIdentifierSchema = JSON.parse(JSON.stringify(this.flSchema?.properties?.identifier?.items || {type: 'object', properties: {}}));

      this.addIdentifierAssignerField(this.flSchema?.properties?.identifier?.items, baseIdentifierSchema, identifierLayout, false);

      this.identifierSchema = JSON.parse(JSON.stringify(baseIdentifierSchema));
      this.addIdentifierAssignerField(this.identifierSchema, baseIdentifierSchema, identifierLayout, true);
      this.identifierSchema.widget = {id: 'row-layout'};
      this.identifierSchema.formLayout = identifierLayout?.formLayout;
      this.overrideSchemaWidgetFromLayout(this.identifierSchema, identifierLayout);
      this.overrideFieldLabelsFromLayout(this.identifierSchema, identifierLayout);

      this.addIdentifierToUsageContextReference(this.flSchema?.properties?.useContext?.items, identifierLayout, false);
      this.usageContextSchema = JSON.parse(JSON.stringify(this.flSchema?.properties?.useContext?.items || {type: 'object', properties: {}}));
      delete this.usageContextSchema.properties?.__$valueSummary;
      this.usageContextSchema.definitions = JSON.parse(JSON.stringify(this.flSchema.definitions || {}));
      this.removeUsageContextRangeComparators(this.usageContextSchema);
      this.addValueTypeToUsageContextSchema(this.usageContextSchema);
      this.addIdentifierToUsageContextReference(this.usageContextSchema, identifierLayout, true);
      this.usageContextSchema.widget = {id: 'row-layout'};
      this.usageContextSchema.formLayout = usageContextLayout?.formLayout;
      this.overrideSchemaWidgetFromLayout(this.usageContextSchema, usageContextLayout);
      this.overrideFieldLabelsFromLayout(this.usageContextSchema, usageContextLayout);

      this.valueSetSchema = ngxVSSchema;
      delete this.valueSetSchema.definitions.ValueSet;
      delete this.valueSetSchema.definitions.ResourceList;
      delete this.valueSetSchema.properties.contained;
      this.extensionSchema = extSchema;
      this.binarySchema = binarySchema;
      delete this.binarySchema.definitions.Binary;
      // Load lforms. Its failures, including an invalid configuration file, are not JSON5 resource failures.
      let ok: string;
      try {
        ok = await this.loadLFormsLib();
      }
      catch(error) {
        console.error(error);
        this._lformsVersion = 'ERROR';
        FormService._lformsLoaded$.error(new Error(`Failed to load LHC-Forms: ${error?.message ?? error}`));
        return false;
      }
      if(ok) {
        this._lformsVersion = LForms.lformsVersion;
        FormService._lformsLoaded$.next(this._lformsVersion);
        return true;
      } else {
        this._lformsVersion = 'ERROR';
        console.error(`LForms failed to load`);
        FormService._lformsLoaded$.error(new Error('LForms failed to load'));
        return false;
      }
    } catch(error) {
      console.error(error);
      this._lformsVersion = 'ERROR';
      FormService._lformsLoaded$.error(new Error(`JSON5 resources failed to load: ${error?.message ?? error}`));
      return false;
    }
  }


  /**
   * Get resource schema based on the resource type.
   *
   * @param resourceType - FHIR resource type whose specialized editor schema is requested.
   * @returns Specialized schema, or null when Form Builder treats the resource as opaque JSON.
   */
  getResourceSchema(resourceType: string) {
    let ret = null;
    if(resourceType === 'Binary') {
      ret = this.binarySchema;
    }
    else if(resourceType === 'ValueSet') {
      ret = this.valueSetSchema;
    }
    return ret;
  }

  /**
   * Add visibleIf condition to each value[x] in extension schema.
   * This is used to show/hide the value[x] fields based on the valueType field.
   * @param schema - Extension schema object.
   */
  addVisibleIfToExtensionSchema(schema: ISchema) {
    if(!schema) {
      return;
    }
    // Add visibleIf to the extension schema. The element field of a value[x], e.g.
    // _valueString, is visible with its value[x], so it is dropped when the value type changes.
    for(const key in schema.properties) {
      if(key.startsWith('value') || key.startsWith('_value')) {
        schema.properties[key].visibleIf = {
          "allOf": [
            {
              "__$valueType": [key.replace(/^_/, '')],
            },
            {
              "__$isValueX": [true],
            },
          ]
        };
      }
    }
    schema.properties.__$valueType.visibleIf = {
      "__$isValueX": [true]
    }
    schema.properties.extension.visibleIf = {
      "__$isValueX": [false]
    }
  }

  addValueXFieldsToExtensionLayout(schema: ISchema) {
    if(!schema) {
      return;
    }

    schema.formLayout = schema.formLayout || {};
    schema.formLayout.basic = schema.formLayout.basic || [];

    const showFieldsObj = schema.formLayout.basic.find((el) => {
      return !!el.showFields;
    });
    showFieldsObj.showFields  = showFieldsObj.showFields || [];


    // Add value[x] fields to the extension layout.
    const valueXFields = Object.keys(schema.properties)
      .filter((key) => key.startsWith('value'))
      .map((valueX) => {
        return {field: valueX, col: 12};
      });
    showFieldsObj.showFields.push(...valueXFields);
  }

  /**
   * Load LForms library.
   * @returns Promise resolving to the loaded version of LForms.
   */
  getExtensionSchema() {
    return this.extensionSchema;
  }
  /**
   * Override schema.widget with widget definitions from layout.
   * @param schema - Schema object typically from *-schema.json file.
   * @param widgets - widgets definitions from layout files.
   * @param widgetsMap - An object mapping widget type to list of json pointers to select fields in schema. The selected field's widget
   *   definition is replaced with widget definitions from the layout.
   *   See src/assets/*layout.json5 and src/assets/*schema.json5 files for more information.
   */
  overrideSchemaWidgetFromLayout(schema: ISchema, {widgets, widgetsMap}) {
    if(!widgetsMap || !widgets) {
      return;
    }

    Object.keys(widgetsMap).forEach((widgetType) => {
      const widgetInfo = widgets[widgetType];
      if(widgetInfo) {
        const fieldJsonPaths: string[] = widgetsMap[widgetType];
        fieldJsonPaths?.forEach((path) => {
          const pointers = JSONPath({path, json: schema, resultType: 'pointer'});
          pointers.forEach((ptr: string) => {
            const fieldSchema: any = JsonPointer.get(schema, ptr);
            if(fieldSchema) {
              fieldSchema.widget = widgetInfo;
            }
          });
        });
      }
    });
  }

  /**
   * Resolve the shared widget presets explicitly requested by a feature layout.
   *
   * Feature-local widget definitions take precedence, allowing an intentional
   * specialization without changing other preset consumers.
   *
   * @param layout - Feature layout containing an optional local-to-preset map.
   * @param presets - Shared, deliberately named widget definitions.
   */
  applyWidgetPresets(layout: Layout, presets: {[presetName: string]: any}): void {
    if(!layout?.widgetPresetMap) {
      return;
    }

    const resolvedWidgets: {[widgetName: string]: any} = {};
    Object.entries(layout.widgetPresetMap).forEach(([widgetName, presetName]) => {
      const preset = presets[presetName];
      if(!preset) {
        throw new Error(`Unknown widget preset "${presetName}" requested for "${widgetName}".`);
      }
      resolvedWidgets[widgetName] = JSON.parse(JSON.stringify(preset));
    });
    layout.widgets = {...resolvedWidgets, ...(layout.widgets || {})};
  }

  /**
   * Override field labels with custom labels. By default, title attribute of the field is used as label. To override default label,
   * custom labels are defined in layout file.
   * @param schema - Schema object.
   * @param overridePropertyLabels - An object defined in layout file.
   */
  overrideFieldLabelsFromLayout(schema: ISchema, {overridePropertyLabels}) {
    if(!overridePropertyLabels) {
      return;
    }

    Object.entries(overridePropertyLabels).forEach(([path, title]) => {
      const jPointers = JSONPath({path, json: schema, resultType: 'pointer'});
      jPointers.forEach((ptr: string) => {
        const fieldSchema: any = JsonPointer.get(schema, ptr);
        if(fieldSchema) {
          if(fieldSchema) {
            fieldSchema.title = title;
          }
        }
      });
    });
  }

  /**
   * Get item level schema
   */
  getItemSchema() {
    return this.itemSchema;
  }

  /**
   * Get form level schema
   */
  getFormLevelSchema() {
    return this.flSchema;
  }

  /**
   * Clone UsageContext dialog schema.
   */
  cloneUsageContextSchema() {
    return JSON.parse(JSON.stringify(this.usageContextSchema));
  }

  /**
   * Clone identifier dialog schema.
   */
  cloneIdentifierSchema(maxVisibleAssignerDepth = FormService.IDENTIFIER_RECURSION_LEVELS - 1) {
    const schema = JSON.parse(JSON.stringify(this.identifierSchema));
    this.trimIdentifierAssignerRecursion(schema, maxVisibleAssignerDepth);
    return schema;
  }

  /**
   * Add a UI-only value type selector to UsageContext and show only the selected value[x].
   *
   * @param schema - UsageContext schema used by the edit dialog.
   */
  private addValueTypeToUsageContextSchema(schema: any) {
    if(!schema?.properties) {
      return;
    }
    const valueTypes = ['valueCodeableConcept', 'valueQuantity', 'valueRange', 'valueReference'];
    schema.properties.__$valueType = {
      type: 'string',
      title: 'Value',
      enum: valueTypes,
      widget: {id: 'select'}
    };
    valueTypes.forEach((valueType) => {
      if(schema.properties[valueType]) {
        schema.properties[valueType].visibleIf = {
          '__$valueType': [valueType]
        };
      }
    });
  }

  /**
   * Remove Quantity.comparator from UsageContext Range endpoints.
   *
   * The generated JSON schema reuses Quantity for Range.low/high, but FHIR
   * prohibits comparators on Range boundaries.
   *
   * @param schema - UsageContext dialog schema to constrain.
   */
  private removeUsageContextRangeComparators(schema: any): void {
    delete schema?.properties?.valueRange?.properties?.low?.properties?.comparator;
    delete schema?.properties?.valueRange?.properties?.high?.properties?.comparator;
  }

  /**
   * Add the next editable Identifier.assigner.identifier schema level.
   *
   * The FHIR Reference schema includes Reference.identifier, but the form-level
   * Questionnaire.identifier schema has an inline copy of Reference for assigner. Because that
   * inline copy does not inherit changes from definitions.Reference, we add only the next editable
   * Identifier.assigner.identifier level here.
   *
   * The form-level schema keeps the FHIR object shape. The dialog schema uses an
   * array wrapper with maxItems: 1 so the existing identifier table can edit it. Each nested dialog
   * receives a fresh schema with its own next level instead of pre-expanding a fixed depth.
   *
   * @param schema - Identifier schema node to patch.
   * @param baseIdentifierSchema - Base Identifier schema used to build the next level.
   * @param layout - Identifier layout settings to keep nested rendering consistent.
   * @param tableWrapper - True to wrap the identifier in a maxItems: 1 array for table editing.
   */
  private addIdentifierAssignerField(schema: any, baseIdentifierSchema: any, layout: Layout, tableWrapper: boolean): void {
    const assignerProps = schema?.properties?.assigner?.properties;
    if(!assignerProps) {
      return;
    }

    const childIdentifier = JSON.parse(JSON.stringify(baseIdentifierSchema));
    if(childIdentifier?.properties?.assigner?.properties) {
      delete childIdentifier.properties.assigner.properties.identifier;
      childIdentifier.properties.assigner.additionalProperties = true;
    }
    childIdentifier.widget = {id: 'row-layout'};
    childIdentifier.formLayout = layout?.formLayout;
    this.overrideSchemaWidgetFromLayout(childIdentifier, layout);
    this.overrideFieldLabelsFromLayout(childIdentifier, layout);
    childIdentifier.title = childIdentifier.title || 'Identifier';

    if(!tableWrapper) {
      assignerProps.identifier = childIdentifier;
      return;
    }

    assignerProps.identifier = {
      type: 'array',
      items: childIdentifier,
      minItems: 0,
      maxItems: 1,
      title: 'Identifier',
      description: 'nested identifier',
      widget: JSON.parse(JSON.stringify(layout?.widgets?.identifierTable || {
        id: 'identifier',
        labelPosition: 'left',
        labelClasses: 'col-sm-2 ps-0 pe-1',
        controlClasses: 'col-sm-10',
        addButtonLabel: 'Add new identifier',
        addDefaultItemIfEmpty: false,
        showFields: [
          {field: 'value', col: 4, nolabel: true},
          {field: 'system', col: 4, nolabel: true},
          {field: 'use', col: 3, nolabel: true}
        ]
      }))
    };
  }

  /**
   * Trim visible Identifier.assigner.identifier recursion while preserving hidden data.
   *
   * @param schema - Identifier schema node to trim.
   * @param depth - Number of visible assigner.identifier table levels to keep.
   */
  private trimIdentifierAssignerRecursion(schema: any, depth: number): void {
    const assignerProps = schema?.properties?.assigner?.properties;
    if(!assignerProps) {
      return;
    }

    if(depth <= 0) {
      delete assignerProps.identifier;
      schema.properties.assigner.additionalProperties = true;
      return;
    }

    const nestedIdentifier = assignerProps.identifier?.items || assignerProps.identifier;
    if(nestedIdentifier) {
      this.trimIdentifierAssignerRecursion(nestedIdentifier, depth - 1);
    }
  }

  /**
   * Restore Reference.identifier in UsageContext.valueReference.
   *
   * The generated schema omits Reference.identifier to avoid circular Reference -> Identifier
   * recursion. UsageContext needs that field, so the dialog schema wraps it as a max-one
   * identifier table while the form-level schema keeps the FHIR object shape.
   *
   * @param schema - UsageContext schema node to patch.
   * @param layout - Identifier layout settings for the nested table widget.
   * @param tableWrapper - True to wrap Reference.identifier as a one-row array table.
   */
  private addIdentifierToUsageContextReference(schema: any, layout: Layout, tableWrapper: boolean): void {
    const referenceProps = schema?.properties?.valueReference?.properties;
    if(!referenceProps) {
      return;
    }

    if(!tableWrapper) {
      referenceProps.identifier = JSON.parse(JSON.stringify(this.flSchema?.properties?.identifier?.items || this.identifierSchema));
      referenceProps.identifier.title = 'Identifier';
      referenceProps.identifier.description = 'An identifier for the target resource.';
      return;
    }

    const identifierTableSchema = JSON.parse(JSON.stringify(this.identifierSchema));
    delete identifierTableSchema.definitions;
    this.trimIdentifierAssignerRecursion(identifierTableSchema, 1);
    referenceProps.identifier = {
      type: 'array',
      items: identifierTableSchema,
      minItems: 0,
      maxItems: 1,
      title: 'Identifier',
      description: 'An identifier for the target resource.',
      widget: JSON.parse(JSON.stringify(layout?.widgets?.identifierTable || {
        id: 'identifier',
        labelPosition: 'left',
        labelClasses: 'col-sm-2 ps-0 pe-1',
        controlClasses: 'col-sm-10',
        addButtonLabel: 'Add new identifier',
        addDefaultItemIfEmpty: false,
        showFields: [
          {field: 'value', col: 4, nolabel: true},
          {field: 'system', col: 4, nolabel: true},
          {field: 'use', col: 3, nolabel: true}
        ]
      }))
    };
  }

  /**
   * Restore Reference.identifier in the contained ValueSet schema without
   * recreating the Reference -> Identifier -> assigner -> Reference cycle.
   *
   * The scoped Identifier uses an inline, non-recursive assigner Reference.
   * Deeper imported assigner identifiers remain additional properties so they
   * survive unrelated ValueSet edits even though this editor does not render
   * them.
   *
   * @param schema - ValueSet resource schema to patch.
   */
  private addIdentifierToValueSetReferences(schema: any): void {
    const referenceSchema = schema?.definitions?.Reference;
    const identifierSchema = schema?.definitions?.Identifier;
    if(!referenceSchema?.properties || !identifierSchema?.properties) {
      return;
    }

    const scopedIdentifier = JSON.parse(JSON.stringify(identifierSchema));
    const shallowAssignerReference = JSON.parse(JSON.stringify(referenceSchema));
    shallowAssignerReference.additionalProperties = true;
    scopedIdentifier.properties.assigner = shallowAssignerReference;
    referenceSchema.properties.identifier = scopedIdentifier;
  }

  /**
   * URL of the application using the window-open API (the referrer parameter).
   *
   * @returns The URL, or null if the window-open API is not used.
   */
  get windowOpenerUrl(): string {
    return this._windowOpenerUrl;
  }

  /**
   * Set the URL of the application using the window-open API, and its origin. Only an absolute http or https
   * URL is accepted. Otherwise, an error is logged and the URL is set to null, so that the form builder runs
   * without the window-open API, as if the referrer parameter was missing.
   *
   * @param url - URL of the application, i.e. the referrer parameter, or null to reset it.
   */
  set windowOpenerUrl(url: string) {
    this._windowOpenerUrl = null;
    this._windowOpenerOrigin = null;
    if(!url) {
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch (e) {
      parsedUrl = null;
    }
    if(parsedUrl?.protocol !== 'http:' && parsedUrl?.protocol !== 'https:') {
      console.error(`Ignoring the referrer parameter "${url}": it must be an absolute http or https URL.`);
      return;
    }
    this._windowOpenerUrl = url;
    this._windowOpenerOrigin = parsedUrl.origin;
  }

  /**
   * Origin of the application using the window-open API. Messages are only accepted from, and sent to, this
   * origin.
   *
   * @returns The origin of windowOpenerUrl, or null if the window-open API is not used.
   */
  get windowOpenerOrigin(): string {
    return this._windowOpenerOrigin;
  }

  /**
   * Window of the application using the window-open API: window.opener if the form builder was opened
   * with window.open(), or window.parent if it is embedded in an iframe.
   *
   * @returns The host window, or null if there is none.
   */
  getHostWindow(): Window | null {
    if(window.opener) {
      return window.opener;
    }
    return this.isEmbedded() ? window.parent : null;
  }

  /**
   * Check whether the form builder is embedded in an iframe (and not opened with window.open()).
   *
   * @returns True if embedded in an iframe, false otherwise.
   */
  isEmbedded(): boolean {
    return !window.opener && window.parent !== window;
  }

  /**
   * End the window-open API session, after the 'closed' or 'canceled' message was sent. Nothing is sent to
   * the host window afterwards, e.g. a pending questionnaire update of the last edit. Otherwise, a host that
   * only hides the embedded form builder would receive updates after the final message.
   */
  endWindowOpenerSession() {
    this.windowOpenerSessionEnded = true;
  }

  /**
   * Check whether the window-open API session has ended.
   *
   * @returns True if the 'closed' or 'canceled' message was sent, false otherwise.
   */
  isWindowOpenerSessionEnded(): boolean {
    return this.windowOpenerSessionEnded;
  }

  /**
   * Get the error of the last attempt to send a questionnaire to the window-open API application.
   *
   * @returns The error message if the questionnaire could not be converted to the requested FHIR version, or
   *   an empty string if it was sent.
   */
  getWindowOpenerNotificationError(): string {
    return this.windowOpenerNotificationError;
  }

  /**
   * FHIR version of the questionnaires sent to the application using the window-open API.
   *
   * @returns The requested version, or R4 if none was requested.
   */
  get windowOpenerFhirVersion(): FHIR_VERSION_TYPE {
    return this._windowOpenerFhirVersion;
  }

  /**
   * Setter
   * Set if the input is a valid version, otherwise ignore.
   */
  set windowOpenerFhirVersion(version: string) {
    const v = version?.toUpperCase() as FHIR_VERSION_TYPE;
    this._windowOpenerFhirVersion =
      FHIR_VERSIONS[v] !== undefined
        ? v
        : this._windowOpenerFhirVersion;
  }

  get lformsVersion(): string {
    return this._lformsVersion;
  }

  /**
   * Check whether initialize() has loaded the schemas and LForms. Loading a questionnaire
   * needs both, e.g. to detect its FHIR version with LForms.
   *
   * @returns True once LForms is loaded; false while loading or after a failure.
   */
  get lformsReady(): boolean {
    return !!this._lformsVersion && this._lformsVersion !== 'ERROR';
  }

  get lformsErrorMessage(): string | null {
    return this._lformsErrorMessage;
  }
  set loading(loading: boolean) {
    this._loading = loading;
  }

  get loading(): boolean {
    return this._loading;
  }

  /**
   * Access guiding step observable.
   */
  get guidingStep$(): Observable<string> {
    return this._guidingStep$.asObservable();
  }

  /**
   * Scroll to Question Code field in the form.
   */
  scrollToCodeField(): void {
    const fLabelsList = this._document.querySelectorAll('form div.lfb-row label');
    if(fLabelsList) {
      Array.from(fLabelsList).find((fLabel) => {
        if((<HTMLElement>fLabel).innerText.trim().toLowerCase() === 'question code') {
          const fieldRow = fLabel.closest('div.lfb-row');
          const cLabelList = fLabel.closest('div.row')?.querySelectorAll('label');
          if(cLabelList) {
            Array.from(cLabelList).find((cLabel) => {
              if((<HTMLElement>cLabel).innerText.trim().toLowerCase() === 'include code') {
                cLabel.scrollIntoView({behavior: 'smooth'});
                cLabel.click();
                setTimeout(() => {
                  (fieldRow.nextElementSibling.querySelector('table tbody tr td input') as HTMLElement).focus();
                });
                return true;
              }
            });
          }
          return true;
        }
      });
    }
  }

  static get lformsLoaded$(): Observable<string> {
    return FormService._lformsLoaded$.asObservable();
  }

  /**
   * Getter for validation status changed Observable
   */
  get validationStatusChanged$(): Observable<void> {
    return this._validationStatusChanged$.asObservable();
  }

  /**
   * Getter for form reset Observable
   */
  get formReset$(): Observable<void> {
    return this._formReset$.asObservable();
  }

  /**
   * Form changed getter. Triggered when new form is loaded, such as clicking different node on the sidebar.
   * @return - Observable resolving to SimpleChange object.
   */
  get formChanged$(): Observable<SimpleChange> {
    return this._formChanged$.asObservable();
  }

  /**
   * Getter for the tree node moved Observable. It emits after an item is moved in the tree,
   * which changes the ancestors of the moved item and its descendants.
   * @return - Observable that emits after each move.
   */
  get treeNodeMoved$(): Observable<void> {
    return this._treeNodeMoved$.asObservable();
  }

  /**
   * Setter for form level advanced panel state
   */
  set formLevel(collapse: boolean) {
    this._advPanelState.formLevel = collapse;
  }

  /**
   * Getter for form level advanced panel state
   */
  get formLevel(): boolean {
    return this._advPanelState.formLevel;
  }

  /**
   * Setter for item level advanced panel state
   */
  set itemLevel(collapse: boolean) {
    this._advPanelState.itemLevel = collapse;
  }

  /**
   * Getter for item level advanced panel state
   */
  get itemLevel(): boolean {
    return this._advPanelState.itemLevel;
  }

  /**
   * Setter for item level advanced panel state
   */
  set valueSetResource(collapse: boolean) {
    this._advPanelState.valueSet = collapse;
  }

  /**
   * Getter for item level advanced panel state
   */
  get valueSetResource(): boolean {
    return this._advPanelState.valueSet;
  }

  /**
   * Setter for item level advanced panel state
   */
  set binaryResource(collapse: boolean) {
    this._advPanelState.binary = collapse;
  }

  /**
   * Getter for item level advanced panel state
   */
  get binaryResource(): boolean {
    return this._advPanelState.binary;
  }

  /**
   * Trigger formChanged$ observable with form changes.
   *
   * @param change - SimpleChange object representing changes to the form.
   */
  formChanged(change: SimpleChange): void {
    this._formChanged$.next(change);
  }

  /**
   * Notify form reset event.
   */
  resetForm(): void {
    this._formReset$.next(null);
  }

  /**
   * Notify the listeners that an item was moved in the tree.
   */
  notifyTreeNodeMoved(): void {
    this._treeNodeMoved$.next();
  }

  /**
   * Inform the listeners of change in step.
   * @param step
   */
  setGuidingStep(step: GuidingStep) {
    this._guidingStep$.next(step);
  }

  /**
   * Traverses through the tree nodes, stores each node in the 'validationNodes'
   * array, and returns this array to be used for validation during initialization.
   * @returns - array of TreeNodes.
   */
  loadValidationNodes(): TreeNode[] {
    const validationNodes: TreeNode[] = [];
    function recurse(node: TreeNode): void {
      validationNodes.push(node);

      if (node.hasChildren) {
        for (const child of node.children) {
          recurse(child);
        }
      }
    }

    const roots = this.treeModel.roots;
    if (roots) {
      for (const root of roots) {
        recurse(root);
      }
    }

    return validationNodes;
  }


  /**
   * Recursively collects all linkIds from the given node and its descendant nodes.
   * @param node - The starting TreeNode.
   * @returns An array of linkIds for the node and all its children.
   */
  getLinkIdsForNodeAndDescendants(node: TreeNode): string[] {
    const linkIds: string[] = [];
    function recurse(n: TreeNode): void {
      linkIds.push(n.data.linkId);
      if (n.hasChildren) {
        for (const child of n.children) {
          recurse(child);
        }
      }
    }
    if (node) {
      recurse(node);
    }
    return linkIds;
  }

  /**
   * Checks if any node in the tree (excluding the specified root node) has an enableWhen.question
   * that matches any of the provided linkIds. Returns the matching linkId if found, otherwise null.
   * @param excludedRootNodeId - The tree node id to exclude from the search.
   * @param linkIds - Array of linkIds to check for references.
   * @returns The matching linkId if found, otherwise null.
   */
  hasEnableWhenReferenceToLinkIds(excludedRootNodeId: string, linkIds: string[]): string | null {
    let foundLinkId: string | null = null;
    function recurse(node: TreeNode): boolean {
      if ('enableWhen' in node.data && Array.isArray(node.data.enableWhen)) {
        const enableWhenList = node.data.enableWhen;
        for (let idx = 0; idx < enableWhenList.length; idx++) {
          const ew = enableWhenList[idx];
          if (linkIds.includes(ew.question)) {
            foundLinkId = node.data.linkId;
            return true; // Stop recursion immediately
          }
        }
      }
      if (node.hasChildren) {
        for (const child of node.children) {
          if (recurse(child)) return true;
        }
      }
      return null;
    }

    const roots = this.treeModel.roots;
    if (roots) {
      for (const root of roots) {
        if (root.data.__$treeNodeId !== excludedRootNodeId) {
          if (recurse(root)) break;
        }
      }
    }
    return foundLinkId;
  }

  /**
   * Walk through the treeModel and populate the TreeNodeStatus for each of the
   * TreeNodes into the TreeNodeStatusMap.
   */
  loadTreeNodeStatusMap(): void {
    const treeNodeStatusMap: TreeNodeStatusMap = {};
    function recurse(node: TreeNode): void {
      treeNodeStatusMap[node.data[FormService.TREE_NODE_ID]] = {
        treeNodeId: node.data[FormService.TREE_NODE_ID],
        linkId: (node.data.linkId) ? node.data.linkId : ''
      }

      if (node.hasChildren) {
        for (const child of node.children) {
          recurse(child);
        }
      }
    }

    if (!this.treeNodeStatusMap || Object.keys(this.treeNodeStatusMap).length === 0) {
      const roots = this.treeModel.roots;
      if (roots) {
        for (const root of roots) {
          recurse(root);
        }
      }

      this.treeNodeStatusMap = treeNodeStatusMap;
    }
  };

  /**
   * Add Tree Node Status for error tracking when an item is added to the Questionnaire
   * @param treeNodeId - tree node id
   * @param linkId - linkId associated with item of the node.
   */
  addTreeNodeStatus(treeNodeId: string, linkId: string): void {
    if (!(treeNodeId in this.treeNodeStatusMap)) {
      this.treeNodeStatusMap[treeNodeId] = {
        treeNodeId: treeNodeId,
        linkId: (linkId) ? linkId : ''
      }
    }
  };

  /**
   * Remove the Tree Node Status from error tracking when the item is deleted.
   * @param treeNodeId - tree node id
   */
  deleteTreeNodeStatus(treeNodeId: string): void {
    delete this.treeNodeStatusMap[treeNodeId];
  }

  /**
   * The 'linkId' must be unique within the questionnaire. Check if the edited 'linkId'
   * already exists in the questionnaire using the 'linkIdTracker'.
   * @param newLinkId - linkId associated with item of the node.
   * @param treeNodeId - tree node id.
   * @returns true if the edited 'linkId' is not unique, otherwie return false.
   */
  treeNodeHasDuplicateLinkIdByLinkIdTracker(newLinkId: string, treeNodeId: string): boolean {
    if (!treeNodeId || !this.treeNodeStatusMap)
      return false;

    return (newLinkId in this.linkIdTracker && ( this.linkIdTracker[newLinkId].length > 1 || (this.linkIdTracker[newLinkId].length === 1 && this.linkIdTracker[newLinkId].indexOf(treeNodeId.toString()) === -1)) );
  };

  /**
   * Check if the tree node for the given tree node id contains an error.
   * @param treeNodeId - tree node id.
   * @param includeChildNodes - indicates whether to include child nodes in this check.
   * @returns true if the tree node contains error, otherwise false.
   */
  isTreeNodeHasErrorById(treeNodeId: string, includeChildNodes: boolean = true): boolean {
    if (this.treeNodeStatusMap && this.treeNodeStatusMap[treeNodeId]) {
      const nodeHasError = ('hasError' in this.treeNodeStatusMap[treeNodeId]) ? this.treeNodeStatusMap[treeNodeId]['hasError'] : false;
      if (includeChildNodes) {
        const childNodeHasError = ('childHasError' in this.treeNodeStatusMap[treeNodeId]) ? this.treeNodeStatusMap[treeNodeId]['childHasError'] : false;
        return (nodeHasError || childNodeHasError);
      } else {
        return nodeHasError;
      }
    }
    return false;
  }

  /**
   * Check if the focus node contains an error.
   * @returns true if the focus node contains error, otherwise false.
   */
  isFocusNodeHasError(): boolean {
    if (this.treeModel) {
      const node = this.treeModel.getFocusedNode();
      if (node)
        return this.isTreeNodeHasErrorById(node.data[FormService.TREE_NODE_ID], false);
    }
    return false;
  }

  /**
   * Return the TreeNodeStatus for the given tree node id.
   * @param treeNodeId - tree node id.
   * @returns - TreeNodeStatus object if found, otherwise null.
   */
  getTreeNodeStatusById(treeNodeId: string): TreeNodeStatus | null {
    if (this.treeNodeStatusMap && (treeNodeId in this.treeNodeStatusMap)) {
      return this.treeNodeStatusMap[treeNodeId];
    }
    return null;
  }

  /**
   * Check if the sibling nodes contain errors.
   * @param node - current tree node
   * @returns true if any of the sibling nodes contain errors, otherwise false.
   */
  siblingHasError(node:TreeNode): boolean {
    let siblingHasError = false;
    if (node.parent && !node.isRoot && node.parent.hasChildren) {
      siblingHasError = node.parent.children.some((n) => {
        const siblingIdStr = n.data[FormService.TREE_NODE_ID];
        return node.data[FormService.TREE_NODE_ID] !== siblingIdStr && (this.treeNodeStatusMap[siblingIdStr]?.hasError ?? false);
      });
    }
    return siblingHasError;
  }

  /**
   * Set the ancestor nodes' 'childHasError' status to 'false'.
   * @param node - Ancestor node.
   */
  removeErrorFromAncestorNodes(node: TreeNode): void {
    const nodeIdStr = node.data[FormService.TREE_NODE_ID];
    if (nodeIdStr in this.treeNodeStatusMap) {
      this.treeNodeStatusMap[nodeIdStr]['childHasError'] = false;
    }

    if (node.parent && !node.isRoot &&
        (!('hasError' in this.treeNodeStatusMap[nodeIdStr]) || this.treeNodeStatusMap[nodeIdStr].hasError === false) &&
        (!('childHasError' in this.treeNodeStatusMap[nodeIdStr]) || !this.treeNodeStatusMap[nodeIdStr]['childHasError'])) {

      const siblingHasError = this.siblingHasError(node);
      if (!siblingHasError)
        this.removeErrorFromAncestorNodes(node.parent);
    }
  }

  /**
   * Set the ancestor nodes' 'childHasError' status to 'true'.
   * @param node - Ancestor node.
   */
  addErrorForAncestorNodes(node: TreeNode): void {
    const nodeIdStr = node.data[FormService.TREE_NODE_ID];

    if (nodeIdStr in this.treeNodeStatusMap) {
      this.treeNodeStatusMap[nodeIdStr]['childHasError'] = true;
    }

    // The root node may have parent, but it is not an item
    if (node.parent && !node.isRoot) {
      this.addErrorForAncestorNodes(node.parent);
    }
  }

  /**
   * Update validation status to the TreeNodeStatusMap.
   * @param treeNodeId - tree node id
   * @param linkId - linkId associated with item of the node.
   * @param fieldName - name of the field being validated.
   * @param errors - Null, if the validation passes. Set the 'hasError' status to 'false'
   *                 and the ancestor nodes' 'chilcHasError' status to 'false'.
   *                 Array of errors if the the validation fails. Set the 'hasError' status
   *                 to 'true' and the ancestor nodes' 'childHasError' status to 'true'.
   *                 Also stores the array of errors objects.
   */
  updateValidationStatus(treeNodeId: string, linkId: string, fieldName: string, errors: any[]): void {
    if (!this.treeNodeStatusMap || !this.treeNodeStatusMap[treeNodeId])
      return;

    this.treeNodeStatusMap[treeNodeId]['linkId'] = linkId;
    if (errors) {
      if (!this.treeNodeStatusMap[treeNodeId]['errors'])
        this.treeNodeStatusMap[treeNodeId]['errors'] = {};
      this.treeNodeStatusMap[treeNodeId]['errors'][fieldName] = errors;
      this.treeNodeStatusMap[treeNodeId]['hasError'] = true;
    } else {
      if (this.treeNodeStatusMap[treeNodeId]['errors'] && fieldName in this.treeNodeStatusMap[treeNodeId]['errors']) {
        this.liveAnnouncer.announce('Error is resolved for this node.');
        delete this.treeNodeStatusMap[treeNodeId]['errors'][fieldName];
      } else if (fieldName === "*") {
        // clear all error for the given treeNodeId.
        this.treeNodeStatusMap[treeNodeId]['errors'] = {};
      }

      this.treeNodeStatusMap[treeNodeId]['hasError'] = (Object.keys(this.treeNodeStatusMap[treeNodeId]?.errors ?? {}).length > 0);
    }

    const node = this.getTreeNodeById(treeNodeId);

    if (node && node.parent && !node.isRoot) {
      if (errors) {
        this.addErrorForAncestorNodes(node.parent);

      } else {
        // Only remove the error from ancestor nodes if
        // - the focus node does not contain errors
        // - the child nodes do not contain errors
        // - the sibling nodes do not contain errors
        const siblingHasError = this.siblingHasError(node);
        if (!siblingHasError && Object.keys(this.treeNodeStatusMap[treeNodeId]?.errors ?? {}).length === 0 &&
            (!('childHasError' in this.treeNodeStatusMap[treeNodeId]) || !this.treeNodeStatusMap[treeNodeId]['childHasError']))
          this.removeErrorFromAncestorNodes(node.parent);
      }
    }
  }

  /**
   * Delete the enableWhen error that matches the given rowIndex and adjusts the indices of the
   * remaining enableWhen error keys that are greater than the rowIndex from the TreeNodeStatusMap.
   *
   * The errors are tracked using the key format 'enableWhen_' + <row index>.  When an enableWhen
   * is deleted, the existing enableWhen errors may need to be shifted up accordingly.
   *
   * @param treeNodeId - tree node id.
   * @param rowIndex - the row index of the Enable When condition that is being deleted.
   */
  deleteErrorAndAdjustEnableWhenIndexes(treeNodeId: string, rowIndex: number): void {
    if (!this.treeNodeStatusMap || !this.treeNodeStatusMap[treeNodeId])
      return;

    const status = this.treeNodeStatusMap[treeNodeId];
    const errors = status.errors ?? {};
    const fieldName = `enableWhen_${rowIndex}`;
    if (fieldName in errors) {
      delete errors[fieldName];
    }

    const enableWhenKeys: Array<{ewKey: string, keyIndex: number}> = [];
    Object.keys(errors).forEach(ewKey => {
      const match = ewKey.match(/^enableWhen_(\d+)$/);
      const keyIndex = match ? Number(match[1]) : -1;

      if (!isNaN(keyIndex) && keyIndex > rowIndex) {
        enableWhenKeys.push({ewKey, keyIndex});
      }
    });

    enableWhenKeys.sort((a, b) => a.keyIndex - b.keyIndex).forEach(({ewKey, keyIndex}) => {
      errors[`enableWhen_${keyIndex - 1}`] = errors[ewKey];
      delete errors[ewKey];
    });

    status.errors = errors;
    status.hasError = (Object.keys(errors).length > 0);
    this._validationStatusChanged$.next(null);
  }


  /**
   * Remove treeNodeStatusMap from local storage.
   */
  clearAutoSavedTreeNodeStatusMap() {
    this.removeStorageItem('localStorage', 'treeMap');
    this.treeNodeStatusMap = {};
  }


  /**
   * Load and initialize the 'linkIdTracker' to track duplicate
   * 'linkIds' for each tree node.
   */
  loadLinkIdTracker(): void {
    Object.values(this.treeNodeStatusMap).map((node) => {
      const linkId = node.linkId;
      const nodeId = node.treeNodeId;

      if (linkId in this.linkIdTracker) {
        if (this.linkIdTracker[linkId].indexOf(nodeId) === -1)
          this.linkIdTracker[linkId].push(nodeId);
      } else {
        this.linkIdTracker[linkId] = [nodeId];
      }
    });
  }

  /**
   * Retrieve tree node ids for a specified 'linkId'.
   * @param linkId - linkId associated with item of the node.
   * @returns Array of tree node id(s) if found, otherwise null
   */
  getNodeIdsByLinkId(linkId: string): string[] | null {
    return ((linkId || linkId === '') && linkId in this.linkIdTracker) ? this.linkIdTracker[linkId] : null;
  }


  /**
   * Add the 'linkId' and associated tree node id to the 'linkIdTracker'.
   * @param treeNodeId - tree node id.
   * @param linkId - linkId associated with item of the node.
   */
  addLinkIdToLinkIdTracker(treeNodeId: string, linkId: string): void {
    if (linkId in this.linkIdTracker) {
      if (this.linkIdTracker[linkId].indexOf(treeNodeId) === -1)
        this.linkIdTracker[linkId].push(treeNodeId);
    } else {
      this.linkIdTracker[linkId] = [treeNodeId];
    }
  }

  /**
   * Remove the specified 'linkId' from the 'linkIdTracker', but if the 'linkId'
   * corresponds to an array containing multiple ids, only remove the matching
   * 'treeNodeId' from the array.
   * @param treeNodeId - tree node id.
   * @param linkId - linkId associated with item of the node.
   */
  removeLinkIdFromLinkIdTracker(treeNodeId: string, linkId: string): void {
    if (linkId in this.linkIdTracker) {
      if (this.linkIdTracker[linkId].length > 1) {
        const index = this.linkIdTracker[linkId].indexOf(treeNodeId);
        if (index > -1) {
          this.linkIdTracker[linkId].splice(index, 1);
        }
      } else {
        delete this.linkIdTracker[linkId];
      }
    }
  }

  /**
   * Update the 'linkIdTracker' whenever the 'linkId' value changes.
   * @param prevLinkId - existing linkId associated with item of the node.
   * @param newLinkId - updated linkId associated with item of the node.
   * @param treeNodeId - tree node id
   */
  updateLinkIdForLinkIdTracker(prevLinkId: string, newLinkId: string, treeNodeId: string): void {
    if (treeNodeId) {
      if (prevLinkId)
        this.removeLinkIdFromLinkIdTracker(treeNodeId, prevLinkId);
      this.addLinkIdToLinkIdTracker(treeNodeId, newLinkId);
    }
  }

  /**
   * Reset the linkIdTracker
   */
  clearLinkIdTracker(): void {
    this.linkIdTracker = {};
  }

  /**
   * Intended to collect source items for enable when logic
   * Get sources for focused item.
   */
  getSourcesExcludingFocusedTree(): TreeNode [] {
    let ret = null;
    if (this.treeModel) {
      const fNode = this.treeModel.getFocusedNode();
      ret = this.getEnableWhenSources(fNode);
    }
    return ret;
  }

  /**
   * Returns a list of EnableWhen operators based on the given answer type.
   * @param answerType - Type of the source item.
   * @returns - a list of operators associated with the given answer type.
   */
  getEnableWhenOperatorListByAnswerType(answerType: string): any [] {
    return this.enableWhenOperatorOptions[answerType];
  }

  /**
   * Get sources excluding the branch of a given node.
   * @param focusedNode
   * @param treeModel - Optional tree model to search. Default is this.treeModel.
   */
  getEnableWhenSources(focusedNode: TreeNode, treeModel?: TreeModel): TreeNode [] {
    if (!treeModel) {
      treeModel = this.treeModel;
    }
    let ret = null;
    if (treeModel) {
      ret = this.getEnableWhenSources_(treeModel.roots, focusedNode);
    }
    return ret;
  }


  /**
   * Get sources from a given list of nodes excluding the branch of focused node.
   * @param nodes - List of nodes to search
   * @param focusedNode - Reference node to exclude the node and its descending branch
   * @private
   */
  private getEnableWhenSources_(nodes: TreeNode [], focusedNode: TreeNode): TreeNode [] {
    const ret: TreeNode [] = [];
    for (const node of nodes) {
      if (node !== focusedNode) {
        if (node.data.type !== 'group' && node.data.type !== 'display') {
          ret.push(node);
        }
        if (node.hasChildren) {
          ret.push.apply(ret, this.getEnableWhenSources_(node.children, focusedNode));
        }
      }
    }
    return ret;
  }


  /**
   * Setter
   * @param treeModel
   */
  setTreeModel(treeModel: TreeModel) {
    this.treeModel = treeModel;
  }


  /**
   * Get node by its tree node id.
   * @param treeNodeId
   */
  getTreeNodeById(treeNodeId: number | string): TreeNode {
    return this.treeModel.getNodeById(treeNodeId);
  }


  /**
   * Get a node by linkId from entire tree.
   * @param linkId
   */
  getTreeNodeByLinkId(linkId: string): TreeNode {
    return this.findNodeByLinkId(this.treeModel?.roots, linkId);
  }

  /**
   * Checks if the focused node has sub-items.
   * @returns True if the focused node's data contains a non-empty 'item' array; otherwise, false.
   */
  hasSubItems(): boolean {
    return !!this.treeModel?.getFocusedNode()?.data?.item?.length;
  }

  /**
   * Get preferred terminology server walking along the ancestral tree nodes. Returns the first encountered server.
   * @param sourceNode - Tree node to start the traversal.
   * @return - Returns the url of the terminology server extracted from the extension.
   */
  getPreferredTerminologyServer(sourceNode: TreeNode): string {
    let ret = null;
    Util.traverseAncestors(sourceNode, (node) => {
      const found = node.data.extension?.find((ext: fhir.Extension) => {
        return ext.url === PREFERRED_TERMINOLOGY_SERVER_URI
      });
      ret = found ? found.valueUrl : null;
      return !ret; // Continue traverse if url is not found.
    });
    if(!ret) {
      const ext = this.formLevelExtensionService.getFirstExtensionByUrl(PREFERRED_TERMINOLOGY_SERVER_URI)
      ret = ext ? ext.valueUrl : null;
    }
    return ret;
  }


  /**
   * Get a node by linkId from a given set of tree nodes.
   * @param targetNodes - Array of tree nodes
   * @param linkId - linkId associated with item of the node.
   */
  findNodeByLinkId(targetNodes: TreeNode [], linkId: string): TreeNode {
    let ret: TreeNode;
    if (!targetNodes || targetNodes.length === 0) {
      return null;
    }
    for (const node of targetNodes) {
        if (node.data.linkId === linkId) {
          ret = node;
        } else if (node.hasChildren) {
          ret = this.findNodeByLinkId(node.children, linkId);
        }
        if (ret) {
          break;
        }
    }
    return ret;
  }


  /**
   * General purpose information dialog
   *
   * @param title - Title of dialog
   * @param message - Message to display
   * @param type - INFO | WARNING | DANGER
   * @param options - Optional button and message settings.
   * @returns The modal reference for callers that own the message lifetime.
   */
  showMessage(title: string, message: string, type: MessageType = MessageType.INFO, options?: MessageDlgOptions): NgbModalRef {
    options = options || {};
    options.title = title || options.title;
    options.message = message || options.message;
    options.type = type || options.type;
    const modalRef = this.modalService.open(MessageDlgComponent, {scrollable: true});
    modalRef.componentInstance.options = options;
    return modalRef;
  }


  /**
   * Parse input string to questionnaire.
   * @param text - Text content of input form, either FHIR questionnaire or LForms format.
   */
  parseQuestionnaire(text: string): fhir.Questionnaire {
    const invalidError = new Error('Not a valid JSON');
    if(!text) {
      throw invalidError;
    }

    let jsonObj = null;
    try {
      jsonObj = JSON.parse(text);
    }
    catch(e) {
      throw invalidError;
    }

    if(jsonObj.resourceType !== 'Questionnaire') {
      if (!!jsonObj.name) {
        jsonObj = LForms.Util.getFormFHIRData('Questionnaire', 'R5', jsonObj);
      }
      else {
        throw new Error('Not a valid questionnaire');
      }
    }

    return this.convertToR5(jsonObj);
  }


  /**
   * Convert a given questionnaire to R5 version. R5 is also internal format.
   * Other formats are converted to internal format using LForms library when loading an external form.
   * Removes null item entries and null item properties from a copy before conversion and import processing.
   *
   * Contained resources are not converted, so each one that is not yet annotated is
   * annotated with its FHIR version, using the version of the input Questionnaire as the
   * fallback. The version must be detected before conversion, because the converted
   * Questionnaire carries an R5 profile. The exception is Binary, whose STU3 content field
   * is moved to Binary.data; see ContainedResourceService.convertContainedBinaries().
   *
   * @param fhirQ - A given questionnaire. Could be STU3, R4, R5 etc.
   * @returns An R5 questionnaire copy with annotated contained resources, ready for import processing.
   */
  convertToR5(fhirQ: fhir.Questionnaire): fhir.Questionnaire {
    let ret = copy(fhirQ);
    // Import consumers and version converters expect item arrays and objects. Remove null properties and entries
    // before visiting items, without applying export cleanup to other imported values.
    const removeNullItems = (parent: fhir.Questionnaire | fhir.QuestionnaireItem): void => {
      if(parent.item === null) {
        delete parent.item;
        return;
      }
      if(Array.isArray(parent.item)) {
        parent.item = parent.item.filter(item => item != null);
        parent.item.forEach(removeNullItems);
      }
    };
    removeNullItems(ret);
    const fhirVersion = Util.detectFHIRVersion(ret);
    if(fhirVersion !== 'R5') {
      ret = Util.convertQuestionnaire(ret, 'R5');
    }
    ret = AttachmentUtil.normalizeQuestionnaireAttachments(ret, 'R5');
    ret = this.containedResourceService.convertContainedBinaries(ret, 'R5');
    this.containedResourceService.annotateContainedResources(ret, fhirVersion);
    return ret;
  }

  /**
   * Convert from R5, which is default internal format, to other formats such as STU3.
   * Contained Binary resources use Binary.content in STU3.
   *
   * @param fhirQ - Given questionnaire.
   * @param version -  desired format, such as STU3
   * @returns The converted questionnaire. The given questionnaire is not changed.
   */
  convertFromR5(fhirQ: fhir.Questionnaire, version: string): fhir.Questionnaire {
    let ret = fhirQ;
    if (version === 'LHC-Forms') {
      ret = LForms.Util.convertFHIRQuestionnaireToLForms(fhirQ);
    } else if (version !== 'R5') {
      const compatibilityError = this.getQuantityComparatorCompatibilityError(fhirQ, version);
      if(compatibilityError) {
        throw new Error(compatibilityError);
      }
      ret = Util.convertQuestionnaire(fhirQ, version);
      ret = this.containedResourceService.convertContainedBinaries(ret, version);
      AttachmentUtil.normalizeQuestionnaireAttachments(ret, version);
      if(version === 'R4' || version === 'STU3') {
        ret = Util.removeInvalidChoiceLayoutExtensions(ret, version);
      }
      // Apply FHIR canonical field ordering after version conversion
      ret = Util.orderQuestionnaireFields(ret);
    }
    return ret;
  }

  /**
   * Check whether a target FHIR version can represent the Questionnaire's or
   * its contained resources' UsageContext Quantity comparators without
   * changing their meaning.
   *
   * @param fhirQ - Questionnaire in the internal R5 representation.
   * @param version - Requested output version.
   * @returns An explanatory error for an incompatible conversion, otherwise an empty string.
   */
  getQuantityComparatorCompatibilityError(fhirQ: fhir.Questionnaire, version: string): string {
    if(version !== 'R4' && version !== 'STU3') {
      return '';
    }
    const resources = [fhirQ, ...(fhirQ?.contained || [])];
    const hasR5Comparator = resources.some(
      (resource) => (resource as fhir.Questionnaire)?.useContext?.some(
        (usageContext) => (usageContext.valueQuantity?.comparator as string | undefined) === 'ad'
      )
    );
    return hasR5Comparator ? FormService.R5_QUANTITY_COMPARATOR_ERROR : '';
  }

  /**
   * Possible adjustments to questionnaire.
   *
   * @param questionnaire - Input questionnaire
   */
  updateFhirQuestionnaire(questionnaire: fhir.Questionnaire): fhir.Questionnaire {
    return this.importService.updateRawQuestionnaire(questionnaire, this);
  }


  /**
   * Save Questionnaire editor state with inactive restrictions and numeric input origin,
   * storing contained-resource version records separately from the Questionnaire JSON,
   * together in one transaction. Send the external representation, with inactive
   * restrictions omitted, to the window opener.
   * @param fhirQ - Questionnaire, possibly including internal fields.
   * @param hostQuestionnaire - External output with inactive restrictions omitted.
   */
  autoSaveForm(fhirQ: fhir.Questionnaire, hostQuestionnaire = Util.convertToQuestionnaireJSON(fhirQ)) {
    this.autoSaveItems({
      fhirQuestionnaire: Util.convertToQuestionnaireJSON(fhirQ, true),
      containedResourceVersions: this.containedResourceService.getVersionRecords(fhirQ)
    });
    this.notifyWindowOpener({type: 'updateQuestionnaire', questionnaire: hostQuestionnaire});
  }


  /**
   * Send data to parent window (window that opened this page, or the page embedding it in an iframe). The data
   * is only delivered if the parent window has the origin of the referrer (windowOpenerOrigin).
   *
   * If the questionnaire cannot be converted to the requested FHIR version, nothing is sent and an error
   * dialog is shown. The dialog is not repeated for the same error, unless alwaysReportError is true.
   * Nothing is sent after the session ended (see endWindowOpenerSession()).
   *
   * @param data - Data to post.
   * @param alwaysReportError - Show the error dialog even if the same error was already reported. Use it when
   *   the user explicitly requested the notification, e.g. with "Save & Close".
   * @returns True if the data was posted, false otherwise.
   */
  notifyWindowOpener(data: any, alwaysReportError = false): boolean {
    if(this.windowOpenerSessionEnded) {
      return false;
    }
    const hostWindow = this.getHostWindow();
    if(this._windowOpenerOrigin && hostWindow) {
      // Return the data in the requested format
      if(data.questionnaire) {
        try {
          if(this._windowOpenerFhirVersion === 'STU3') {
            const warning = this.containedResourceService.getMissingStu3BinaryContentWarning(data.questionnaire.contained);
            if(warning) {
              throw new Error(warning);
            }
          }
          data.questionnaire = this.convertFromR5(
            data.questionnaire,
            this._windowOpenerFhirVersion
          );
        }
        catch(error) {
          console.error('Unable to send the questionnaire to the parent window.', error);
          const errorMessage = error instanceof Error ? error.message : String(error);
          if(alwaysReportError || this.windowOpenerNotificationError !== errorMessage) {
            this.windowOpenerNotificationError = errorMessage;
            this.showMessage(
              'Questionnaire update not sent',
              `${errorMessage} The parent application has not received the latest Questionnaire.`,
              MessageType.DANGER
            );
          }
          return false;
        }
        this.windowOpenerNotificationError = '';
      }
      hostWindow.postMessage(data, this._windowOpenerOrigin);
      return true;
    }
    return false;
  }


  /**
   * Retrieve questionnaire from the storage and reapply the saved version records to
   * its contained resources. Resources without a matching record, e.g. in forms autosaved
   * before records were stored, are annotated from their own evidence only. The autosaved
   * Questionnaire is always R5, so its version says nothing about the resources' source.
   * The content of a contained STU3 Binary, autosaved before Binary content was converted,
   * is moved to Binary.data.
   * @returns The stored questionnaire, or null if none is stored.
   */
  autoLoadForm(): fhir.Questionnaire {
    const questionnaire = this.containedResourceService.convertContainedBinaries(
      this.autoLoad('fhirQuestionnaire') as fhir.Questionnaire, 'R5'
    );
    const records = this.autoLoad('containedResourceVersions') as ContainedResourceVersionRecord[];
    this.containedResourceService.applyVersionRecords(questionnaire, records);
    this.containedResourceService.annotateContainedResources(questionnaire);
    return questionnaire;
  }


  /**
   * Store an item of the autosaved form (see AutosaveStorageService).
   * @param key - Key of the item.
   * @param value - Object or string to store. A falsy value removes the item.
   */
  autoSave(key: string, value: any) {
    this.autoSaveItems({[key]: value});
  }


  /**
   * Store items of the autosaved form together, in one transaction. They are written in the
   * background; until then, autoLoad() returns the new values.
   * If a write fails, the last committed draft remains available for recovery.
   * The user is warned once until a later save of the questionnaire succeeds.
   * If no browser storage is accessible, nothing is stored, and the user is warned once
   * (see reportStorageUnavailable()).
   * @param items - Objects or strings to store, by key. A falsy value removes the item.
   */
  autoSaveItems(items: {[key: string]: any}) {
    if(this.autosaveStorage.backend === 'none') {
      this.reportStorageUnavailable();
      return;
    }
    const changes: {[key: string]: any} = {};
    Object.entries(items).forEach(([key, value]) => changes[key] = value || null);
    this.autosaveStorage.setItems(changes).then(() => {
      if('fhirQuestionnaire' in changes) {
        this.autoSaveErrorReported = false;
      }
    }, (error) => this.reportAutoSaveError(Object.keys(changes), error));
  }


  /**
   * Warn the user that the form could not be autosaved, once until a later autosave of the
   * questionnaire succeeds.
   * @param keys - Keys of the items that could not be stored.
   * @param error - Error reported by the storage.
   */
  private reportAutoSaveError(keys: string[], error: unknown): void {
    console.error(`Unable to autosave ${keys.map((key) => `"${key}"`).join(', ')} in browser storage.`, error);
    if(this.autoSaveErrorReported) {
      return;
    }
    this.autoSaveErrorReported = true;
    const quotaExceeded = error instanceof DOMException &&
      (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        error.code === 22 || error.code === 1014);
    const reason = quotaExceeded
      ? 'The form is too large for the browser\'s storage, for example because of large contained binary files.'
      : `The browser's storage reported an error: ${
        this.containedResourceService.escapeHtml(error instanceof Error ? error.message : String(error))}`;
    this.showMessage(
      'Form not saved automatically',
      `<p>${reason}</p><p>The last successfully autosaved draft, if present, can still be restored. ` +
      'Export the current form to save your latest changes.</p>',
      MessageType.WARNING
    );
  }


  /**
   * Warn the user, once, that the form cannot be autosaved because no browser storage is
   * accessible, e.g. when the browser blocks storage for the page. No warning is shown while
   * a window-open host page receives the changes of the form.
   */
  private reportStorageUnavailable(): void {
    if(this.storageUnavailableReported || this.hasWindowOpenerHost()) {
      return;
    }
    this.storageUnavailableReported = true;
    this.showMessage(
      'Form not saved automatically',
      '<p>The browser\'s storage is not accessible, for example because the browser blocks storage ' +
      'for this page, so the form is not saved automatically and cannot be restored later.</p>' +
      '<p>Export the current form to save your changes.</p>',
      MessageType.WARNING
    );
  }


  /**
   * Retrieve an item of the autosaved form.
   * @param key - Key of the item to retrieve.
   * @returns A copy of the item, or null if it is not stored.
   */
  autoLoad(key: string): any {
    return this.autosaveStorage.get(key);
  }


  /**
   * Check if a questionnaire is autosaved.
   *
   * @returns True if a questionnaire is saved, false otherwise, including when browser storage is not accessible.
   */
  isAutoSaved(): boolean {
    return !!this.autosaveStorage.get('fhirQuestionnaire');
  }


  /**
   * Get a number that changes whenever the autosaved items change, so that values derived
   * from them, e.g. isAutoSaved(), can be cached.
   *
   * @returns Revision of the autosaved items.
   */
  get autoSaveRevision(): number {
    return this.autosaveStorage.revision;
  }


  /**
   * Reload the autosaved items, after the pending autosaves, e.g. to restore a form autosaved
   * by another tab of the app.
   *
   * @returns Promise resolved when the items are reloaded.
   */
  reloadAutoSaved(): Promise<void> {
    return this.autosaveStorage.reload();
  }

  /**
   * Get an item from the browser storage. Accessing the storage throws a SecurityError, for example, in an iframe
   * of another site if the browser blocks third-party storage.
   *
   * @param type - localStorage | sessionStorage
   * @param key - Key of the item.
   * @returns The item, or null if it does not exist or the storage is not accessible.
   */
  getStorageItem(type: 'localStorage' | 'sessionStorage', key: string): string | null {
    try {
      return window[type].getItem(key);
    } catch (e) {
      console.error(`Unable to read "${key}" from ${type}.`, e);
      return null;
    }
  }

  /**
   * Store an item in the browser storage. Nothing is stored if the storage is not accessible (see
   * getStorageItem()).
   *
   * @param type - localStorage | sessionStorage
   * @param key - Key of the item.
   * @param value - Value of the item.
   */
  setStorageItem(type: 'localStorage' | 'sessionStorage', key: string, value: string) {
    try {
      window[type].setItem(key, value);
    } catch (e) {
      console.error(`Unable to store "${key}" in ${type}.`, e);
    }
  }

  /**
   * Remove an item from the browser storage. Nothing is removed if the storage is not accessible (see
   * getStorageItem()).
   *
   * @param type - localStorage | sessionStorage
   * @param key - Key of the item.
   */
  removeStorageItem(type: 'localStorage' | 'sessionStorage', key: string) {
    try {
      window[type].removeItem(key);
    } catch (e) {
      console.error(`Unable to remove "${key}" from ${type}.`, e);
    }
  }

  /**
   * Get snomed user flag.
   */
  isSnomedUser(): boolean {
    return this.snomedUser;
  }

  /**
   * Set snomed user flag.
   * @param accepted -boolean
   */
  setSnomedUser(accepted: boolean) {
    this.snomedUser = accepted;
    if(this.snomedUser) {
      this.fetchService.fetchSnomedEditions();
    }
  }

  /**
   * Load LForms library at run time, as configured in LFORMS_CONFIG_URL: from the configured source, or
   * the configured version from the NLM server. Without a configuration, the latest version is loaded
   * from the NLM server. A warning is logged if the loaded version differs from the configured one.
   * @return - A promise which resolves to version number loaded. It rejects if the configuration
   *   file is invalid or the library fails to load.
   */
  async loadLFormsLib(): Promise<string> {
    const configured = FormService.parseLFormsConfig(await this.fetchLFormsConfig());
    if (configured) {
      const {source, version} = configured;
      // lforms-loader appends "/webcomponent/..." to the source, so the root "/" would become the
      // protocol-relative "//webcomponent/..."; use the page origin instead.
      const loaderSource = source === '/' ? this._document.location.origin : source;
      const loading = source ?
        FormService.lformsLoader.loadLForms(version, undefined, loaderSource) :
        FormService.lformsLoader.loadLForms(version);
      const description = source ? `from ${source}` : `version ${version}`;
      return loading.catch((error: any) => {
        console.error(`lforms-loader.loadLForms() failed to load LHC-Forms ${description}`);
        // initialize() prefixes "Failed to load LHC-Forms: ", so only describe the cause.
        throw new Error(error?.message || (source ? `Unable to retrieve the files from ${source}` :
          `Unable to retrieve version ${version} from the NLM server`));
      }).then((loadedVersion: string) => {
        if (loadedVersion !== version) {
          console.warn(`Loaded LHC-Forms version ${loadedVersion} ${description}, but ` +
            `${FormService.LFORMS_CONFIG_URL} sets version ${version}.`);
        }
        return loadedVersion ?? version;
      });
    }
    return FormService.lformsLoader.getSupportedLFormsVersions().then((versions: string []) => {
      const latestVersion = versions[0] || '34.3.0';
      return FormService.lformsLoader.loadLForms(latestVersion).then(() => latestVersion).catch((error: any) => {
        console.error(`lforms-loader.loadLForms() failed: ${error.message}`);
        throw new Error(error);
      });
    }).catch((error) => {
      console.error(`lforms-loader.getSupportedLFormsVersions() failed: ${error.message}`);
      throw new Error(error);
    });
  }

  /**
   * Fetch the optional LHC-Forms configuration file, LFORMS_CONFIG_URL.
   * @return - A promise which resolves to the file content, or null if the file is not available, i.e.
   *   the request failed or the server returned its HTML fallback page (as single-page application
   *   servers do for missing files). It does not reject.
   */
  async fetchLFormsConfig(): Promise<string | null> {
    try {
      const response = await firstValueFrom(
        this.http.get(FormService.LFORMS_CONFIG_URL, {observe: 'response', responseType: 'text'}));
      return response.headers.get('Content-Type')?.includes('text/html') ? null : response.body;
    }
    catch (error) {
      // A missing file is the default configuration; report other failures, which may hide a configuration.
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        console.warn(`Unable to read ${FormService.LFORMS_CONFIG_URL}; loading the default LHC-Forms.`, error);
      }
      return null;
    }
  }

  /**
   * Parse the JSON5 content of the LHC-Forms configuration file, LFORMS_CONFIG_URL. A deployment can
   * serve its own copy of LHC-Forms instead of loading the latest version from the NLM server, by setting:
   *   {
   *     source: "(base URL of the LHC-Forms files, e.g. /lforms/44.1.0)",
   *     version: "(its version, e.g. 44.1.0)"
   *   }
   * or load a specific version from the NLM server by setting only the version.
   * @param content - The file content, or null if the file is not available.
   * @return - The base URL, without trailing slashes except for the root "/" (null if only the version
   *   is set), and the version;
   *   or null if the file is not available, is blank, or has neither value (empty, null, or omitted).
   * @throws Error - If the content is not a JSON5 object, a value is not a string, the source is set
   *   without the version, or the version is not an X.Y.Z version of at least
   *   MIN_CONFIGURED_LFORMS_MAJOR_VERSION. Older versions lack features the builder requires, such as
   *   FHIR R5 support, and lforms-loader picks the file layout from the major version, so an invalid
   *   version would otherwise request files that do not exist.
   */
  static parseLFormsConfig(content: string | null): {source: string | null, version: string} | null {
    if (!content?.trim()) {
      return null;
    }

    const invalid = (reason: string) => new Error(`Invalid ${FormService.LFORMS_CONFIG_URL}: ${reason}`);
    let config: any;
    try {
      config = JSON5.parse(content);
    }
    catch (error) {
      throw invalid(`${error.message}.`);
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw invalid('expected a JSON5 object with "source" and "version".');
    }
    for (const key of ['source', 'version']) {
      if (config[key] != null && typeof config[key] !== 'string') {
        throw invalid(`"${key}" must be a string.`);
      }
    }

    const trimmedSource = (config.source ?? '').trim();
    // Keep the root "/" when removing trailing slashes.
    const source = trimmedSource.replace(/\/+$/, '') || (trimmedSource ? '/' : '');
    const version = (config.version ?? '').trim();
    if (!source && !version) {
      return null;
    }
    if (!version) {
      throw invalid('"version" must be set when "source" is set.');
    }

    const majorVersion = /^(\d+)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.exec(version)?.[1];
    if (!majorVersion || Number(majorVersion) < FormService.MIN_CONFIGURED_LFORMS_MAJOR_VERSION) {
      throw invalid(`"version" "${version}" must be the X.Y.Z version ` +
        `(${FormService.MIN_CONFIGURED_LFORMS_MAJOR_VERSION}.0.0 or later) of the ` +
        (source ? `LHC-Forms copy at ${source}.` : 'LHC-Forms release on the NLM server.'));
    }
    return {source: source || null, version};
  }

  /**
   * Given a node, traverse up its parent chain and return the topmost root node (where parent == null).
   * @param node - The starting TreeNode.
   * @returns The root TreeNode.
   */
  getRootNodeFromNode(node:TreeNode): TreeNode {
    let current = node;
    while (current && current.parent && 'linkId' in current.parent.data) {
      current = current.parent;
    }
    return current;
  }

  /**
   * Checks if there is a focused node in the tree model.
   * @returns True if a focused node exists, otherwise false.
   */
  hasFocusedNode(): boolean {
    return !!(this.treeModel && this.treeModel.getFocusedNode());
  }
}
