/**
 * A utility class
 */
import traverse from 'traverse';
import fhir from 'fhir/r4';
import {isEqual} from 'lodash-es';
import {TreeNode} from '@bugsplat/angular-tree-component';
import copy from 'fast-copy';
import {ArrayProperty, FormProperty, ISchema} from '@lhncbc/ngx-schema-form';
import {DateUtil} from './date-util';
import {v4 as uuidv4} from 'uuid';
import {fhirPrimitives} from "../fhir";
import {PropertyGroup} from "@lhncbc/ngx-schema-form";
import { convert } from 'questionnaire-version-converter';
import {
  EXTENSION_URL_ITEM_CONTROL, EXTENSION_URL_RENDERING_XHTML,
  TYPE_DECIMAL, TYPE_INTEGER, TYPE_STRING, TYPE_TEXT, TYPE_QUANTITY, TYPE_CODING, TYPE_GROUP, TYPE_URL, TYPE_DISPLAY,
  TYPE_DATE, TYPE_DATETIME, TYPE_TIME,
  EXTENSION_URL_UCUM_SYSTEM, EXTENSION_URL_QUESTIONNAIRE_UNIT, EXTENSION_URL_QUESTIONNAIRE_UNIT_OPTION,
  EXTENSION_URL_CHOICE_ORIENTATION, EXTENSION_URL_COLUMN_COUNT, EXTENSION_URL_COLUMN_COUNT_LEGACY,
  EXTENSION_URL_ENABLEWHEN_EXPRESSION, PREFERRED_TERMINOLOGY_SERVER_URI
} from './constants/constants';
import { HttpClient } from '@angular/common/http';
import JSON5 from 'json5';
import { firstValueFrom } from 'rxjs';
import {RestrictionNumericUtil} from './restriction-numeric-util';
import {RestrictionApplicability} from './restriction-applicability';


declare var LForms: any;

export type GuidingStep = 'home' | 'fl-editor' | 'item-editor';
export enum FHIR_VERSIONS {
  R5,
  R4,
  STU3
}
export type FHIR_VERSION_TYPE = keyof typeof FHIR_VERSIONS;

type ComparableCoding = fhir.Coding & { text?: string };

export class Util {
  static HELP_BUTTON_EXTENSION = {
      url: EXTENSION_URL_ITEM_CONTROL,
      valueCodeableConcept: {
        text: 'Help-Button',
        coding: [
          {
            code: 'help',
            display: 'Help-Button',
            system: 'http://hl7.org/fhir/questionnaire-item-control'
          }
        ]
      }
  };

  static helpItemTemplate = {
    // text: '',  Update with value from input box.
    type: TYPE_DISPLAY,
    linkId: '', // Update at run time.
    extension: [Util.HELP_BUTTON_EXTENSION]
  };

  static R5_PROFILE_URL = 'http://hl7.org/fhir/5.0/StructureDefinition/Questionnaire';
  private static _defaultForm = {
    resourceType: 'Questionnaire',
    title: 'New Form',
    status: 'draft',
    meta: {
      profile: [Util.R5_PROFILE_URL]
    },
    item: []
  };

  private static _answerTypeMap = {
    boolean: 'answerBoolean',
    integer: 'answerInteger',
    decimal: 'answerDecimal',
    date: 'answerDate',
    dateTime: 'answerDateTime',
    time: 'answerTime',
    string: 'answerString',
    text: 'answerString',
    coding: 'answerCoding',
    attachment: 'answerBoolean',
    quantity: 'answerQuantity',
    reference: 'answerReference'
  };

  private static _valueTypeMap = {
    boolean: 'valueBoolean',
    integer: 'valueInteger',
    decimal: 'valueDecimal',
    date: 'valueDate',
    dateTime: 'valueDateTime',
    time: 'valueTime',
    string: 'valueString',
    text: 'valueString',
    coding: 'valueCoding',
    attachment: 'valueAttachment',
    quantity: 'valueQuantity',
    reference: 'valueReference',
    url: 'valueUri'
  };

  /**
   * Canonical FHIR Questionnaire field order.
   * Derived from src/assets/fhir.schema.json #/definitions/Questionnaire.
   * Field inclusion/exclusion is handled by questionnaire-version-converter;
   * this map ensures consistent key order across all versions.
   */
  private static readonly QUESTIONNAIRE_FIELD_ORDER: readonly string[] = [
    'resourceType',
    'id',
    'meta',
    'implicitRules',
    '_implicitRules',
    'language',
    '_language',
    'text',
    'contained',
    'extension',
    'modifierExtension',
    'url',
    '_url',
    'identifier',
    'version',
    '_version',
    'name',
    '_name',
    'title',
    '_title',
    'derivedFrom',
    'status',
    '_status',
    'experimental',
    '_experimental',
    'subjectType',
    '_subjectType',
    'date',
    '_date',
    'publisher',
    '_publisher',
    'contact',
    'description',
    '_description',
    'useContext',
    'jurisdiction',
    'purpose',
    '_purpose',
    'copyright',
    '_copyright',
    'approvalDate',
    '_approvalDate',
    'lastReviewDate',
    '_lastReviewDate',
    'effectivePeriod',
    'code',
    'item'
  ];

  /**
   * Canonical field order for Questionnaire_Item.
   * Derived from src/assets/fhir.schema.json #/definitions/Questionnaire_Item.
   */
  private static readonly QUESTIONNAIRE_ITEM_FIELD_ORDER: readonly string[] = [
    'id',
    'extension',
    'modifierExtension',
    'linkId',
    '_linkId',
    'definition',
    '_definition',
    'code',
    'prefix',
    '_prefix',
    'text',
    '_text',
    'type',
    '_type',
    'enableWhen',
    'enableBehavior',
    '_enableBehavior',
    'disabledDisplay',
    'required',
    '_required',
    'repeats',
    '_repeats',
    'readOnly',
    '_readOnly',
    'maxLength',
    '_maxLength',
    'answerConstraint',
    'answerValueSet',
    'answerOption',
    'initial',
    'item'
  ];

  /**
   * Canonical field order for Questionnaire_EnableWhen.
   * Derived from src/assets/fhir.schema.json #/definitions/Questionnaire_EnableWhen.
   */
  private static readonly ENABLE_WHEN_FIELD_ORDER: readonly string[] = [
    'id',
    'extension',
    'modifierExtension',
    'question',
    '_question',
    'operator',
    '_operator',
    'answerBoolean',
    '_answerBoolean',
    'answerDecimal',
    '_answerDecimal',
    'answerInteger',
    '_answerInteger',
    'answerDate',
    '_answerDate',
    'answerDateTime',
    '_answerDateTime',
    'answerTime',
    '_answerTime',
    'answerString',
    '_answerString',
    'answerCoding',
    'answerQuantity',
    'answerReference',
    'answerUri'
  ];

