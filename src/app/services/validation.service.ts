import { ChangeDetectorRef, Injectable, inject } from '@angular/core';
import { FormService } from './form.service';
import { Util } from '../lib/util';
import { TreeNode } from '@bugsplat/angular-tree-component';
import {
  TYPE_CODING, TYPE_STRING, TYPE_TEXT, ANSWER_CONSTRAINT_OPTIONS_ONLY,
  ANSWER_CONSTRAINT_OPTIONS_OR_STRING, ANSWER_CONSTRAINT_OPTIONS_OR_TYPE
} from '../lib/constants/constants';
import { AnswerOptionService } from './answer-option.service';
import { FormProperty } from '@lhncbc/ngx-schema-form';
import {RestrictionValidationService} from './restriction-validation.service';
import {RestrictionNumericUtil} from '../lib/restriction-numeric-util';
import {RestrictionApplicability} from '../lib/restriction-applicability';

interface EnableWhenFieldValidationObject {
  canonicalPath: string;
  canonicalPathNotation: string;
  value: any;
}

export interface QuestionItemObject {
  text?: string;
  answerOption?: any[];
  answerConstraint?: string;
}

export interface EnableWhenValidationObject {
  id: string;
  linkId: string;
  conditionKey: string;
  q: EnableWhenFieldValidationObject;
  qItem: QuestionItemObject;
  aType: string;
  invalid?: boolean;
  answerTypeProperty?: string;
  op: EnableWhenFieldValidationObject;
  aField: string;
  answerX: EnableWhenFieldValidationObject;
  operatorOptions: any[];
}

@Injectable({
  providedIn: 'root'
})

export class ValidationService {
  private formService = inject(FormService);
  answerOptionService = inject(AnswerOptionService);
  private restrictionValidationService = inject(RestrictionValidationService);

  static readonly LINKID_PATTERN = /^[^\s]+(\s[^\s]+)*$/;
  static readonly INITIAL_DECIMAL = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
  static readonly INITIAL_INTEGER = /^-?([0]|([1-9][0-9]*))$/;

  validators = {
    '/type': this.validateType.bind(this),
    '/enableWhen': this.validateEnableWhenAll.bind(this),
    '/linkId': this.validateLinkId.bind(this),
    '/__$restrictions': this.validateRestrictions.bind(this)
  };

  /**
   * Iterates through each node in the 'validationNodes' array and invokes the custom validators for each node.
   * @param validationNodes - list of tree nodes.
   * @param startIndex - starting index for validation.
   * @param clearStatusOnValid - Whether to clear status on valid result.
   * @param validatorKeyFilter - If provided, only this validator will run.
   * @returns - A promise that resolves when all items have been validated.
   */
  validateAllItems(validationNodes: TreeNode[], startIndex = 0, clearStatusOnValid = false, validatorKeyFilter?: string): Promise<any[]> {
    const promises: Promise<any[]>[] = [];

    for (let i = startIndex; i < validationNodes.length; i++) {
      promises.push(
        this.validateItem(
          validationNodes[i],
          clearStatusOnValid,
          validatorKeyFilter
        )
      );
    }

    // Flatten results into a single array (matches original behavior)
    return Promise.all(promises).then(results => results.flat());
  }

  /**
   * Validates a single tree node using all or a specific validator.
   * @param node - The tree node to validate.
   * @param clearStatusOnValid - Whether to clear status on valid result.
   * @param validatorKeyFilter - If provided, only this validator will run.
   * @returns Promise resolving to one result per validator run, using an empty object when no errors are reported.
   */
  validateItem(node: TreeNode, clearStatusOnValid: boolean = false, validatorKeyFilter?: string): Promise<any[]> {
    const promises: Promise<any>[] = [];
    const validatorKeys = Object.keys(this.validators);
    const itemData = JSON.parse(JSON.stringify(node.data));
    itemData.id = '' + itemData[FormService.TREE_NODE_ID];

    for (let j = 0; j < validatorKeys.length; j++) {
      const validatorKey = validatorKeys[j];
      if (validatorKeyFilter && validatorKey !== validatorKeyFilter) continue;
      promises.push(new Promise((resolve) => {
        setTimeout(() => {

          itemData.validateSpecific = !!validatorKeyFilter;
          itemData.cannoncial = validatorKey;
          itemData.canonicalPathNotation = this.convertToDotNotationPath(validatorKey);
          itemData.value = itemData[this.getLastPathSegment(itemData.canonicalPathNotation)];
          const error = this.validators[validatorKey](itemData, clearStatusOnValid);
          resolve(error ? error : {});
        }, 0);
      }));
    }
    return Promise.all(promises);
  }

