import {Injectable} from '@angular/core';
import fhir from 'fhir/r4';
import {isEqual} from 'lodash-es';
import {AttachmentUtil} from '../lib/attachment-util';
import {EXTENSION_URL_RENDERING_XHTML} from '../lib/constants/constants';

/**
 * Names of the fields whose string value can be a local reference '#id' to a contained
 * resource: Reference.reference and the fields of type canonical in FHIR R4 and R5. Choice fields
 * of type canonical, such as valueCanonical, are matched by isLocalReferenceField() instead.
 * Some of these names are plain strings or uris in other types (e.g. definition, system and
 * url), so a '#id' in those fields is treated as a reference too.
 */
const LOCAL_REFERENCE_FIELDS = new Set([
  'reference',
  'abnormalCodedValueSet', 'actor', 'answerValueSet', 'artifact', 'base', 'baseDefinition',
  'capabilities', 'codeMap', 'compartment', 'criticalCodedValueSet', 'definition',
  'derivedFrom', 'graph', 'implementationGuide', 'import', 'imports', 'inputProfile',
  'instantiates', 'library', 'measure', 'message', 'normalCodedValueSet',
  'observationRequirement', 'observationResultRequirement', 'otherMap', 'outputProfile', 'parent', 'partOf',
  'profile', 'questionnaire', 'replaces', 'resource', 'source', 'specimenRequirement',
  'subscriptionTopic', 'supplements', 'supportedProfile', 'system', 'target', 'targetProfile', 'testScript',
  'topic', 'transform', 'uri', 'url', 'validCodedValueSet', 'valueAlternatives', 'valueSet',
  'workflow'
]);

/**
 * Check whether a field's string value can be a local reference '#id' to a contained
 * resource. Other strings, such as an item's text or prefix, are not references even when
 * they look like '#id'.
 *
 * @param field - Field name.
 * @returns True for the fields in LOCAL_REFERENCE_FIELDS and the fields whose names end
 *   with 'Canonical', such as valueCanonical and instantiatesCanonical.
 */
function isLocalReferenceField(field: string): boolean {
  return LOCAL_REFERENCE_FIELDS.has(field) || field.endsWith('Canonical');
}

/**
 * Find known release differences in Binary metadata, including nested extensions.
 * Only the payload is converted during export. Leave the metadata intact so the
 * user can decide whether to export it to the requested release.
 *
 * @param binary - Binary in the editor's R5 representation.
 * @param target - Requested export release.
 * @returns Incompatible field paths and reasons, once per path across repeated elements.
 */
function getBinaryMetadataIssues(binary: fhir.Resource, target: 'STU3' | 'R4' | 'R5'): Map<string, string> {
  const issues = new Map<string, string>();
  const stu3 = target === 'STU3';
  const r5 = target === 'R5';

  /**
   * Inspect a metadata object and its children, skipping editor state and primitive values.
   * @param node - Current object or array.
   * @param field - Name of the field containing the object.
   * @param path - Path from the Binary, omitting array indices.
   */
  function visit(node: Record<string, any>, field: string, path: string): void {
    if(Array.isArray(node)) {
      node.forEach(item => visit(item, field, path));
      return;
    }
    if(!node || typeof node !== 'object') return;

    /**
     * Report fields unavailable in the target, including their primitive metadata.
     * @param names - Field names without the optional underscore prefix.
     */
    function unsupported(...names: string[]): void {
      for(const key of Object.keys(node)) {
        if(names.includes(key.replace(/^_/, ''))) issues.set(path + '.' + key, 'unsupported field');
      }
    }

    if(stu3) {
      if(field === 'meta' || field === 'valueMeta') unsupported('source');
      // Limit the type check to references. Identifier.type and Signature.type are valid in STU3.
      if(['securityContext', 'assigner', 'valueReference', 'authorReference', 'whoReference', 'onBehalfOfReference']
        .includes(field)) {
        unsupported('type');
      }
    }

    if(field === 'extension') {
      if(stu3) unsupported('valueCanonical', 'valueUrl', 'valueUuid', 'valueExpression', 'valueDosage');
      if(!r5) unsupported('valueInteger64', 'valueCodeableReference', 'valueRatioRange', 'valueAvailability', 'valueExtendedContactDetail');
    }
    else if(field === 'valueSignature') {
      if(stu3) {
        unsupported('who', 'onBehalfOf', 'data', 'sigFormat', 'targetFormat');
        if(!node.whoReference && !node.whoUri && !node._whoUri?.extension?.length) {
          issues.set(path + '.whoReference or whoUri', 'required');
        }
      }
      else {
        unsupported('whoUri', 'whoReference', 'onBehalfOfUri', 'onBehalfOfReference', 'blob', 'contentType');
        if(target === 'R4' && !node.who) issues.set(path + '.who', 'required');
      }
      if(!r5) {
        if(!node.type?.length) issues.set(path + '.type', 'required');
        if(!node.when && !node._when?.extension?.length) issues.set(path + '.when', 'required');
      }
    }
    else if(field === 'valueAttachment') {
      if(!r5) unsupported('duration', 'frames', 'height', 'pages', 'width');
      if(node.size != null && typeof node.size !== (r5 ? 'string' : 'number')) {
        issues.set(path + '.size', r5 ? 'expected integer64' : 'expected unsignedInt');
      }
    }
    else if(field === 'valueDosage' && !stu3 && node.maxDosePerPeriod != null) {
      if(Array.isArray(node.maxDosePerPeriod) !== r5) {
        issues.set(path + '.maxDosePerPeriod', r5 ? 'expected an array' : 'expected a single value');
      }
    }
    else if(field === 'valueExpression' && target === 'R4') {
      if(typeof node.name === 'string' && !ContainedResourceService.ID_PATTERN.test(node.name)) {
        issues.set(path + '.name', 'expected id');
      }
      if(!node.language && !node._language?.extension?.length) issues.set(path + '.language', 'required');
    }

    if(!r5 && node.comparator === 'ad') {
      issues.set(path + '.comparator', 'code outside the quantity-comparator value set');
    }
    if(!r5 && field === 'repeat' && Array.isArray(node.when)) {
      const modernTiming = stu3 && node.when.some(code =>
        typeof code === 'string' && /^(NOON|(MORN|AFT|EVE)\.(early|late))$/.test(code));
      if(node.when.includes('IMD') || modernTiming) {
        issues.set(path + '.when', 'code outside the event-timing value set');
      }
    }

    for(const [key, child] of Object.entries(node)) {
      if(!key.startsWith('__$') && child && typeof child === 'object') {
        visit(child, key, path ? path + '.' + key : key);
      }
    }
  }

  visit(binary, 'Binary', '');
  return issues;
}