  /**
   * Canonical field order for Questionnaire_AnswerOption.
   * Derived from src/assets/fhir.schema.json #/definitions/Questionnaire_AnswerOption.
   */
  private static readonly ANSWER_OPTION_FIELD_ORDER: readonly string[] = [
    'id',
    'extension',
    'modifierExtension',
    'valueDecimal',
    'valueInteger',
    '_valueInteger',
    'valueDate',
    'valueDateTime',
    'valueTime',
    '_valueTime',
    'valueString',
    'valueUri',
    'valueCoding',
    'valueReference',
    'initialSelected',
    '_initialSelected'
  ];

  /**
   * Canonical field order for Questionnaire_Initial.
   * Derived from src/assets/fhir.schema.json #/definitions/Questionnaire_Initial.
   */
  private static readonly INITIAL_FIELD_ORDER: readonly string[] = [
    'id',
    'extension',
    'modifierExtension',
    'valueBoolean',
    '_valueBoolean',
    'valueDecimal',
    '_valueDecimal',
    'valueInteger',
    '_valueInteger',
    'valueDate',
    '_valueDate',
    'valueDateTime',
    '_valueDateTime',
    'valueTime',
    '_valueTime',
    'valueString',
    '_valueString',
    'valueUri',
    '_valueUri',
    'valueAttachment',
    'valueCoding',
    'valueQuantity',
    'valueReference'
  ];

  /**
   * Map of an element type to its canonical field order.
   * Used to determine which order map applies to a given object.
   */
  private static readonly FIELD_ORDER_MAP = new Map<string, readonly string[]>([
    ['Questionnaire', Util.QUESTIONNAIRE_FIELD_ORDER],
    ['QuestionnaireItem', Util.QUESTIONNAIRE_ITEM_FIELD_ORDER],
    ['EnableWhen', Util.ENABLE_WHEN_FIELD_ORDER],
    ['AnswerOption', Util.ANSWER_OPTION_FIELD_ORDER],
    ['Initial', Util.INITIAL_FIELD_ORDER]
  ]);

  /**
   * A mapping of field names to their nested relationships.
   * This map defines the structure for nested fields within a specified entity.
   * Each key is the name of an entity, and the associated value is an array
   * of tuples that describe the nested fields for that entity.
   *
   * Each tuple contains:
   * - The name of a field within the entity.
   * - The type of the related nested entity.
   *
   * Example mapping relationships:
   * - `Questionnaire` includes a nested field `item` of the type `QuestionnaireItem`.
   * - `QuestionnaireItem` includes nested fields such as `item`, `enableWhen`,
   *   `answerOption`, and `initial` with their respective types.
   */
  private static readonly NESTED_FIELD_MAP: Record<string, Array<[string, string]>> = {
    Questionnaire: [
      ['item', 'QuestionnaireItem']
    ],
    QuestionnaireItem: [
      ['item', 'QuestionnaireItem'],
      ['enableWhen', 'EnableWhen'],
      ['answerOption', 'AnswerOption'],
      ['initial', 'Initial']
    ]
  };

  /**
   * Recursively order fields in a Questionnaire object and nested elements
   * according to FHIR canonical field order.
   *
   * Unknown keys are appended at the end (after known keys) for forward compatibility.
   *
   * @param obj - Object to order (typically a Questionnaire or backbone element)
   * @param elementType - Type of element (determines which order map to use)
   * @returns - Ordered copy of the input object
   */
  static orderQuestionnaireFields(obj: any, elementType: string = 'Questionnaire'): any {
    if (!obj || typeof obj !== 'object') {
      return obj;
    }

    const orderMap = this.FIELD_ORDER_MAP.get(elementType);
    if (!orderMap) {
      // Unknown element type, return as-is
      return obj;
    }

    const ordered: any = {};
    const processed = new Set<string>();

    // 1. Add known keys in canonical order
    for (const key of orderMap) {
      if (key in obj) {
        ordered[key] = obj[key];
        processed.add(key);
      }
    }

    // 2. Add remaining unknown keys at the end (alphabetically sorted)
    const unknownKeys = Object.keys(obj).filter(key => !processed.has(key)).sort();
    for (const key of unknownKeys) {
      ordered[key] = obj[key];
    }

    // 3. Recursively order nested elements
    const nestedFields = this.NESTED_FIELD_MAP[elementType] || [];
    for (const [fieldName, fieldType] of nestedFields) {
      if (Array.isArray(ordered[fieldName])) {
        ordered[fieldName] = ordered[fieldName].map((entry: any) =>
          Util.orderQuestionnaireFields(entry, fieldType)
        );
      }
    }

    return ordered;
  }

  /**
   * A helper to fetch a `.json5` from a list of urls, intended to fetch json5
   * files from `src/assets` and parse it. This replaces custom webpack loader
   * previously used.
   *
   * @param http - HttpClient to use for fetching.
   * @param assetUrls - Array of urls to fetch.
   * @return - A promise resolving to an object with url as key and parsed
   * content as value.
   */
  static async loadJson5Assets(http: HttpClient, assetUrls: string[]): Promise<any> {
    const accumulator: {[key: string]: any} = {};
    const promises: Promise<any>[] = [];
    assetUrls.reduce((acc, url) => {
      acc[url] = {};
      const promise = firstValueFrom(http.get(url, {responseType: 'text'})).then((content: string) => {
        acc[url] = JSON5.parse(content);
        return acc[url];
      });
      promises.push(promise);
      return acc;
    }, accumulator);

    return await Promise.all(promises).then(() => accumulator);
  }

  /**
   * See if the guiding step is one of the defined type. The step is autosaved with the form, in IndexedDB or,
   * when it is not available, in localStorage.
   * This function is to help sanitize the stored values.
   * @param step - Potentially a defined guiding step.
   */
  static isGuidingStep(step: GuidingStep): step is GuidingStep {
    return (step === 'home' || step === 'fl-editor' || step === 'item-editor');
  }

  /**
   * Helps to sanitize the file name read from DOM input element.
   * @param file - File object to validate.
   */
  static validateFile(file: File): File {
    return (typeof file?.name === 'string'  && !/^[.~]|[\/\\]/.test(file.name)) ? file : null;
  }

  // Capitalize the camel case strings.
  static capitalize(str): string {
    let ret = '';
    if (str && str.length > 0) {
      ret = str.split(/(?=[A-Z])/).join(' ');
      ret = ret.charAt(0).toUpperCase() + ret.substring(1);
    }
    return ret;
  }


  /**
   * Identify if a particular widget under the group is visible.
   *
   * @param formProperty - FormProperty of the widget. If it is not of PropertyGroup type,
   * or no property id is specified, its own visibility is returned.
   *
   * @param propertyId - (Optional) It is '.' delimited property name of its descendant.
   *
   * @return boolean - Visibility of the desired widget.
   */
  static isVisible(formProperty: PropertyGroup, propertyId?: string): boolean {
    let visible = formProperty.visible;
    // formProperty.getProperty => formProperty is PropertyGroup
    if(formProperty.getProperty && propertyId) {
      const path = propertyId.split('.');
      for (let i = 0; i < path.length && visible; i++) {
        formProperty = formProperty.getProperty(path[i]);
        visible = !!formProperty?.visible;
      }
    }
    return visible;

  }