  /**
   * Validate active restrictions for unopened tree nodes and the active editor, updating
   * the tree's status for numeric, regex, MIME, duplicate, and conflicting restriction errors.
   * @param item - Questionnaire item or editor model containing its id, linkId, type, and optional restriction rows.
   * @param isSchemaFormValidation - Whether to clear each restriction status when valid; false updates only error statuses.
   * @returns Restriction error objects, or null when no errors are found or the restrictions are inactive.
   */
  validateRestrictions(item: any, isSchemaFormValidation = true): any[] | null {
    const rows = !RestrictionApplicability.isActive(item) ? []
      : item.restrictions !== undefined ? item.restrictions : this.restrictionValidationService.rowsInItem(item);
    const fieldErrors = this.restrictionValidationService.fieldErrors(item.type, rows);
    const node = item.id && this.formService.getTreeNodeById(item.id);
    const errors = fieldErrors.length ? fieldErrors.map(error => this.createErrorObject(
      error.code, '#/__$restrictions', error.message,
      node ? Util.getIndexPath(node).join('.') : '', [{linkId: item.linkId, id: item.id}]
    )) : null;
    for (const [key, code] of [['restrictionPairs', RestrictionValidationService.ERROR_CODE], ['restrictionNumbers', RestrictionNumericUtil.ERROR_CODE], ['restrictionRegex', RestrictionValidationService.REGEX_ERROR_CODE], ['restrictionMime', RestrictionValidationService.MIME_ERROR_CODE], ['restrictionDuplicates', RestrictionValidationService.DUPLICATE_ERROR_CODE]]) {
      const matching = errors?.filter(error => error.code === code);
      if (isSchemaFormValidation || matching?.length) {
        this.formService.updateValidationStatus(item.id, item.linkId, key, matching?.length ? matching : null);
      }
    }
    return errors;
  }

  /**
   * Populates a QuestionItemObject from an ITreeNode by extracting relevant data properties.
   *
   * Safely extracts text, answerOption, and answerConstraint properties from the questionItem's
   * data object if they exist, and returns them in a new QuestionItemObject.
   *
   * @param questionItem - The tree node containing question data to extract
   * @returns A QuestionItemObject containing the extracted properties (text, answerOption,
   *          answerConstraint). Returns an empty object if questionItem is null/undefined or
   *          if no matching properties are found.
   */
  populateQuestionItem(questionItem: TreeNode): QuestionItemObject {
    const qItem: QuestionItemObject = {};
    if (questionItem) {
      if ('text' in questionItem?.data) {
        qItem.text = questionItem.data.text;
      }
      if ('answerOption' in questionItem?.data) {
        qItem.answerOption = questionItem.data.answerOption;
      }
      if ('answerConstraint' in questionItem?.data) {
        qItem.answerConstraint = questionItem.data.answerConstraint;
      }
    }
    return qItem;
  }