export type ContainedResourceFHIRVersion = 'STU3' | 'R4' | 'R4B' | 'R5' | 'R6';
export type ContainedResourceVersionConfidence = 'authoritative' | 'inferred' | 'ambiguous' | 'unknown';

export interface ContainedResourceVersionInfo {
  version: ContainedResourceFHIRVersion | null;
  confidence: ContainedResourceVersionConfidence;
  source: 'content-type' | 'meta.profile' | 'questionnaire' | 'fhir-server' | 'editor' | 'unknown';
  details?: string;
}

export interface ContainedResourceVersionRecord {
  resourceType: string;
  id?: string;
  info: ContainedResourceVersionInfo;
}

export interface ContainedResourceCompatibilityIssue extends ContainedResourceVersionRecord {
  targetVersion: ContainedResourceFHIRVersion;
  kind: 'mismatch' | 'unknown';
}

export interface PreparedContainedResource {
  resource: fhir.Resource;
  versionInfo: ContainedResourceVersionInfo;
  removedMetadata: string[];
  generatedId: boolean;
}

type AnnotatedResource = fhir.Resource & {
  __$fhirVersionInfo?: ContainedResourceVersionInfo;
  [key: string]: any;
};

/**
 * Thrown when an imported resource's id is already used by a contained resource,
 * so the caller can offer to replace that resource instead of adding a new one.
 */
export class DuplicateContainedResourceIdError extends Error {
  /**
   * @param resourceId - Id shared by the imported and the existing resource.
   * @param existingIndex - Index of the existing resource in Questionnaire.contained.
   */
  constructor(readonly resourceId: string, readonly existingIndex: number) {
    super(`A contained resource with id "${resourceId}" already exists.`);
    this.name = 'DuplicateContainedResourceIdError';
  }
}

/**
 * Handles validation, FHIR-version provenance, and output compatibility checks for contained resources.
 */
@Injectable({providedIn: 'root'})
export class ContainedResourceService {
  static readonly VERSION_INFO_FIELD = '__$fhirVersionInfo';

  /**
   * Largest file, in bytes, that can be added as a contained Binary. Its base64 data is a
   * third larger, and the whole form is copied and serialized on each autosave, export, and
   * update sent to the parent window, so larger files would make the editor less responsive.
   */
  static readonly MAX_BINARY_FILE_SIZE = 10 * 1024 * 1024;

  /**
   * Valid FHIR resource id.
   */
  static readonly ID_PATTERN = /^[A-Za-z0-9\-.]{1,64}$/;

  private readonly versionByToken: Record<string, ContainedResourceFHIRVersion> = {
    '3.0': 'STU3',
    '3.0.1': 'STU3',
    '3.0.2': 'STU3',
    '4.0': 'R4',
    '4.0.0': 'R4',
    '4.0.1': 'R4',
    '4.3': 'R4B',
    '4.3.0': 'R4B',
    '5.0': 'R5',
    '5.0.0': 'R5',
    '6.0': 'R6',
    '6.0.0': 'R6'
  };