  /**
   * Identify if an input is empty, typically intended to detect user input.
   * The definition of empty:
   * Anything null, undefined or empty string is empty.
   * Any object or an array containing all empty elements is empty.
   *
   * @param json - Input to test the emptiness.
   * @return boolean - True if empty.
   */
  static isEmpty(json: unknown): boolean {
    let ret = true;
    if (typeof json === 'number') {
      ret = false; // Any number is non-empty
    }
    else if(typeof json === 'boolean') {
      ret = false; // Any boolean is non-empty
    }
    else if(typeof json === 'string' && json.trim().length === 0) {
      ret = true; // empty string or only whitespace is empty
    }
    else if(!json) {
      ret = true; // empty string, null and undefined are empty
    }
    else if (json instanceof Date) {
      ret = false; // Date is non-empty
    }
    else if(Array.isArray(json)) { // Iterate through array
      for(let i = 0; ret && i < json.length; i++) {
        ret = Util.isEmpty(json[i]);
      }
    }
    else if (typeof json === 'object') { // Iterate through object properties
      if(Object.keys(json).length === 0) {
        ret = true;
      }
      else {
        for(let i = 0, keys = Object.keys(json); ret && i < keys.length; i++) {
          if(json.hasOwnProperty(keys[i])) {
            ret = Util.isEmpty(json[keys[i]]);
          }
        }
      }
    }
    else {
      ret = false;
    }
    return ret;
  }


  /**
   * Convert lforms answers to FHIR equivalent.
   * @param lformsAnswers - Lforms answers.
   */
  static getFhirAnswerOption(lformsAnswers: any []) {
    if(!lformsAnswers) {
      return null;
    }
    const answerOption: any [] = [];
    lformsAnswers.forEach((answer) => {
      answerOption.push({code: answer.AnswerStringID, system: 'http://loinc.org', display: answer.DisplayText});
    });
    return answerOption;
  }


  /**
   * Convert lforms data type to FHIR data type
   * @param lformsType - Lforms data type.
   */
  static getFhirType(lformsType: string): string {
    let ret = 'string';
    switch (lformsType) {
      case 'INT':
        ret = TYPE_INTEGER;
        break;
      case 'REAL':
        ret = TYPE_DECIMAL;
        break;
      case 'DT':
      case 'DAY':
      case 'MONTH':
      case 'YEAR':
        ret = TYPE_DATE;
        break;
      case 'DTM':
        ret = TYPE_DATETIME;
        break;
      case 'ST':
      case 'EMAIL':
      case 'PHONE':
        ret = TYPE_STRING;
        break;
      case 'TITLE':
        ret = TYPE_DISPLAY;
        break;
      case 'TM':
        ret = TYPE_TIME;
        break;
      case 'SECTION':
      case null: // Null type for panels.
        ret = TYPE_GROUP;
        break;
      case 'URL':
        ret = TYPE_URL;
        break;
      case 'QTY':
        ret = TYPE_QUANTITY;
        break;
      case 'CNE':
      case 'CWE':
        ret = TYPE_CODING;
        break;
    }
    return ret;
  }


  /**
   * Convert lforms units to equivalent FHIR extensions. For quantity type, all
   * units are converted, and for decimal or integer, only the first unit is converted.
   *
   * @param units - units in lforms format.
   * @param dataType - 'quantity' || 'decimal' || 'integer'
   */
  static convertUnitsToExtensions(units, dataType: string): any [] {
    if(!units) {
      return null;
    }
    const ret: any [] = [];
    const unitUri = dataType === 'quantity' ?
      EXTENSION_URL_QUESTIONNAIRE_UNIT_OPTION :
      EXTENSION_URL_QUESTIONNAIRE_UNIT;
    units.some((unit) => {
      const display = LForms.ucumPkg.UcumLhcUtils.getInstance().validateUnitString(unit.unit)?.unit?.name || unit.unit;
      ret.push({
        url: unitUri,
        valueCoding: {
          code: unit.unit,
          system: EXTENSION_URL_UCUM_SYSTEM,
          display: display
        }
      });
      // For quantity convert all units. For decimal or integer pick the first one.
      return (dataType !== TYPE_QUANTITY);
    });
    return ret;
  }


  /**
   * Find index of the item containing help text.
   * @param itemsArray - List of items to search for.
   */
  static findItemIndexWithHelpText(itemsArray) {
    if(!itemsArray) {
      return -1;
    }
    return itemsArray.findIndex((item) => {
      let ret = false;
      if (item.type === 'display') {
        ret = item.extension?.some((e) => {
          return e.url === EXTENSION_URL_ITEM_CONTROL &&
            e.valueCodeableConcept?.coding?.some((coding) => coding.code === 'help');
        });
      }
      return ret;
    });
  }

  /**
   * Check for existence of help text values. The values are plain text, and valueStrings from css/xhtml
   * rendering extensions
   *
   * @param node - fhir.QuestionnaireItem.
   */
  static hasHelpText(node): boolean {
    return node?.__$helpText?.text?.trim().length > 0 ||
      node?.__$helpText?._text?.extension?.some((ext: fhir.Extension) => {
        return ext.url === EXTENSION_URL_RENDERING_XHTML && ext.valueString?.trim().length > 0;
      });
  }

  /**
   * Check whether an extension holds an enableWhen expression with non-blank expression text.
   *
   * @param ext - Extension to check.
   * @returns True if the extension has the enableWhenExpression URL and a non-blank expression.
   */
  static isEnableWhenExpressionExtension(ext): boolean {
    const expression = ext?.valueExpression?.expression;
    return ext?.url === EXTENSION_URL_ENABLEWHEN_EXPRESSION &&
      typeof expression === 'string' && expression.trim().length > 0;
  }

  /**
   * Check whether an item has a condition that can disable it, i.e. at least one enableWhen
   * entry or an enableWhenExpression extension with a non-blank expression.
   *
   * @param item - Questionnaire item. Its enableWhen entries should already be filtered
   *   to valid ones.
   * @returns True if the item has an enableWhen entry or an enableWhen expression.
   */
  static hasEnableCondition(item): boolean {
    return (Array.isArray(item?.enableWhen) && item.enableWhen.length > 0) ||
      (Array.isArray(item?.extension) && item.extension.some((ext) => Util.isEnableWhenExpressionExtension(ext)));
  }