  /**
   * Create a validation object specifically for the 'enableWhen' field validation.
   * @param id - tree node id
   * @param linkId - linkId associated with item of the node.
   * @param enableWhen - EnableWhen object which consists of question, operator, and answer sub-fields.
   * @param index - position within the 'EnableWhen' arrays to be validated.
   * @param validateSpecific - Whether to skip checks that reject references to the current item or its descendants.
   * @returns EnableWhen validation object with source question details, field paths, answer type, and allowed operators.
   */
  createEnableWhenValidationObj(id: string, linkId: string, enableWhen: any, index: number, validateSpecific = false): EnableWhenValidationObject {
    const questionItem = this.formService.getTreeNodeByLinkId(enableWhen.question);
    let aType = '';
    //let invalid = true;
    let invalid = false;
    if (questionItem) {
      aType = questionItem.data.type;

      if (!validateSpecific) {
        const validSources = this.formService.getSourcesExcludingFocusedTree();
        if (this.formService.hasFocusedNode()) {
          invalid = !validSources.some((source) => {
            return (source.data.linkId === questionItem.data.linkId);
          });
        } else {
          // This scenario occurs when the questionnaire is loaded from a file and no item is selected,
          // resulting in a missing focused node. As a result, the call to this.formService.getSourcesExcludingFocusedTree()
          // returns all nodes.
          // If there is a match on the linkId, validate that the source.data.linkId is not a descendant of the questionItem.
          const sourceItem = this.formService.getTreeNodeByLinkId(linkId);
          const sourceIds = this.formService.getLinkIdsForNodeAndDescendants(sourceItem);
          invalid = validSources.some((source) => {
            if (source.data.linkId === questionItem.data.linkId) {
              // now need to make sure that the source.data.linkId is not a child node of the questionItem
              return sourceIds.indexOf(source.data.linkId) !== -1;
            }
          });
        }
      }
    }

    let aField;
    if (questionItem && 'answerConstraint' in questionItem.data && questionItem.data.answerConstraint === "optionsOrString") {
      aField = Util.resolveAnswerFieldName(aType, 'string', enableWhen);
    } else {
      aField = Util.getAnswerFieldName(aType || 'string');
    }

    const enableWhenObj: EnableWhenValidationObject = {
      'id': id,
      'linkId': linkId,
      'conditionKey': '' + index,
      'q': this.createEnableWhenFieldValidationObject(enableWhen, 'question', index),
      'qItem': this.populateQuestionItem(questionItem),
      'aType': aType,
      'invalid': invalid,
      'op': this.createEnableWhenFieldValidationObject(enableWhen, 'operator', index),
      'aField': aField,
      'answerX': this.createEnableWhenFieldValidationObject(enableWhen, aField, index),
      'operatorOptions': this.formService.getEnableWhenOperatorListByAnswerType(aType)
    };
    return enableWhenObj;
  }


  /**
   * Build a validation descriptor for one field of an enableWhen condition.
   * @param enableWhenObj - EnableWhen condition containing the field value to validate.
   * @param fieldName - Condition field name, such as question, operator, or answerString.
   * @param index - Zero-based index of the condition in the enableWhen array.
   * @returns Field value with its slash-separated canonical path and dot notation path.
   */
  createEnableWhenFieldValidationObject(enableWhenObj: any, fieldName: string, index: number): EnableWhenFieldValidationObject {
    return {
      canonicalPath: `/enableWhen/${index}/${fieldName}`,
      canonicalPathNotation: `enableWhen.${index}.${fieldName}`,
      value: enableWhenObj[fieldName]
    };
  }


  /**
   * Handle the 'linkId' validation result by updating the 'linkIdTracker' and the validation status
   * accordingly, depending on the outcome of the validation.
   * @param hasDuplicateError - True if there is a duplicate 'linkId', otherwise false.
   * @param prevLinkId - existing linkId associated with item of the node.
   * @param nodeId - Identifier of the tree node whose linkId is being validated.
   * @param newLinkId - updated linkId associated with item of the node.
   * @param errors - Array of errors from the validation or null.
   */
  handleLinkIdValidationResult(hasDuplicateError: boolean, prevLinkId: string, nodeId: any, newLinkId: string, errors: any[]): void {
    let nodeIds: string[] | null = null;

    // Obtaining nodeIds (should return one or more node ids for the given linkId where multiple node ids indicate a duplication of the linkId.)
    // scenario 1: No error and the linkId value was modified (the 'prevLinkId' and 'newLinkId' are avaiable).
    //             - Load the linkIdTracker by the previous linkId.
    // scenario 2: No error and the linkId was not modified (the 'prevLinkId' is undefined. Only the 'newLinkId' (current value) is available).
    //             - Load the linkIdTracker by the new linkId.
    // scenario 3: Error and 'newLinkId' is empty/null
    //             - Load the linkIdTracker by the previous linkId.
    // scenario 4: Error(s) and hasDuplicateError.
    //             - The linkIdTracker is updated. Node id is removed from the 'prevLinkId' and add into the 'newLinkId' (which result in having
    //               more than 1 node ids for the same linkId).
    //             - Load the linkIdTracker by the new linkId.
    // scenario 5: Error(s) and no duplicate (hasDuplicateError is false).
    //             - Load the linkIdTracker by the new linkId.
    if ((!errors && prevLinkId) || (errors && !newLinkId)) {
      nodeIds = this.formService.getNodeIdsByLinkId(prevLinkId);
    } else {
      if (hasDuplicateError)
        this.formService.updateLinkIdForLinkIdTracker(prevLinkId, newLinkId, nodeId);

      nodeIds = this.formService.getNodeIdsByLinkId(newLinkId);
    }

    // Remove or insert errors
    // scenario 1: No errors and nodeIds has 1 or 2 node ids.
    //             - Since there is no longer a duplicate, remove error from both nodes (if block).
    // scenario 2: No errors and nodeIds has more than 3 node ids (more than two duplicates of the same linkId).
    //             - In this case, there is still duplicate nodes. Remove the error from only the current linkId (else block).
    // scenario 3: Has error(s) and nodeIds has 1 node id.
    //             - Populate the error from the (if block). Could have been done in the (else block) if adding more condition.
    // scenario 4: Has error(s) and nodeIds has more than 1 node ids (duplicateError).
    //             - Populate the error for all nodes. Make sense for 2 node ids. If more than 2, some may already have error populated.
    if (nodeIds && ((!errors && nodeIds.length < 3) || errors)) {
      nodeIds.forEach(id => {
        const val = (id === nodeId || !prevLinkId) ? newLinkId : prevLinkId;
        this.formService.updateValidationStatus(id, val, 'linkId', errors);
      });
    } else {
      this.formService.updateValidationStatus(nodeId, newLinkId, 'linkId', errors);
    }

    if (!hasDuplicateError) {
      this.formService.updateLinkIdForLinkIdTracker(prevLinkId, newLinkId, nodeId);
    }
  }