  /**
   * Parse and prepare a single JSON FHIR resource for insertion into Questionnaire.contained.
   * The content of an STU3 Binary is moved to Binary.data, the field of the internal R5 model.
   *
   * @param input - JSON file contents or a parsed FHIR resource.
   * @param existingResources - Resources already present in Questionnaire.contained.
   * @param contentType - Browser-provided file MIME type, when available.
   * @param serverVersion - Known version of the source FHIR server, when applicable.
   * @returns Prepared resource, version information, and normalization details.
   * @throws DuplicateContainedResourceIdError when an existing resource already uses the id.
   * @throws Error when the input is not a usable single FHIR resource.
   */
  prepareImportedResource(
    input: string | fhir.Resource,
    existingResources: fhir.Resource[] = [],
    contentType = '',
    serverVersion?: string
  ): PreparedContainedResource {
    let resource: AnnotatedResource;
    try {
      resource = typeof input === 'string'
        ? JSON.parse(input)
        : JSON.parse(JSON.stringify(input));
    }
    catch (_error) {
      throw new Error('The selected file is not valid JSON.');
    }

    if(!resource || Array.isArray(resource) || typeof resource !== 'object') {
      throw new Error('The selected file must contain one FHIR resource JSON object.');
    }
    if(typeof resource.resourceType !== 'string' || !/^[A-Z][A-Za-z0-9]{0,63}$/.test(resource.resourceType.trim())) {
      throw new Error('The selected JSON does not have a valid resourceType.');
    }
    (resource as any).resourceType = resource.resourceType.trim();
    if(Array.isArray(resource.contained) && resource.contained.length) {
      throw new Error('A contained resource cannot contain nested resources.');
    }
    this.moveBinaryContent(resource, 'R5');

    // Generate an id only when it is absent. Explicitly supplied values, including
    // falsy ones such as "", 0, false, and null, must be validated, not replaced.
    const generatedId = resource.id === undefined;
    if(generatedId) {
      resource.id = this.generateResourceId(resource.resourceType, existingResources);
    }
    // RegExp.test() coerces non-strings (e.g. 123 to "123"), so check the type first.
    if(typeof resource.id !== 'string') {
      throw new Error(`The resource id ${JSON.stringify(resource.id)} must be a JSON string.`);
    }
    if(!ContainedResourceService.ID_PATTERN.test(resource.id)) {
      throw new Error(`The resource id "${resource.id}" is not a valid FHIR id.`);
    }
    const existingIndex = existingResources.findIndex((existing) => existing?.id === resource.id);
    if(existingIndex >= 0) {
      throw new DuplicateContainedResourceIdError(resource.id, existingIndex);
    }

    const normalizedServerVersion = this.normalizeVersion(serverVersion);
    const versionInfo: ContainedResourceVersionInfo = normalizedServerVersion
      ? {
        version: normalizedServerVersion,
        confidence: 'authoritative',
        source: 'fhir-server'
      }
      : this.detectVersion(resource, contentType);
    const removedMetadata = this.removeProhibitedContainedMetadata(resource);
    this.setVersionInfo(resource, versionInfo);
    return {resource, versionInfo, removedMetadata, generatedId};
  }

  /**
   * Create a contained Binary resource from a local file, such as an image, audio or video.
   * The id is derived from the file name and made unique among the existing resources.
   *
   * @param file - File selected by the user.
   * @param getContainedResources - Read the current resources after the file read completes.
   * @returns Binary resource with base64 data, marked as an internal R5 resource.
   * @throws Error when the file is empty or larger than MAX_BINARY_FILE_SIZE.
   */
  async createBinaryResource(file: File, getContainedResources: () => fhir.Resource[] = () => []): Promise<fhir.Binary> {
    if(!file.size) {
      throw new Error(`The file "${file.name}" is empty.`);
    }
    if(file.size > ContainedResourceService.MAX_BINARY_FILE_SIZE) {
      throw new Error(
        `The file "${file.name}" is larger than ` +
        `${AttachmentUtil.formatByteSize(ContainedResourceService.MAX_BINARY_FILE_SIZE)}, ` +
        'the largest size that can be added as a contained resource.'
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const stem = file.name.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9\-.]+/g, '-').slice(0, 55) || 'Binary';
    const resource: fhir.Binary = {
      resourceType: 'Binary',
      id: this.generateUniqueId(stem, getContainedResources(), false),
      contentType: file.type || 'application/octet-stream',
      data: AttachmentUtil.bytesToBase64(bytes)
    };
    this.annotateEditorResource(resource);
    return resource;
  }