  /**
   * Prunes the questionnaire model using the following conditions:
   * . Removes 'empty' values from the object. Emptiness is defined in Util.isEmpty().
   *   The following are considered empty: undefined, null, {}, [], and  ''.
   *   Null placeholders of repeating primitive elements are kept; see Util.cleanPrimitiveArrayPairs().
   * . Removes internal __$* keys from external outputs.
   * . Removes functions.
   * . Converts __$helpText to appropriate FHIR help text item.
   * . Converts enableWhen[x].question object to linkId.
   * Contained resources other than ValueSets are opaque to the form builder, so only their
   * __$ fields are removed. See Util.convertContainedResourceToJSON().
   *
   * @param fhirQInternal - Questionnaire object used in the form builder.
   * @param includeInactiveRestrictions - Retain inactive answer-list restrictions and numeric input origin
   * for editor state and autosave. External outputs omit them by default.
   * @returns Pruned and canonically ordered copy of the questionnaire.
   */
  static convertToQuestionnaireJSON(fhirQInternal, includeInactiveRestrictions = false) {
    const source = copy(fhirQInternal); // Deep copy. Leave the internal model untouched.
    // Keep opaque contained resources outside Questionnaire restriction and model cleanup.
    const contained = Array.isArray(source?.contained) ? source.contained : null;
    if(contained) {
      delete source.contained;
    }
    if(!includeInactiveRestrictions) {
      RestrictionApplicability.omitInactive(source);
    }
    const value = RestrictionNumericUtil.preserve(source, (safe) => {
      Util.pruneInternalModel(safe);
      return safe;
    }, includeInactiveRestrictions);

    if(contained) {
      const containedJSON = contained
        .map((resource) => Util.pruneContainedResource(resource))
        .filter((resource) => !Util.isEmpty(resource));
      if(containedJSON.length) {
        value.contained = containedJSON;
      }
    }
    // Apply FHIR canonical field ordering to the final output
    return Util.orderQuestionnaireFields(value);
  }

  /**
   * Convert a contained resource from the internal model to FHIR JSON. ValueSets are edited
   * in the form builder and are pruned like the rest of the questionnaire. Other resource
   * types are opaque, so only __$ fields are removed. In particular, null entries in their
   * arrays are kept; FHIR JSON uses them to align primitive values (e.g. given) with their
   * extensions (e.g. _given).
   *
   * @param resource - Contained resource from the internal model.
   * @returns Cleaned copy of the resource.
   */
  static convertContainedResourceToJSON(resource) {
    return Util.pruneContainedResource(copy(resource));
  }

  /**
   * Clean a contained resource in place. See Util.convertContainedResourceToJSON().
   *
   * @param resource - Contained resource, already copied from the internal model.
   * @returns The cleaned resource.
   * @private
   */
  private static pruneContainedResource(resource) {
    if(Util.isOpaqueContainedResource(resource)) {
      traverse(resource).forEach(function () {
        if(this.key?.startsWith('__$')) {
          this.remove();
        }
      });
    }
    else {
      Util.pruneInternalModel(resource);
    }
    return resource;
  }

  /**
   * Check whether a contained resource is opaque, i.e. it has a resource type that the
   * form builder does not edit.
   *
   * @param resource - Contained resource.
   * @returns True for a resource with a resourceType other than ValueSet.
   */
  static isOpaqueContainedResource(resource): boolean {
    return typeof resource?.resourceType === 'string' &&
      resource.resourceType.trim().length > 0 &&
      resource.resourceType !== 'ValueSet';
  }

  /**
   * Prune an internal model object in place. See Util.convertToQuestionnaireJSON() for
   * the conditions. The root object itself is not removed, even when it is empty.
   *
   * @param value - Copy of an internal model object.
   * @private
   */
  private static pruneInternalModel(value) {
    traverse(value).forEach(function (node) {
      this.before(function () {
        // Null entries of primitive array pairs are cleaned with the parent; see removeEmptyNode().
        if(Array.isArray(node) && !Util.isPrimitiveArrayPair(this.parent?.node, this.key)) {
          // There is a bug in one of the package which caused issue if there is objects with empty fields in the array.
          // The array index is not updated properly which caused an error. This is a work-around to clean up the empty fields.
          Util.eliminateEmptyFields(node);
          this.update(node);
        }
        if (Util.hasHelpText(node)) {
          Util.eliminateEmptyFields(node.__$helpText);
          if(!node.item) {
            node.item = [];
          }
          node.item.push(node.__$helpText);
          delete node.__$helpText;
          this.update(node);
        }
        // Internally the question is target TreeNode. Change that to node's linkId.
        if (this.key === 'question' && typeof node?.data === 'object') {
          this.update(node.data.linkId);
        }

        // Keep only valid enableWhen entries that contain question, operator, and an answer[x] value.
        if (node && typeof node === 'object' && Array.isArray(node.enableWhen)) {
          node.enableWhen = node.enableWhen.filter(ew => {
            const keys = Object.keys(ew);
            return (
              keys.includes('question') &&
              keys.includes('operator') &&
              keys.some(k => k.startsWith('answer'))
            );
          });
        }

        // disabledDisplay has no effect without a condition. The editor would also drop it on re-import.
        if (node && typeof node === 'object' && 'disabledDisplay' in node && !Util.hasEnableCondition(node)) {
          delete node.disabledDisplay;
        }
      });

      this.after(function () {
        // Children are pruned by now, so the pairs can be cleaned before checking emptiness.
        Util.cleanPrimitiveArrayPairs(node);
        // Remove all custom fields starting with __$ excluding any fields defined in excludeCustomFields array and empty fields.
        if(this.key?.startsWith('__$') || typeof node === 'function' || Util.isEmpty(node)) {
          if (this.notRoot) {
            Util.removeEmptyNode(this);
          }
        }
      });
    });
  }

  /**
   * Remove empty fields from a json object. Null placeholders of repeating primitive
   * elements are kept; see Util.cleanPrimitiveArrayPairs().
   * @param json - JSON object
   */
  static eliminateEmptyFields(json) {
    traverse(json).forEach(function (node) {
      this.before(function () {
        if(Array.isArray(node) && !Util.isPrimitiveArrayPair(this.parent?.node, this.key)) {
          // Remove empty elements, nulls and undefined from the array. Note that empty elements do not trigger callbacks.
          this.update(node.filter((e)=>{return e !== null && e !== undefined && !Util.isEmpty(e);}));
        }
      });

      this.after(function () {
        Util.cleanPrimitiveArrayPairs(node);
        // Remove all empty fields.
        if(typeof node === 'function' || Util.isEmpty(node)) {
          if (this.notRoot) {
            Util.removeEmptyNode(this);
          }
        }
      });
    });
  }

  /**
   * Remove an empty node while traversing with the traverse package. A node in a primitive
   * array pair is not spliced off, so the two arrays stay aligned: an entry is replaced
   * with null, and the arrays themselves are left for Util.cleanPrimitiveArrayPairs() on
   * their parent.
   *
   * @param context - Traverse context of the node, i.e. `this` in the traverse callback.
   * @private
   */
  private static removeEmptyNode(context): void {
    if(Util.isPrimitiveArrayPair(context.parent?.node, context.key)) {
      return;
    }
    if(Util.isPrimitiveArrayPair(context.parent?.parent?.node, context.parent?.key)) {
      context.update(null);
    }
    else {
      context.remove(); // Splices off any array elements.
    }
  }