  /**
   * Convert a canonical path to dot notation by removing leading and trailing slashes
   * and replacing the remaining slashes with periods.
   * @param canonicalPath - the input canonical path string to be converted.
   * @returns Path in dot notation.
   */
  convertToDotNotationPath(canonicalPath: string): string {
    return canonicalPath.replace(/^\/+|\/+$/g, '')
                        .replace(/\//g, '.');
  }

  /**
   * Retrieves the last property key from a canonical path notation string.
   * A canonical path is typically a string with properties separated by dots.
   * If there are no dots, it returns the string itself as the key.
   * @param canonicalPathNotation - the dot-separated string representing the path to
   *                                a nested property.
   * @returns Last property key, the original string if no dots are present, or an empty string for missing input.
   */
  getLastPathSegment(canonicalPathNotation: string): string {
    return (canonicalPathNotation || '').split('.').pop();
  }

  /**
   * Constructs a standardized error object for validation results.
   * @param code - Error code representing the type of validation error.
   * @param path - Path to the field where the error occurred.
   * @param message - Human-readable error message.
   * @param indexPath - Index path for locating the error in nested structures.
   * @param params - Additional parameters providing context for the error.
   * @returns An object containing all error details for reporting and handling.
   */
  createErrorObject(code: string, path: string, message: string, indexPath: string, params: any) {
    return { code, path, message, indexPath, params };
  }

  /**
   * Validates whether the provided answer value matches any of the available answer options for the
   * EnableWhen question. Handles different answer constraints, including options only, options or
   * string, and options or type.
   * @param enableWhenObj - The EnableWhen validation object containing question, answer, and
   *                        constraint details.
   * @returns Error message when the answer violates the available options and answer constraint, or null otherwise.
   */
  checkAnswerAgainstAnswerOptions(enableWhenObj: EnableWhenValidationObject): string | null {
    if (Array.isArray(enableWhenObj.qItem.answerOption) &&
        enableWhenObj.qItem.answerOption.length > 0 &&
        enableWhenObj.aType
    ) {
      const questionType = (enableWhenObj.aType === TYPE_TEXT) ? TYPE_STRING : enableWhenObj.aType;
      const key = Util.getValueDataTypeName(questionType);
      const answerValue = enableWhenObj.answerX?.value;

      const foundMatchingOption = enableWhenObj.qItem.answerOption.some(opt => {
        if (questionType === TYPE_CODING) {
          return Util.areFhirCodingsEqual(opt[key], answerValue);
        } else {
          return opt[key] === answerValue;
        }
      });

      if (foundMatchingOption) {
        return null;
      }

      // If there is no answerConstraint, it can be either R4 or R5 version but without
      // any selection on the answerConstraint.  In that case, it will be treated as 'optionsOnly'
      const errorMsg = `The answer value does not match any answer option in the '${enableWhenObj.qItem.text}' (linkId: '${enableWhenObj.q.value}')`;
      if (!('answerConstraint' in enableWhenObj.qItem) ||
        ('answerConstraint' in enableWhenObj.qItem && enableWhenObj.qItem.answerConstraint === ANSWER_CONSTRAINT_OPTIONS_ONLY)
      ) {
        return `${errorMsg}.`;
      } else if (enableWhenObj.qItem.answerConstraint === ANSWER_CONSTRAINT_OPTIONS_OR_STRING) {
        if (!enableWhenObj.answerX.value) {
          return `${errorMsg} or the answer constraint of type string.`;
        }
      } else if (enableWhenObj.qItem.answerConstraint === ANSWER_CONSTRAINT_OPTIONS_OR_TYPE) {
        if ((questionType === TYPE_CODING && !Util.hasSystemAndCode(answerValue)) ||
            (questionType !== TYPE_CODING && !enableWhenObj.answerX.value)) {
          return `${errorMsg} or the answer constraint data type (${questionType}).`;
        }
      }
    }
    return null;
  }

/** ---------------------------------------------------------------------------------
 *  CUSTOM VALIDATORS
 *  --------------------------------------------------------------------------------- */

  /**
   * Custom validator for the 'type' (Data Type) field.
   * @param validationObj - an object that contains field data for validation.
   * @param isSchemaFormValidation - indicates whether this is a specific schema form validation (true)
   *                                 or a validation for all items (false).
   * @returns Array of errors if validation fails, or null if it passes. This returns an error in the case:
   *          1. (INVALID TYPE) - Data type is 'display' and the item has sub-items.
   */
  validateType(validationObj: any, isSchemaFormValidation = true): any[] | null {
    let errors: any[] = [];

    const type = validationObj.value;

    if (type !== 'display' && !isSchemaFormValidation)
      return null;

    if (type === 'display') {
      if (!validationObj.id) {
        return null;
      }

      const node = this.formService.getTreeNodeById(validationObj.id);

      if (node.data?.item?.length > 0) {
        const err = this.createErrorObject(
          'INVALID_TYPE',
          `#${validationObj.canonicalPathNotation}`,
          `'${validationObj.value}' data type cannot contain sub-items.`,
          Util.getIndexPath(node).join('.'),
          [{ 'linkId': validationObj.linkId, 'id': validationObj.id, 'field': validationObj.canonicalPathNotation }]
        );
        errors.push(err);
      }
    }

    if (!errors.length) errors = null;

    // Update validate status if there are errors or if 'isSchemaFormValidation' is true.
    if (isSchemaFormValidation || errors)
      this.formService.updateValidationStatus(validationObj.id,
                                              validationObj.linkId,
                                              this.getLastPathSegment(validationObj.canonicalPathNotation),
                                              errors);

    return errors;
  }


  /**
   * Validate each enableWhen condition and collect the error arrays from failing conditions.
   * @param validationObj - Validation context containing the node id, linkId, condition array in value, and validation mode.
   * @param isSchemaFormValidation - indicates whether this is a specific schema form validation (true)
   *                                 or a validation for all items (false).
   * @param displayError - Whether each condition updates the tree's validation status; does not suppress returned errors.
   * @returns Array containing each failing condition's error array, an empty array when all conditions pass,
   *   or null when the node id or condition array is missing.
   */
  validateEnableWhenAll(validationObj: any, isSchemaFormValidation = true, displayError = true): any[] | null {
    let errors: any[] = [];
    const enableWhenList = validationObj.value;
    if (!validationObj.id || !validationObj.value) {
      return null;
    }
    enableWhenList.forEach((enableWhen, index) => {
      const enableWhenObj = this.createEnableWhenValidationObj(validationObj.id, validationObj.linkId, enableWhen, index, validationObj.validateSpecific );

      if (!enableWhenObj)
        return null;

      const error = this.validateEnableWhenSingle(enableWhenObj, isSchemaFormValidation, displayError);
      if (error) {
        errors = errors || []
        errors.push(error)
      }
    });

    return errors;
  }


  /**
   * Validate one enableWhen condition's source question, operator, and answer, optionally updating its tree status.
   * @param enableWhenObj - Condition validation context containing source question details, field descriptors, and allowed operators.
   * @param isSchemaFormValidation - indicates whether this is a specific schema form validation (true)
   *                                 or a validation for all items (false).
   * @param displayError - Whether to update the tree's validation status; schema-form field errors may still be attached.
   * @returns Array of errors if validation fails, or null if it passes. This returns an error in the following cases:
   *          1. (ENABLEWHEN_INVALID_QUESTION) - The referenced question is missing, has an unsupported type,
   *                                             or is the current item or one of its descendants.
   *          2. (ENABLEWHEN_INVALID_OPERATOR) - The selected operator value does not match the available operator
   *                                             options.
   *          3. (ENABLEWHEN_ANSWER_REQUIRED)  - The question is provided and valid, the operator is provided and not
   *                                             equal to 'exists', and the answer is empty.
   *          4. (ENABLEWHEN_INVALID_ANSWER)   - The answer violates the source question's answer options and constraint.
   */
  validateEnableWhenSingle(enableWhenObj: any, isSchemaFormValidation = true, displayError = true): any[] | null {
    let errors: any[] = [];
    if (enableWhenObj?.op?.value?.length > 0 || (!enableWhenObj?.aType && enableWhenObj?.answerTypeProperty)) {
      const aValue = enableWhenObj.answerX?.value;

      const node = this.formService.getTreeNodeById(enableWhenObj.id);
      const indexPath = Util.getIndexPath(node).join('.');
      let err;
      let errorCode;

      const questionNode = this.formService.getTreeNodeByLinkId(enableWhenObj.q.value);

      // Validate whether the  'linkId' specified in the question exists.
      // If not, then throw the 'ENABLEWHEN_INVALID_QUESTION' error.
      if (!enableWhenObj.aType) {
        errorCode = 'ENABLEWHEN_INVALID_QUESTION';
        err = this.createErrorObj(
          errorCode,
          `#${enableWhenObj.q.canonicalPathNotation}`,
          `Question not found for the linkId '${enableWhenObj.q.value}'.`,
          indexPath,
          [enableWhenObj.q.value, enableWhenObj.op.value, JSON.stringify(aValue)],
          isSchemaFormValidation,
          enableWhenObj.q
        );
        errors.push(err);

        if (isSchemaFormValidation) {
          const i = enableWhenObj.q._errors?.findIndex((e) => e.code === errorCode);
          if (!(i >= 0)) { // Check if the error is already processed.
            if (enableWhenObj.q && typeof enableWhenObj.q.extendErrors === 'function') {
              enableWhenObj.q.extendErrors(err);
            }
          }
        }
      } else if (enableWhenObj.aType === 'group' || enableWhenObj.aType === 'display') {
        errorCode = 'ENABLEWHEN_INVALID_QUESTION';
        err = this.createErrorObj(
          errorCode,
          `#${enableWhenObj.q.canonicalPathNotation}`,
          `Invalid question: Referencing an item '${questionNode.data.text}' (linkId: ${enableWhenObj.q.value}) of type '${enableWhenObj.aType}' is not allowed.`,
          indexPath,
          [enableWhenObj.q.value, enableWhenObj.op.value, JSON.stringify(aValue)],
          isSchemaFormValidation,
          enableWhenObj.q
        );
        errors.push(err);

        if (isSchemaFormValidation) {
          const i = enableWhenObj.q._errors?.findIndex((e) => e.code === errorCode);
          if (!(i >= 0)) { // Check if the error is already processed.
            enableWhenObj.q.extendErrors(err);
          }
        }
      } else if (enableWhenObj.invalid) {
        errorCode = 'ENABLEWHEN_INVALID_QUESTION';
        err = this.createErrorObj(
          errorCode,
          `#${enableWhenObj.q.canonicalPathNotation}`,
          `Invalid question: Referencing a child or descendant item '${questionNode.data.text}' (linkId: ${enableWhenObj.q.value}) is not allowed.'`,
          indexPath,
          [enableWhenObj.q.value, enableWhenObj.op.value, JSON.stringify(aValue)],
          isSchemaFormValidation,
          enableWhenObj.q
        );
        errors.push(err);

        if (isSchemaFormValidation) {
          const i = enableWhenObj.q._errors?.findIndex((e) => e.code === errorCode);
          if (!(i >= 0)) { // Check if the error is already processed.
            console.log('calling enableWhenObj.q.error');
            enableWhenObj.q.extendErrors(err);
          }
        }
      } else {
        const opExists = enableWhenObj?.op ? enableWhenObj?.operatorOptions?.some(operatorOption => operatorOption.option === enableWhenObj.op.value) : false;
        if (!opExists) {
          errorCode = 'ENABLEWHEN_INVALID_OPERATOR';
          err = this.createErrorObject(
            errorCode,
            `#${enableWhenObj.op.canonicalPathNotation}`,
            `Invalid operator \'${enableWhenObj.op.value}\' for type \'${enableWhenObj.aType}\'.`,
            indexPath,
            [enableWhenObj.q.value, enableWhenObj.op.value, JSON.stringify(aValue)]
          );

          if (isSchemaFormValidation) {
            const i = enableWhenObj.op._errors?.findIndex((e) => e.code === errorCode);
            if (!(i >= 0)) { // Check if the error is already processed.
              if (enableWhenObj.op && typeof enableWhenObj.op.extendErrors === 'function') {
            console.log('calling enableWhenObj.op.error');
                enableWhenObj.op.extendErrors(err);
              }
            }
          }
        } else if (enableWhenObj.answerX) {
          errorCode = 'ENABLEWHEN_ANSWER_REQUIRED';
          const errorPath = `#${enableWhenObj.answerX.canonicalPathNotation}`;
          let errorMsg;
          if (Util.isEmpty(aValue) && enableWhenObj.op?.value !== 'exists') {
            errorMsg = `Answer field is required when you choose an operator other than 'Not empty' or 'Empty'.`;
          } else if (enableWhenObj.op?.value !== 'exists' && 'answerOption' in enableWhenObj.qItem) {
            errorMsg = this.checkAnswerAgainstAnswerOptions(enableWhenObj);
            if (errorMsg) {
              errorCode = 'ENABLEWHEN_INVALID_ANSWER';
            } else {
              this.answerOptionService.addEnableWhenReference(enableWhenObj.q.value, node.data.linkId, node.data.text, enableWhenObj.answerX?.value);
            }
          }

          if (errorMsg) {
            err = this.createErrorObject(
              errorCode,
              `#${enableWhenObj.answerX.canonicalPathNotation}`,
              errorMsg,
              indexPath,
              [enableWhenObj.q.value, enableWhenObj.op.value, JSON.stringify(aValue)]
            );

            if (isSchemaFormValidation) {
              const i = enableWhenObj.answerX._errors?.findIndex((e) => e.code === errorCode);
              if (!(i >= 0)) { // Check if the error is already processed.
                if (enableWhenObj.answerX && typeof enableWhenObj.answerX.extendErrors === 'function') {
                        console.log('calling enableWhenObj.answerX.error');
                  enableWhenObj.answerX.extendErrors(err);
                }
              }
            }
          }
        }
      }

      if (err) {
        errors.push(err);
      }
    }

    if (!errors.length)
      errors = null;

    // Update validate status if there are errors or if 'isSchemaFormValidation' is true.
    if (displayError && (isSchemaFormValidation || errors))
      this.formService.updateValidationStatus(enableWhenObj.id, enableWhenObj.linkId,
                                              `enableWhen_${enableWhenObj.conditionKey}`,
                                              errors);
    return errors;
  }

  /**
   * Validates whether a tree node (and its descendants) can be safely deleted from the form.
   * Checks if any other node in the questionnaire references the node or its descendants in an enableWhen condition.
   * If such a dependency exists, returns an error blocking deletion; otherwise, returns null.
   * @param node - The tree node to check for deletion.
   * @returns Array of errors if deletion is blocked due to enableWhen references, or null if deletion is allowed.
   */
  validateItemDeletionForEnableWhenDependency(node: TreeNode): any[] | null {
    let errors: any[] = [];

    // Get the top-most root node for the current node
    const rootNode = this.formService.getRootNodeFromNode(node);
    // Recursively collects all linkIds from the given node and its descendant nodes.
    const linkIds = this.formService.getLinkIdsForNodeAndDescendants(node);
    // Check for Enable When dependency
    const dependencyLinkId = this.formService.hasEnableWhenReferenceToLinkIds(rootNode.data.__$treeNodeId, linkIds);

    if (dependencyLinkId) {
      const matchingNode = this.formService.getTreeNodeByLinkId(dependencyLinkId);

      const err = this.createErrorObj(
        'ITEM_DELETION_BLOCKED',
        `#enableWhen.0.question`,
        `This item cannot be deleted because it is referenced by an enableWhen condition in the item '${matchingNode.data.text}' (linkId: ${matchingNode.data.linkId}).`,
        '',
        [],
        false,
        null
      );
      errors.push(err);
    }
    return errors.length ? errors : null;
  }

  /**
   * Create a validation error and optionally attach it to a schema-form field if its code is not already present.
   *
   * @param code - Error code identifying the validation failure.
   * @param path - Path to the field in the form.
   * @param message - Error message to be displayed.
   * @param indexPath - Dot-separated tree index path locating the affected item, or an empty string when not applicable.
   * @param params - Array of parameters to be used in the error message.
   * @param isSchemaFormValidation - Whether to attach the error to the supplied schema-form field.
   * @param fieldProperty - Field receiving the error when schema-form validation is enabled; otherwise may be null.
   * @returns Error object containing the code, field path, message, item index path, and context parameters.
   */
  createErrorObj(code: string, path: string, message: string, indexPath: string, params: any[], isSchemaFormValidation: boolean, fieldProperty: FormProperty): any {
    const err: any = {};
    err.code = code;
    err.path = path;
    err.message = message;
    err.indexPath = indexPath;
    err.params = params;

    if (isSchemaFormValidation) {
      const i = fieldProperty._errors?.findIndex((e) => e.code === code);
      if(!(i >= 0)) { // Check if the error is already processed.
        fieldProperty.extendErrors(err);
      }
    }
    return err;
  }

  /**
   * Custom validator for the 'linkId' field.
   * @param validationObj - an object that contains field data for validation.
   * @param isSchemaFormValidation - indicates whether this is a specific schema form validation (true)
   *                                 or a validation for all items (false).
   * @returns Array of errors if validation fails, or null if it passes.  This returns an error in the following cases:
   *          1. (REQUIRED)          - linkId is empty.
   *          2. (PATTERN)           - linkId does not match the required pattern.
   *          3. (DUPLICATE_LINK_ID) - duplicate linkId.
   *          4. (MAX_LENGTH)        - linkId is longer than 255 characters.
   */
  validateLinkId(validationObj: any, isSchemaFormValidation = true): any[] | null {
    let errors: any[] = [];
    let hasDuplicateError = false;

    const node = this.formService.getTreeNodeById(validationObj.id);
    const indexPath = Util.getIndexPath(node).join('.');
    let err;

    if (!validationObj.value) {
      err = this.createErrorObject(
        'REQUIRED',
        `#${validationObj.canonicalPathNotation}`,
        `Link Id is required.`,
        indexPath,
        [{ 'linkId': validationObj.prevLinkId, 'id': validationObj.id, 'field': validationObj.canonicalPathNotation }]
      );
    } else {
      if (!ValidationService.LINKID_PATTERN.test(validationObj.value)) {
        err = this.createErrorObject(
          'PATTERN',
          `#${validationObj.canonicalPathNotation}`,
          `Spaces are not allowed at the beginning or end, and only a single space is allowed between words.`,
          indexPath,
          [{ 'linkId': validationObj.value, 'id': validationObj.id, 'field': validationObj.canonicalPathNotation }]
        );
      } else if (this.formService.treeNodeHasDuplicateLinkIdByLinkIdTracker(validationObj.value, validationObj.id)) {
        hasDuplicateError = true;

        const errorCode = 'DUPLICATE_LINK_ID';
        err = this.createErrorObject(
          'DUPLICATE_LINK_ID',
          `#${validationObj.canonicalPathNotation}`,
          `Entered linkId is already used.`,
          indexPath,
          [{ 'linkId': validationObj.value, 'id': validationObj.id, 'field': validationObj.canonicalPathNotation }]
        );
      } else if (validationObj.value.length > 255) {
        err = this.createErrorObject(
          'MAX_LENGTH',
          `#${validationObj.canonicalPathNotation}`,
          `LinkId cannot exceed 255 characters.`,
          indexPath,
          [{ 'linkId': validationObj.value, 'id': validationObj.id, 'field': validationObj.canonicalPathNotation }]
        );
      }
    }

    if (err) {
      errors.push(err);
    } else {
      errors = null;
    }

    // Update validate status if there are errors or if 'isSchemaFormValidation' is true.
    if (isSchemaFormValidation || errors)
      this.handleLinkIdValidationResult(hasDuplicateError, validationObj.prevLinkId, validationObj.id, validationObj.value, errors);

    return errors;
  };


}