  /**
   * Convert the contained Binary resources of a Questionnaire to the content field of a
   * FHIR version: Binary.content in STU3, Binary.data in R4 and later. Other resources are
   * not changed. Neither the Questionnaire nor its resources are modified; changed Binary
   * resources are copied into a copy of the Questionnaire.
   *
   * @param questionnaire - Questionnaire whose contained resources are converted.
   * @param targetVersion - FHIR version of the output, such as STU3 or R5. Other values,
   *   such as LHC-Forms, leave the Questionnaire unchanged.
   * @returns The Questionnaire, or a shallow copy with converted Binary resources.
   */
  convertContainedBinaries<T extends {contained?: fhir.Resource[]}>(questionnaire: T, targetVersion: string): T {
    const contained = questionnaire?.contained;
    if(!Array.isArray(contained) || !this.normalizeVersion(targetVersion)) {
      return questionnaire;
    }
    let changed = false;
    const converted = contained.map((resource) => {
      if(resource?.resourceType !== 'Binary') {
        return resource;
      }
      const copy = {...resource};
      if(this.moveBinaryContent(copy, targetVersion)) {
        changed = true;
        return copy;
      }
      return resource;
    });
    return changed ? {...questionnaire, contained: converted} : questionnaire;
  }

  /**
   * Move a Binary's content between the STU3 field (content) and the R4 and later field
   * (data), with its primitive element (_content or _data). A Binary that already uses the
   * target field is not changed, except that the other field is removed when it has the
   * same value. A Binary with different values in both fields is not changed; see
   * getConflictingBinaryContentWarning().
   *
   * @param resource - Resource to change in place.
   * @param targetVersion - FHIR version whose field is used.
   * @returns True when the resource was changed.
   */
  private moveBinaryContent(resource: Record<string, any>, targetVersion: string): boolean {
    const version = this.normalizeVersion(targetVersion);
    if(resource?.resourceType !== 'Binary' || !version) {
      return false;
    }
    const [from, to] = version === 'STU3' ? ['data', 'content'] : ['content', 'data'];
    if(!this.hasBinaryField(resource, from)) {
      return false;
    }
    if(this.hasBinaryField(resource, to)) {
      if(this.hasConflictingBinaryContent(resource)) {
        return false;
      }
      delete resource[from];
      delete resource[`_${from}`];
      return true;
    }
    [from, `_${from}`].forEach((field) => {
      if(resource[field] !== undefined) {
        resource[field === from ? to : `_${to}`] = resource[field];
        delete resource[field];
      }
    });
    return true;
  }

  /**
   * Check whether a Binary has a content field or its primitive element.
   *
   * @param resource - Binary resource.
   * @param field - "content" (STU3) or "data" (R4 and later).
   * @returns True when the field or its primitive element (with a "_" prefix) is present.
   */
  private hasBinaryField(resource: Record<string, any>, field: string): boolean {
    return resource[field] !== undefined || resource[`_${field}`] !== undefined;
  }

  /**
   * Check whether a Binary has both the STU3 content field and the R4 and later data field
   * with different values. The fields, including their primitive elements, cannot be
   * converted to one FHIR version without losing one of the values, so such a Binary keeps
   * both fields in every output, which is not valid FHIR. The Binary dialog previews data.
   *
   * @param resource - Resource to check.
   * @returns True for a Binary whose content and data fields differ.
   */
  hasConflictingBinaryContent(resource: fhir.Resource | Record<string, any> | null | undefined): boolean {
    const binary = resource as Record<string, any>;
    if(binary?.resourceType !== 'Binary' ||
      !this.hasBinaryField(binary, 'content') || !this.hasBinaryField(binary, 'data')) {
      return false;
    }
    if(!isEqual(binary._content, binary._data)) {
      return true;
    }
    if(binary.content === binary.data) {
      return false;
    }
    if(typeof binary.content !== 'string' || typeof binary.data !== 'string') {
      return true;
    }
    const data = binary.data.replace(/\s/g, '');
    return data !== binary.content.replace(/\s/g, '') || !AttachmentUtil.isValidBase64(data);
  }

  /**
   * Warn about conflicting payloads, missing STU3 content and known metadata differences
   * between releases. This check does not validate arbitrary extension datatypes or codes.
   * @param resources - Contained resources in the internal R5 model.
   * @param version - Requested export version.
   * @param includeMissingContent - Include the missing-content warning for STU3. Host delivery
   *   handles missing content as a conversion error separately.
   * @returns HTML warning fragments, or an empty string when there are no issues.
   */
  getBinaryCompatibilityWarning(resources: fhir.Resource[] | null | undefined, version: string, includeMissingContent = true): string {
    const conflicts = this.getConflictingBinaryContentWarning(resources);
    const target = this.normalizeVersion(version);
    if(target !== 'STU3' && target !== 'R4' && target !== 'R5') return conflicts;

    const issues: string[] = [];
    for(const binary of Array.isArray(resources) ? resources : []) {
      if(binary?.resourceType !== 'Binary') continue;
      const paths = getBinaryMetadataIssues(binary, target);
      if(paths.size) {
        const id = binary.id ? ' #' + this.escapeHtml(binary.id) : '';
        const names = Array.from(paths, ([field, reason]) => '<code>' + this.escapeHtml(field) + '</code> (' + reason + ')');
        issues.push('<li>Binary' + id + ': ' + names.join(', ') + '</li>');
      }
    }
    const unsupported = issues.length ? 'These contained Binary fields are incompatible with FHIR ' + target + '. ' +
      'The output keeps these fields, so the receiver may reject it.<ul>' +
      issues.join('') + '</ul>' : '';
    const missingContent = target === 'STU3' && includeMissingContent ? this.getMissingStu3BinaryContentWarning(resources) : '';
    return [conflicts, missingContent, unsupported].filter(Boolean).join('<hr>');
  }