  /**
   * Check whether a property is one of a pair of FHIR JSON arrays: the values of a repeating
   * primitive element, e.g. derivedFrom, and their element properties (id and/or extension),
   * e.g. _derivedFrom.
   *
   * @param parent - Object that has the property.
   * @param key - Name of the property, with or without the leading '_'.
   * @returns True if the parent has both arrays.
   */
  static isPrimitiveArrayPair(parent: unknown, key: unknown): boolean {
    if(!parent || typeof parent !== 'object' || Array.isArray(parent) ||
      typeof key !== 'string' || key.startsWith('__$')) {
      return false;
    }
    const name = key.startsWith('_') ? key.slice(1) : key;
    return name.length > 0 && Array.isArray(parent[name]) && Array.isArray(parent['_' + name]);
  }

  /**
   * Clean the primitive array pairs of an object in place. In FHIR JSON, a null in either
   * array of a pair, e.g. derivedFrom and _derivedFrom, keeps the entries of the other
   * array at the same positions. For each pair:
   * . Empty entries are replaced with null. An entry of the element array, e.g. _derivedFrom,
   *   is not empty if it has an id and/or extensions.
   * . A position that is empty in both arrays is removed from both.
   * . The element array is removed if all its entries are null. Otherwise, both arrays are
   *   padded with null to the same length.
   * . The value array is removed if it is left without entries.
   *
   * @param node - Object to clean. Other values are ignored.
   */
  static cleanPrimitiveArrayPairs(node: unknown): void {
    if(!node || typeof node !== 'object' || Array.isArray(node)) {
      return;
    }
    Object.keys(node)
      .filter((key) => !key.startsWith('_') && Util.isPrimitiveArrayPair(node, key))
      .forEach((name) => {
        const values: unknown[] = node[name];
        const elements: unknown[] = node['_' + name];
        const keptValues = [];
        const keptElements = [];
        for(let i = 0; i < Math.max(values.length, elements.length); i++) {
          const value = Util.isEmpty(values[i]) ? null : values[i];
          const element = Util.isEmpty(elements[i]) ? null : elements[i];
          if(value !== null || element !== null) {
            keptValues.push(value);
            keptElements.push(element);
          }
        }

        if(keptElements.some((element) => element !== null)) {
          node[name] = keptValues;
          node['_' + name] = keptElements;
        }
        else {
          // No element has an id or extensions, so no value is null.
          delete node['_' + name];
          if(keptValues.length) {
            node[name] = keptValues;
          }
          else {
            delete node[name];
          }
        }
      });
  }

  /**
   * Remove the content of target and copy (shallow) source to target.
   * More like a clone of source, without changing target reference.
   * @param target - object to be mirrored
   * @param source - source to copy.
   */
  static mirrorObject(target, source): any {
    Object.keys(target).forEach((k) => {
      if(target.hasOwnProperty(k)) {
        delete target[k];
      }
    });

    return Object.assign(target, source);
  }


  /**
   * Create bare minimum form.
   */
  static createDefaultForm(): fhir.Questionnaire {
    return Util.cloneDefaultForm();
  }

  /**
   * Clone default form, mainly to create a new form.
   */
  static cloneDefaultForm(): fhir.Questionnaire {
    return JSON.parse(JSON.stringify(Util._defaultForm));
  }

  /**
   * Compare with default form with deep equal.
   * @param q - Questionnaire to compare with default.
   */
  static isDefaultForm(q: fhir.Questionnaire): boolean {
    return isEqual(Util._defaultForm, q);
  }

  /**
   * Find the extension based on a given url from an array.
   * @param extensions - Array of extensions.
   * @param url - The url of the extension to search for.
   */
  static findExtensionByUrl(extensions: fhir.Extension [], url: string) {
    const i = this.findExtensionIndexByUrl(extensions, url);
    return i >= 0 ? extensions[i] : null;
  }


  /**
   * Find the first index of the extension based on a given url.
   * @param extensions - Array of extensions.
   * @param url - The url of the extension to search for.
   */
  static findExtensionIndexByUrl(extensions: fhir.Extension [], url: string) {
    let ret = -1;
    if(extensions?.length) {
      ret = extensions.findIndex((ext) => {
        return ext.url === url;
      });
    }
    return ret;
  }


  /**
   * Utility to identify answer[x] field.
   * @param f - Field name
   */
  static isAnswerField(f): boolean {
    return f && f.startsWith('answer');
  }

  /**
   * Check whether a field is a value[x] field, e.g. valueString, or its element field,
   * e.g. _valueString.
   * @param key - Field name.
   * @returns True if the field name starts with 'value' or '_value'.
   */
  static isValueChoiceField(key: string): boolean {
    return typeof key === 'string' && /^_?value/.test(key);
  }

  /**
   * Remove the value[x] fields of an object, e.g. of an Extension, other than the one to
   * keep. Their element fields, e.g. _valueString, are removed too, so the metadata of a
   * previous value type is not left behind. The element field of the kept value[x] is kept.
   * @param obj - Object to update in place.
   * @param keepValueX - value[x] field to keep, e.g. valueInteger. If not given, all
   *   value[x] fields and their element fields are removed.
   * @returns The same object.
   */
  static removeValueChoices<T>(obj: T, keepValueX?: string): T {
    if(obj && typeof obj === 'object') {
      Object.keys(obj).forEach((key) => {
        if(Util.isValueChoiceField(key) && (!keepValueX || (key !== keepValueX && key !== '_' + keepValueX))) {
          delete obj[key];
        }
      });
    }
    return obj;
  }

  /**
   * Map type to value[x] field.
   * @param type - question type
   */
  static getValueFieldName(type: string): string {
    if (type === TYPE_TEXT) {
      type = TYPE_STRING;
    }
    return Util._valueTypeMap[type];
  }

  /**
   * Map type to answer[x] field.
   * @param type - question type
   */
  static getAnswerFieldName(type: string): string {
    return Util._answerTypeMap[type];
  }

  /**
   * Returns the appropriate answer[x] field name for a given type and data object.
   * If the field for the primary type exists in the data object, it is returned.
   * Otherwise, checks the alternate type and returns its field name if present.
   * If neither is found, returns the field name for the primary type.
   * @param type - The primary FHIR data type (e.g., 'string', 'integer', 'coding').
   * @param altType - An alternate FHIR data type to check if the primary is not present.
   * @param dataObj - The object to check for the presence of answer[x] fields.
   * @returns The answer[x] field name found in the object, or the default for the primary type.
   */
  static resolveAnswerFieldName(type: string, altType: string, dataObj: object) {
    const answerType = Util._answerTypeMap[type];
    if (answerType in dataObj) {
      return answerType;
    } else {
      const answerAltType = Util._answerTypeMap[altType];
      return (answerAltType in dataObj) ? answerAltType : answerType;
    }
  }

  /**
   * Compute tree hierarchy sequence numbering.
   * @param node - Target node of computation
   */
  static getIndexPath(node: TreeNode): number[] {
    const ret: number [] = [];
    if (node) {
      ret.push(node.index + 1);
      while (node?.level > 1) {
        node = node.parent;
        const index = node ? node.index : 0;
        ret.push(index + 1);
      }
    }
    return ret.reverse();
  }


  /**
   * Format Node item for some display cases, for example search results of node items.
   * @param node - Input node to format the display.
   */
  static formatNodeForDisplay(node: TreeNode) {
    let ret: string;
    if (node && node.data) {
      ret = `${Util.getIndexPath(node).join('.')}: ${node.data.text}`;
    }
    return ret;
  }


  /**
   * Truncate string to display node text on the sidebar.
   * @param text - String to truncate.
   * @param limit - Length to limit the truncation.
   */
  static truncateString(text: string, limit: number = 15): string {
    return text?.length > limit ? (text.substring(0, limit).trim() + '...') : text;
  }

  /**
   * Date type validator. Flags error for invalid dates such as 2023-11-31.
   * @param value - value from formProperty, which is in ISO format.
   * @param formProperty - FormProperty of the field.
   */
  static dateValidator(value: string, formProperty: FormProperty): any[] {
    let errors: any[] = [];
    const dateValidation = DateUtil.validateDate(value);
    if(value?.trim().length > 0 && !dateValidation.validDate && dateValidation.validFormat) {
        const errorCode = 'INVALID_DATE';
        const err: any = {};
        err.code = errorCode;
        err.path = `#${formProperty.canonicalPathNotation}`;
        err.message = 'Invalid date.';
        err.params = [value];
        errors.push(err);
    }
    if(errors.length) {
      formProperty.extendErrors(errors);
    }
    else {
      errors = null;
    }
    return errors;
  }

  /**
   * Validator for datetime type. For now passing through the date validator.
   * @param value - formProperty value in ISO format.
   * @param formProperty - FormProperty of the field.
   */
  static dateTimeValidator(value: string, formProperty: FormProperty): any [] {
    return Util.dateValidator(value, formProperty);
  }

  /**
   * Traverse up the chain of tree invoking a callback for each node visited. The callback should return false to terminate the traversal.
   * @param sourceNode - The node to start the traversal.
   * @param callback - Callback method with the argument of node visited. The function should return true to continue, and false to
   * terminate the traversal.
   *
   * @return - Returns an array consisting the nodes in the order it visited.
   */
  static traverseAncestors(sourceNode: TreeNode, callback: (node: TreeNode) => boolean): any[] {
    const ret = [];
    let n = sourceNode;
    let traverseAncestor = true;
    while (n && traverseAncestor) {
      ret.push(n);
      traverseAncestor = callback(n);
      n = n.parent;
    }
    return ret;
  }

  /**
   * Generates a unique identifier string using UUID v4 format.
   *
   * This function creates a unique identifier in the format of
   * "xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx", consisting of 36 characters,
   * including four hyphens.
   * @returns - A string that represents a UUID v4.
   */
  static generateUniqueId(): string {
    return uuidv4();
  }

  /**
   * Return base url from input. Input could be base plus /Questionnaire/$validate, in addition to possible
   * search parameters.
   *
   * @param fhirUrl - Input url.
   *
   * @return baseUrl of the fhir server.
   */
  static extractBaseUrl(fhirUrl: fhirPrimitives.url): fhirPrimitives.url {
    let url: URL;
    try {
      url = new URL(fhirUrl);
      if(!/^https?:$/i.test(url.protocol)) {
        return null;
      }
    } catch(e) {
      return null;
    }

    let ret: fhirPrimitives.url; // If the input is baseUrl or url with search params, return as it is.
    const re = /(\/questionnaire\/\$validate)$/i;
    if(url.pathname && re.test(url.pathname)) {
      ret = url.origin + url.pathname.replace(re, '');
    } else if(url.pathname && url.pathname.length > 1) {
      ret = url.origin + url.pathname;
    } else {
      ret = url.origin;
    }

    return ret;
  }


  /**
   * Removes the anchor tags (<a> and </a>) from a given string and replaces them with a specified string.
   * @param str - the input string that potentiallly including anchor tags.
   * @param replaceWith - string to insert either before or after the text inside the removed anchor tags.
   * @param position - defines whether to insert the replace string 'before' or 'after' the replacement string.
   * @returns - a new string with the anchor tags removed and replaced according to the specified position.
   */
  static removeAnchorTagFromString(str: string, replaceWith: string, position: string = 'after'): string {
    const regex = /<a[^>]*>(.*?)<\/a>/g;
    let replacement;

    if (position === 'before') {
      replacement = replaceWith + '$1';
    } else {
      replacement = '$1' + replaceWith;
    }

    return str.replace(regex, replacement);
  }

  /**
   * Detect FHIR version of a resource. Uses LForms library, which currently supports Questionnaire and
   * QuestionnaireResponse.
   *
   * The version guess of LForms fails on null values, such as the null placeholders of repeating
   * primitive elements, so it examines a copy without nulls. Nulls carry no version information.
   *
   * @param resource - FHIR Resource to examine. In form builder it is almost always Questionnaire.
   * @return - Detected FHIR version such as STU3, R4, R5 etc., or null if fails to detect.
   */
  static detectFHIRVersion(resource: fhir.Resource): string {
    if(Util.isDefaultForm(resource as fhir.Questionnaire)) {
      return 'R5';
    }
    let ret: string = LForms.Util.detectFHIRVersion(resource);
    if(!ret) {
      ret = LForms.Util.guessFHIRVersion(Util.copyWithoutNulls(resource));
    }
    return ret;
  }

  /**
   * Deep copy a JSON value, leaving out null and undefined array entries and properties.
   *
   * @param value - JSON value to copy.
   * @returns The copy.
   */
  static copyWithoutNulls(value: unknown): any {
    if(Array.isArray(value)) {
      return value
        .filter((entry) => entry !== null && entry !== undefined)
        .map((entry) => Util.copyWithoutNulls(entry));
    }
    if(value && typeof value === 'object') {
      const ret = {};
      Object.entries(value)
        .filter(([, entry]) => entry !== null && entry !== undefined)
        .forEach(([key, entry]) => { ret[key] = Util.copyWithoutNulls(entry); });
      return ret;
    }
    return value;
  }

  /**
   * Convert a given questionnaire to desired version. R5 is also the internal format.
   * Other formats are converted to internal format using LForms library when loading an external form.
   *
   * @param initialQ - A given questionnaire. Could be STU3, R4, R5 etc.
   * @param version - A valid versions string, i.e. STU3|R4|R5 etc.
   */
  static convertQuestionnaire(initialQ: fhir.Questionnaire, version: string): fhir.Questionnaire {
    let ret = initialQ;
    const v = Util.detectFHIRVersion(initialQ);
    if(v !== version) {
      ret = RestrictionNumericUtil.preserve(initialQ, (safe) => {
        const resp: any = convert(safe, v, version);
        // Remove tags added by the converter.
        Util.removeElementsFromArray(resp?.data?.meta?.tag, (tag: fhir.Coding) => {
          return (/^lhc-qnvconv-(STU3|R4|R5|R6)-to-(STU3|R4|R5|R6)$/i.test(tag?.code));
        });
        if(resp?.data?.meta?.tag && resp.data.meta.tag.length === 0) {
          delete resp.data.meta.tag;
        }
        return resp.data;
      });
    }
    return ret;
  }