  /**
   * Identify contained Binaries that cannot provide the required STU3 content element.
   * @param resources - Contained resources before STU3 conversion.
   * @returns HTML warning, or an empty string if every Binary has content.
   */
  getMissingStu3BinaryContentWarning(resources: fhir.Resource[] | null | undefined): string {
    const missingContent = (Array.isArray(resources) ? resources : []).filter((resource) => {
      if(resource?.resourceType !== 'Binary') {
        return false;
      }
      const {content, _content, data, _data} = resource as fhir.Binary & {
        content?: string, _content?: fhir.Element
      };
      return ![content, data].some((value) => typeof value === 'string' && value.trim()) &&
        ![_content, _data].some((element) => Array.isArray(element?.extension) && element.extension.length > 0);
    });
    if(!missingContent.length) {
      return '';
    }
    const list = missingContent.map((resource) =>
      `<li>Binary${resource.id ? ` #${this.escapeHtml(String(resource.id))}` : ''}</li>`
    ).join('');
    return 'FHIR STU3 requires <code>Binary.content</code>. These contained Binaries have no content:' +
      `<ul>${list}</ul><p>Replace the file for each Binary to provide its content.</p>`;
  }

  /**
   * Build an HTML warning about contained Binaries with different values in their STU3
   * content and their R4 and later data fields. See hasConflictingBinaryContent().
   *
   * @param resources - Contained resources to check.
   * @returns Warning HTML, or an empty string when no Binary has conflicting fields.
   */
  getConflictingBinaryContentWarning(resources: fhir.Resource[] | null | undefined): string {
    const conflicts = (Array.isArray(resources) ? resources : [])
      .filter((resource) => this.hasConflictingBinaryContent(resource));
    if(!conflicts.length) {
      return '';
    }
    const list = conflicts.map((resource) =>
      `<li>Binary${resource.id ? ` #${this.escapeHtml(String(resource.id))}` : ''}</li>`
    ).join('');
    return 'These contained Binary resources have different values in both <code>data</code> (R4 and R5) ' +
      'and <code>content</code> (STU3):' +
      `<ul>${list}</ul>` +
      '<p>Both fields are kept in the output of every FHIR version, which is not valid FHIR. ' +
      'The Binary preview uses <code>data</code>. To keep one value, open the Binary in the Contained ' +
      'resources table and use Replace to select its file.</p>';
  }

  /**
   * Detect a resource's FHIR version from MIME metadata or a version-specific core profile.
   *
   * @param resource - FHIR resource to inspect.
   * @param contentType - Optional MIME content type associated with the resource.
   * @param fallbackVersion - Known version of the containing Questionnaire.
   * @returns Structured detection result; unknown when the evidence is insufficient or conflicting.
   */
  detectVersion(
    resource: fhir.Resource,
    contentType = '',
    fallbackVersion?: string
  ): ContainedResourceVersionInfo {
    const contentTypeVersion = this.detectVersionFromContentType(contentType);
    const profileVersions = this.detectVersionsFromProfiles((resource as fhir.DomainResource)?.meta?.profile || []);
    const evidence = new Set<ContainedResourceFHIRVersion>();
    if(contentTypeVersion) {
      evidence.add(contentTypeVersion);
    }
    profileVersions.forEach((version) => evidence.add(version));

    if(evidence.size > 1) {
      return {
        version: null,
        confidence: 'ambiguous',
        source: 'unknown',
        details: `Conflicting version evidence: ${Array.from(evidence).join(', ')}`
      };
    }
    if(contentTypeVersion) {
      return {version: contentTypeVersion, confidence: 'authoritative', source: 'content-type'};
    }
    if(profileVersions.length === 1) {
      return {version: profileVersions[0], confidence: 'inferred', source: 'meta.profile'};
    }

    const normalizedFallback = this.normalizeVersion(fallbackVersion);
    if(normalizedFallback) {
      return {version: normalizedFallback, confidence: 'inferred', source: 'questionnaire'};
    }
    return {version: null, confidence: 'unknown', source: 'unknown'};
  }

  /**
   * Annotate contained resources that do not already have provenance information.
   *
   * @param questionnaire - Questionnaire whose contained resources should be annotated.
   * @param questionnaireVersion - FHIR version detected before conversion to internal R5.
   */
  annotateContainedResources(questionnaire: fhir.Questionnaire, questionnaireVersion?: string): void {
    questionnaire?.contained?.forEach((resource) => {
      if(!this.getVersionInfo(resource)) {
        this.setVersionInfo(resource, this.detectVersion(resource, '', questionnaireVersion));
      }
    });
  }