  /**
   * Remove choice-layout extensions from items whose types do not support
   * them in the target FHIR version.
   * Returns a copy so version-specific export cleanup does not modify the R5 form.
   *
   * @param questionnaire - Converted R4/STU3 Questionnaire.
   * @param version - Target FHIR version.
   * @returns Questionnaire copy with incompatible choice-layout extensions removed.
   */
  static removeInvalidChoiceLayoutExtensions(
    questionnaire: fhir.Questionnaire,
    version: 'R4' | 'STU3'
  ): fhir.Questionnaire {
    const ret = copy(questionnaire);
    const incompatibleUrls = new Set([EXTENSION_URL_CHOICE_ORIENTATION]);
    if(version === 'STU3') {
      incompatibleUrls.add(EXTENSION_URL_COLUMN_COUNT);
      incompatibleUrls.add(EXTENSION_URL_COLUMN_COUNT_LEGACY);
    }

    const removeFromItems = (items: fhir.QuestionnaireItem[] = []): void => {
      items.forEach((item) => {
        if(!['choice', 'open-choice'].includes(item.type) && item.extension?.length) {
          item.extension = item.extension.filter((extension) =>
            !incompatibleUrls.has(extension.url)
          );
          if(!item.extension.length) {
            delete item.extension;
          }
        }
        removeFromItems(item.item);
      });
    };

    removeFromItems(ret.item);
    return ret;
  }

  /**
   * Returns the name of the value field for a given FHIR data type.
   * @param type - one of the fhir data types.
   * @returns - a field name in the format 'value' + CamelCase(type).
   */
  static getValueDataTypeName(type: string): string {
    if (type === TYPE_TEXT) {
      type = TYPE_STRING;
    }
    return 'value' + type.charAt(0).toUpperCase() + type.slice(1);
  }

  /**
   * Remove elements based on the boolean value returned by the callback.
   *
   * @param arr - Array to prune
   * @param callback - Truthy call back. The function will be passed the element and its index in the array.
   */
  static removeElementsFromArray(arr: any [], callback) {
    for(let i = arr?.length - 1; arr && i >= 0; i--) {
      if(callback(arr[i], i)) {
        arr.splice(i, 1);
      }
    }
  }

  /**
   * Checks if a value has FHIR Coding-like properties (system and code).
   *
   * @param value - The value to check
   * @returns True if the value is an object containing 'system' and 'code'
   */
  static hasSystemAndCode(value: any): value is Partial<fhir.Coding> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    return 'code' in value && 'system' in value;
  }

  /**
   * Compares two FHIR Coding objects for equality.
   *
   * A "coding" is an object that may contain any of the following fields:
   * 'code', 'system', 'display', and/or 'text'.
   *
   * This method normalizes both codings before comparison by copying
   * 'display' into 'text' when 'text' is not present. This is required
   * because the underlying LForms comparison logic
   * ('LFormsData.prototype._codingsEqual') compares codings using the
   * 'text' field rather than 'display'.
   *
   * After normalization, two codings are considered equal if and only if:
   * 1) The code systems are equal or unspecified, and
   * 2) Either:
   *    a) The codes are specified and equal, or
   *    b) The codes are not specified and the texts are specified and equal.
   *
   * @param a The first coding to compare
   * @param b The second coding to compare
   * @returns True if the codings are considered equal; otherwise, false.
   */
  static areFhirCodingsEqual(a: fhir.Coding, b: fhir.Coding): boolean {
    // Normalize codings: copy display to text if display exists
    const normalizedA: ComparableCoding = { ...a };
    const normalizedB: ComparableCoding = { ...b };

    if (normalizedA.display && !normalizedA.text) {
      normalizedA.text = normalizedA.display;
    }

    if (normalizedB.display && !normalizedB.text) {
      normalizedB.text = normalizedB.display;
    }

    return LForms.LFormsData.prototype._codingsEqual.call(this, normalizedA, normalizedB);
  }

  /**
   * Determines whether a valueCoding object is considered empty.
   * A valueCoding is considered empty if either its 'display' or 'code' property is missing or falsy.
   *
   * @param valueCoding - The valueCoding object to check.
   * @returns - true if valueCoding is empty; otherwise, false.
   */
  static isEmptyValueCoding(valueCoding: any): boolean {
    return !(valueCoding?.display && valueCoding?.code);
  }

  /**
   * Determines whether the provided array of answer options is empty for a given FHIR data type.
   * For 'coding' type, checks if any answer option has both 'display' and 'code' in 'valueCoding'.
   * For other types, checks if any answer option has a value for the corresponding value[x] field.
   *
   * @param ansOpts - An array of answer option objects.
   * @param type - The FHIR data type (e.g., 'coding', 'string', 'boolean', etc.).
   * @returns true if the answer option array is empty for the given type, otherwise false.
   */
  static isEmptyAnswerOptionForType(ansOpts: any, type: string): boolean {
    if (!ansOpts || ansOpts.length === 0) {
      return true;
    }

    if (type === TYPE_CODING) {
      return !ansOpts.some(ansOpt => (ansOpt?.valueCoding?.code));
    } else {
      const valueFieldName = this.getValueFieldName(type);
      return !ansOpts.some(ansOpt => ansOpt[valueFieldName]);
    }
  }

  /**
   * Extracts the FHIR type from a field name that starts with a given prefix.
   * @param prefix - Typical prefix is value | answer.
   * @param field - The field name from which to extract the FHIR type, example: 'answerBoolean', 'valueString'.
   * @param isPrimitive - If true, the first character of the extracted type will be converted to lowercase.
   * @return - The FHIR type as a string, such as 'boolean', 'string', etc.
   *   Returns null if the field does not start with the prefix.
   */
  static extractFhirType(prefix: string, field: string, isPrimitive: boolean = true): string | null {
    // Extracts the FHIR type from a field name that starts with a prefix.
    // For example, if the prefix is 'answer' and the field is 'answerBoolean', it returns 'boolean'.
    let type = field;
    if (field?.startsWith(prefix)) {
      type = field.substring(prefix.length);
    } else {
      type = null;
    }
    if(isPrimitive && type) {
      type = type.charAt(0).toLowerCase() + type.slice(1); // Convert first character to lowercase
    }
    return type;
  }

  /**
   * Convert camel case string to title case string.
   * @param str - Input camel case string.
   * @returns - Title case string.
   */
  static titleFromCamelCase(str: string): string {
    if(!str) {
      return str;
    }
    return str
      // Insert a space between lower & upper
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      // Insert a space between upper & upper followed by lower
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      // Uppercase the first character
      .replace(/^./, function(str){ return str.toUpperCase(); });
  }

  /**
   * Lowercase the first character of a string.
   * @param str - Input string.
   * @returns - String with the first character lowercased.
   */
  static lowerFirstChar(str: string): string {
    if(!str) {
      return str;
    }
    return str.charAt(0).toLowerCase() + str.slice(1);
  }


  /**
   * Check to see if this is a required field as per schema.
   * @param formProperty - Form Property of the field to check.
   * @return - true if required, false otherwise.
   */
  static getIsRequired(formProperty: FormProperty): boolean {
    return !!formProperty?.parent?.schema?.required?.some((requiredField) => {
      const pathArray = formProperty.canonicalPathNotation.split('.');
      return pathArray[pathArray.length - 1] === requiredField;
    });
  }


  /**
   * Traverses up the tree from a given descendant node and invokes a callback function for each ancestor node. It
   * returns the first ancestor node for which the callback returns true.
   *
   * @param descendant - The descendant node from which to start the search.
   * @param callback - A function that takes a node as an argument and returns a boolean value.
   * The search stops when this function returns true.
   * @return - The first ancestor node for which the callback returns true, or null if no such node is found.
   */
  static findAncestralNode(descendant: TreeNode, callback: (node: TreeNode) => boolean): TreeNode {
    let ret: TreeNode = null;
    let targetNode = descendant?.parent;
    while (targetNode) {
      const found = callback(targetNode);
      if (found) {
        ret = targetNode; // Found the target node that meets the criteria.
        break;
      }
      targetNode = targetNode.parent;
    }
    return ret;
  }

  /**
   * Determines whether the provided array of initials is empty for a given FHIR data type.
   * For 'coding' type, checks if any initial has a value for the corresponding value[x] field.
   *
   * @param initials - An array of initial objects.
   * @param type - The FHIR data type (e.g., 'coding', 'string', 'boolean', etc.).
   * @returns true if the initials array is empty for the given type, otherwise false.
   */
  static isEmptyInitialForType(initials: any, type: string): boolean {
    if (!initials || initials.length === 0) {
      return true;
    }

    const valueFieldName = this.getValueFieldName(type);
    return !initials.some(initial => initial[valueFieldName]);
  }

  /**
   * Remove classes from a class list using a prefix.
   * @param classes - class list string.
   * @param filterPrefix - prefix to filter out.
   * @returns - class list string after removal.
   */
  static removeClasses(classes: string, filterPrefix: string) {
    const otherClasses = classes?.split(/\s+/).filter((cls) => {
      return !cls.startsWith(filterPrefix);
    });
    return otherClasses?.join(' ');
  }

  /**
   * Search items by linkId and return its extensions.
   *
   * @param items - Items list
   * @param linkId - Target's linkId.
   * @return - Array of extensions.
   */
  static getExtensionsByLinkId(items: fhir.QuestionnaireItem[], linkId: string): fhir.Extension [] {
    const search = (items, linkId) => {
      let ret = {continue: true, extensions: null};
      for(const item of items) {
        if(item.linkId === linkId) {
          ret.extensions = item.extension?.filter(ext => ext.url) || null;
          ret.continue = false; // Done searching
          break;
        } else if(item.item) {
          ret = search(item.item, linkId);
          if(!ret.continue)
            break;
        }
      }
      return ret;
    };
    return search(items, linkId).extensions;
  }


  /**
   * Collect the linkIds of items that use an answer value set requiring a terminology server
   * to expand, but do not have a preferred terminology server in scope (the questionnaire
   * root, the item itself, or an ancestor item).
   *
   * Contained value sets (referenced with a leading '#') are excluded, since they are
   * resolved from the questionnaire's contained resources and do not need a terminology
   * server.
   *
   * This is used to warn the user that, although the preview renders answer lists using a
   * default terminology server, that server is not part of the questionnaire output.
   *
   * @param questionnaire - FHIR Questionnaire (any version; shares item/extension shape).
   * @return linkIds (in document order) of items with an external answerValueSet and no
   *   terminology server in scope. Empty when none are missing one.
   */
  static getItemsMissingPreferredTerminologyServer(questionnaire: fhir.Questionnaire): string [] {
    const linkIds: string [] = [];
    if(!questionnaire?.item?.length) {
      return linkIds;
    }
    const rootHasServer = Util.hasPreferredTerminologyServer(questionnaire.extension);
    Util.collectItemsMissingTerminologyServer(questionnaire.item, rootHasServer, linkIds);
    return linkIds;
  }

  /**
   * Check whether an extensions array contains a preferred terminology server extension.
   * @param extensions - Array of FHIR extensions (may be undefined).
   * @return true when a preferred terminology server extension is present.
   */
  private static hasPreferredTerminologyServer(extensions: fhir.Extension []): boolean {
    const tsExt = Util.findExtensionByUrl(extensions, PREFERRED_TERMINOLOGY_SERVER_URI);
    return !!(tsExt?.valueUrl?.length);
  }

  /**
   * Recursively collect linkIds of items (and descendants) that have an external
   * answerValueSet not covered by a preferred terminology server in scope.
   * @param items - Questionnaire items to inspect.
   * @param ancestorHasServer - Whether an ancestor (or the root) already provides a server.
   * @param linkIds - Accumulator for the linkIds of items missing a terminology server.
   */
  private static collectItemsMissingTerminologyServer(
    items: fhir.QuestionnaireItem [],
    ancestorHasServer: boolean,
    linkIds: string []
  ): void {
    (items || []).forEach((item) => {
      const inScope = ancestorHasServer || Util.hasPreferredTerminologyServer(item.extension);
      const needsServer = !!item.answerValueSet && !item.answerValueSet.startsWith('#');
      if(needsServer && !inScope) {
        linkIds.push(item.linkId);
      }
      Util.collectItemsMissingTerminologyServer(item.item, inScope, linkIds);
    });
  }

  private static resolveSchemaRef(schema: ISchema, rootSchema: ISchema): ISchema {
    let ret = schema;
    const visited = new Set<string>();
    while(ret?.$ref && rootSchema && !visited.has(ret.$ref)) {
      visited.add(ret.$ref);
      if(ret.$ref.startsWith('#/')) {
        ret = ret.$ref.substring(2).split('/').reduce((acc, pathPart) => {
          return acc?.[pathPart.replace(/~1/g, '/').replace(/~0/g, '~')];
        }, rootSchema);
      }
      else {
        break;
      }
    }
    return ret;
  }

  static getSchemaFromArrayProperty(arrayProperty: ArrayProperty, propertyId: string): ISchema {
    const rootSchema = arrayProperty.root?.schema || arrayProperty.schema;
    let ret = Util.resolveSchemaRef(arrayProperty.schema.items, rootSchema);
    for(const pathPart of propertyId.split('.')) {
      ret = Util.resolveSchemaRef(ret, rootSchema);
      if(!ret) {
        break;
      }
      if(ret.properties?.[pathPart]) {
        ret = ret.properties[pathPart];
      }
      else if(pathPart === 'properties' && ret.properties) {
        continue;
      }
      else if(ret.items) {
        const itemSchema = Util.resolveSchemaRef(ret.items, rootSchema);
        ret = itemSchema?.properties?.[pathPart];
      }
      else {
        ret = null;
      }
    }
    return Util.resolveSchemaRef(ret, rootSchema);
  }
}