  /**
   * Mark a resource created by Form Builder as an internal R5 resource.
   *
   * @param resource - Newly created resource.
   */
  annotateEditorResource(resource: fhir.Resource): void {
    this.setVersionInfo(resource, {version: 'R5', confidence: 'authoritative', source: 'editor'});
  }

  /**
   * Read internal version provenance from a resource.
   *
   * @param resource - Resource to inspect.
   * @returns Stored version information, if present.
   */
  getVersionInfo(resource: fhir.Resource): ContainedResourceVersionInfo | null {
    return (resource as AnnotatedResource)?.[ContainedResourceService.VERSION_INFO_FIELD] || null;
  }

  /**
   * Collect serializable version records in contained-array order.
   *
   * @param questionnaire - Questionnaire containing annotated resources.
   * @returns Version records for all contained resources.
   */
  getVersionRecords(questionnaire: fhir.Questionnaire): ContainedResourceVersionRecord[] {
    return (questionnaire?.contained || []).map((resource) => ({
      resourceType: resource.resourceType,
      id: resource.id,
      info: this.getVersionInfo(resource) || this.detectVersion(resource)
    }));
  }

  /**
   * Restore version records onto contained resources after loading clean autosave data.
   *
   * @param questionnaire - Questionnaire restored from autosave.
   * @param records - Previously stored records in contained-array order.
   */
  applyVersionRecords(questionnaire: fhir.Questionnaire, records: ContainedResourceVersionRecord[]): void {
    (questionnaire?.contained || []).forEach((resource, index) => {
      const record = records?.[index];
      if(record && record.resourceType === resource.resourceType && record.id === resource.id) {
        this.setVersionInfo(resource, record.info);
      }
    });
  }

  /**
   * Find contained-resource version issues for a target FHIR output version.
   * ValueSets and Binaries are skipped: the answer-list ValueSets that Form Builder creates
   * and edits have the same structure in STU3, R4, and R5, and Binaries are converted to the
   * output version (see convertContainedBinaries()), so a warning would not be actionable.
   * Binary field incompatibilities are reported by getBinaryCompatibilityWarning().
   *
   * @param records - Contained-resource version records.
   * @param targetVersion - Preview or export FHIR version.
   * @returns Mismatches and resources whose source version is unknown, excluding ValueSets
   *   and Binaries.
   */
  getCompatibilityIssues(
    records: ContainedResourceVersionRecord[],
    targetVersion: string
  ): ContainedResourceCompatibilityIssue[] {
    const normalizedTarget = this.normalizeVersion(targetVersion);
    if(!normalizedTarget) {
      return [];
    }
    return (records || []).reduce<ContainedResourceCompatibilityIssue[]>((issues, record) => {
      if(record.resourceType === 'ValueSet' || record.resourceType === 'Binary') {
        return issues;
      }
      if(!record.info?.version) {
        issues.push({...record, targetVersion: normalizedTarget, kind: 'unknown'});
      }
      else if(record.info.version !== normalizedTarget) {
        issues.push({...record, targetVersion: normalizedTarget, kind: 'mismatch'});
      }
      return issues;
    }, []);
  }

  /**
   * Build an HTML warning suitable for the existing message and preview dialogs.
   *
   * @param records - Contained-resource version records.
   * @param targetVersion - Preview or export FHIR version.
   * @returns Warning HTML, or an empty string when all versions match.
   */
  getCompatibilityWarning(records: ContainedResourceVersionRecord[], targetVersion: string): string {
    const issues = this.getCompatibilityIssues(records, targetVersion);
    if(!issues.length) {
      return '';
    }
    const list = issues.map((issue) => {
      const identity = `${this.escapeHtml(issue.resourceType)}${issue.id ? ` #${this.escapeHtml(issue.id)}` : ''}`;
      return `<li>${identity} ${this.describeVersionSource(issue.info)}.</li>`;
    }).join('');
    return `Some contained resources may not be compatible with the FHIR ${this.escapeHtml(targetVersion)} output:`
      + `<ul>${list}</ul><p>Contained resources are preserved without automatic version conversion.</p>`;
  }

  /**
   * Convert external version labels into the labels used by contained-resource checks.
   *
   * @param version - External version label or semantic version.
   * @returns Normalized version label, or null when unsupported.
   */
  normalizeVersion(version?: string): ContainedResourceFHIRVersion | null {
    if(!version) {
      return null;
    }
    const upper = version.toUpperCase();
    if(upper === 'R3' || upper === 'STU3') {
      return 'STU3';
    }
    if(upper === 'R4' || upper === 'R4B' || upper === 'R5' || upper === 'R6') {
      return upper as ContainedResourceFHIRVersion;
    }
    return this.versionByToken[version] || null;
  }

  /**
   * Describe where a contained resource's recorded FHIR version came from.
   *
   * @param info - Recorded version information.
   * @returns Sentence fragment that follows the resource identity in a warning.
   */
  private describeVersionSource(info: ContainedResourceVersionInfo): string {
    if(!info?.version) {
      return 'has an unknown FHIR version';
    }
    return info.source === 'editor'
      ? `was created in Form Builder as FHIR ${info.version}`
      : `was imported as FHIR ${info.version}`;
  }

  /**
   * Set internal-only version provenance on a resource.
   *
   * @param resource - Resource to annotate.
   * @param info - Version information to store.
   */
  private setVersionInfo(resource: fhir.Resource, info: ContainedResourceVersionInfo): void {
    (resource as AnnotatedResource)[ContainedResourceService.VERSION_INFO_FIELD] = info;
  }

  /**
   * Detect a FHIR version parameter from a MIME content type.
   *
   * @param contentType - MIME content type to parse.
   * @returns Normalized FHIR version, or null when no supported parameter is present.
   */
  private detectVersionFromContentType(contentType: string): ContainedResourceFHIRVersion | null {
    const token = /(?:^|;)\s*fhirVersion\s*=\s*"?([^;"\s]+)/i.exec(contentType)?.[1];
    return this.normalizeVersion(token);
  }

  /**
   * Detect version-specific HL7 core profile URLs.
   *
   * @param profiles - Resource meta.profile canonical URLs.
   * @returns Unique FHIR versions identified by the profiles.
   */
  private detectVersionsFromProfiles(profiles: string[]): ContainedResourceFHIRVersion[] {
    return Array.from(new Set((profiles || []).flatMap((profile) => {
      const token = /^https?:\/\/(?:www\.)?hl7\.org\/fhir\/(3\.0(?:\.\d+)?|4\.0(?:\.\d+)?|4\.3(?:\.\d+)?|5\.0(?:\.\d+)?|6\.0(?:\.\d+)?)\/StructureDefinition\//i.exec(profile)?.[1];
      const version = this.normalizeVersion(token);
      return version ? [version] : [];
    })));
  }

  /**
   * Generate a unique, valid FHIR id for an imported resource.
   *
   * @param resourceType - Imported resource type used as the id stem.
   * @param existingResources - Existing contained resources whose ids must not collide.
   * @returns Generated FHIR id.
   */
  private generateResourceId(resourceType: string, existingResources: fhir.Resource[]): string {
    const stem = resourceType.replace(/[^A-Za-z0-9\-.]/g, '-').slice(0, 55) || 'resource';
    return this.generateUniqueId(stem, existingResources, true);
  }

  /**
   * Generate an id from a stem that no existing resource uses, by appending "-1", "-2", etc.
   *
   * @param stem - Valid FHIR id of at most 55 characters, leaving room for the suffix.
   * @param existingResources - Existing contained resources whose ids must not collide.
   * @param alwaysSuffix - Append a suffix even when the stem itself is unused.
   * @returns Generated FHIR id.
   */
  private generateUniqueId(stem: string, existingResources: fhir.Resource[], alwaysSuffix: boolean): string {
    const ids = new Set(existingResources.map((resource) => resource?.id).filter(Boolean));
    if(!alwaysSuffix && !ids.has(stem)) {
      return stem;
    }
    let suffix = alwaysSuffix ? 1 : 2;
    let candidate = `${stem}-${suffix}`;
    while(ids.has(candidate)) {
      suffix++;
      candidate = `${stem}-${suffix}`;
    }
    return candidate;
  }

  /**
   * Remove metadata prohibited on a contained resource and report the affected paths.
   *
   * @param resource - Imported resource to normalize.
   * @returns Paths removed from the resource.
   */
  private removeProhibitedContainedMetadata(resource: AnnotatedResource): string[] {
    const removed: string[] = [];
    ['versionId', 'lastUpdated', 'security'].forEach((field) => {
      if(resource.meta?.[field] !== undefined) {
        delete resource.meta[field];
        removed.push(`meta.${field}`);
      }
    });
    if(resource.meta && !Object.keys(resource.meta).length) {
      delete resource.meta;
    }
    return removed;
  }

  /**
   * Validate an edited contained resource id.
   *
   * @param id - Edited id.
   * @param existingResources - Current contained resources.
   * @param ownIndex - Index of the edited resource in existingResources, which is skipped
   *   in the uniqueness check, or -1 for a new resource.
   * @returns Error message, or '' when the id is valid.
   */
  getResourceIdError(id: string, existingResources: fhir.Resource[] = [], ownIndex = -1): string {
    if(!id) {
      return 'Id is required.';
    }
    if(!ContainedResourceService.ID_PATTERN.test(id)) {
      return 'Id must be 1 to 64 characters, using only letters, digits, "-" and ".".';
    }
    if(existingResources.some((resource, index) => index !== ownIndex && resource?.id === id)) {
      return 'Id must be unique.';
    }
    return '';
  }

  /**
   * Find a local reference to a contained resource anywhere in a Questionnaire, including
   * its items and its contained resources. A local reference is a string value '#id'
   * in a reference or canonical field (see isLocalReferenceField()), such as
   * Reference.reference or answerValueSet, or a decoded src or href attribute value '#id' in XHTML, i.e.
   * in a rendering-xhtml extension or a Narrative div, such as an image of a contained Binary.
   * Form builder fields, whose names start with '__$', are skipped, except for help text
   * (__$helpText), which is exported as a child display item.
   *
   * @param questionnaire - Questionnaire to search, with its items.
   * @param resourceId - Contained resource id.
   * @param skipOwnResource - Whether to skip the contained resource with the id, e.g. when it is
   *   deleted, which also removes the references in it. Pass false when its id is changed, since
   *   the references in it would no longer resolve.
   * @returns FHIRPath-like location of the first reference found, e.g.
   *   "Questionnaire.item.where(linkId='q1').answerValueSet", or '' when there is none.
   */
  findLocalReferencePath(questionnaire: fhir.Questionnaire | undefined, resourceId: string | undefined,
                         skipOwnResource = true): string {
    if(!resourceId || !questionnaire) {
      return '';
    }
    const reference = `#${resourceId}`;

    /**
     * Quote a string as a FHIRPath string literal.
     *
     * @param value - String to quote.
     * @returns Quoted and escaped string.
     */
    const quote = (value: string): string => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

    /**
     * Get the path of an array element: an extension by its url, an item by its linkId,
     * a contained resource by its id, or another element by its index.
     *
     * @param arrayPath - Path of the array.
     * @param element - Array element.
     * @param index - Index of the element.
     * @returns Path of the element.
     */
    const getElementPath = (arrayPath: string, element: any, index: number): string => {
      if(/\.(modifierExtension|extension)$/.test(arrayPath) && typeof element?.url === 'string') {
        return `${arrayPath}(${quote(element.url)})`;
      }
      if(typeof element?.linkId === 'string') {
        return `${arrayPath}.where(linkId=${quote(element.linkId)})`;
      }
      if(typeof element?.resourceType === 'string' && typeof element?.id === 'string') {
        return `${arrayPath}.where(id=${quote(element.id)})`;
      }
      return `${arrayPath}[${index}]`;
    };

    /**
     * Search a node and its descendants for the reference.
     *
     * @param node - JSON value to search.
     * @param path - Path of the node.
     * @param field - Name of the field holding the node; array elements use the array's
     *   field name. Only strings in reference fields (see isLocalReferenceField()) are
     *   compared with the reference.
     * @param xhtml - Whether a string node is XHTML, whose src and href attributes are
     *   searched for the reference.
     * @returns Path of the first reference found, or ''.
     */
    const search = (node: unknown, path: string, field: string, xhtml = false): string => {
      if(typeof node === 'string') {
        if(xhtml) {
          return this.hasXhtmlReference(node, reference) ? path : '';
        }
        return node === reference && isLocalReferenceField(field) ? path : '';
      }
      if(Array.isArray(node)) {
        for(let index = 0; index < node.length; index++) {
          const element = node[index];
          if(skipOwnResource && path === 'Questionnaire.contained' && element?.id === resourceId) {
            continue;
          }
          const found = search(element, getElementPath(path, element, index), field);
          if(found) {
            return found;
          }
        }
        return '';
      }
      if(node && typeof node === 'object') {
        const isXhtmlExtension = (node as fhir.Extension).url === EXTENSION_URL_RENDERING_XHTML;
        for(const [key, value] of Object.entries(node)) {
          let found = '';
          if(key === '__$helpText') {
            found = search(value, getElementPath(`${path}.item`, value, 0), 'item');
          }
          else if(!key.startsWith('__$')) {
            const isXhtml = (isXhtmlExtension && key === 'valueString') || key === 'div';
            found = search(value, `${path}.${key}`, key, isXhtml);
          }
          if(found) {
            return found;
          }
        }
      }
      return '';
    };

    return search(questionnaire, 'Questionnaire', '');
  }

  /**
   * Check whether XHTML has a src or href attribute whose decoded value is the reference.
   * The markup is parsed into a detached document, which neither runs scripts nor loads
   * resources, so character references such as '&#35;' are decoded and text content that
   * merely looks like an attribute is ignored.
   *
   * @param xhtml - XHTML markup, e.g. a rendering-xhtml extension value or a Narrative div.
   * @param reference - Local reference to look for, e.g. '#logo'.
   * @returns True when an element's src or href attribute, ignoring surrounding whitespace,
   *   equals the reference.
   */
  private hasXhtmlReference(xhtml: string, reference: string): boolean {
    const doc = new DOMParser().parseFromString(xhtml, 'text/html');
    return Array.from(doc.querySelectorAll('[src], [href]')).some((element) =>
      ['src', 'href'].some((name) => element.getAttribute(name)?.trim() === reference)
    );
  }

  /**
   * Escape imported strings before placing them in a message dialog, which renders
   * its message as HTML.
   *
   * @param value - Untrusted string to escape.
   * @returns HTML-safe string.
   */
  escapeHtml(value: string): string {
    return String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }
}
