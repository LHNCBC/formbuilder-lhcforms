import { TestBed } from '@angular/core/testing';
import fhir from 'fhir/r4';
import {
  ArrayProperty,
  DefaultLogService,
  FormPropertyFactory,
  ISchema,
  JEXLExpressionCompilerFactory,
  PropertyBindingRegistry,
  PropertyGroup,
  ValidatorRegistry,
  ZSchemaValidatorFactory
} from '@lhncbc/ngx-schema-form';

import { ExtensionsService } from './extensions.service';
import { SchemaService } from './schema.service';
import {
  EXTENSION_URL_ANSWER_EXPRESSION,
  EXTENSION_URL_CALCULATED_EXPRESSION,
  EXTENSION_URL_CHOICE_ORIENTATION,
  EXTENSION_URL_COLUMN_COUNT,
  EXTENSION_URL_COLUMN_COUNT_LEGACY,
  EXTENSION_URL_CUSTOM_VARIABLE_TYPE,
  EXTENSION_URL_ENABLEWHEN_EXPRESSION,
  EXTENSION_URL_ENTRY_FORMAT,
  EXTENSION_URL_INITIAL_EXPRESSION,
  EXTENSION_URL_ITEM_CONTROL,
  EXTENSION_URL_MAX_OCCURS,
  EXTENSION_URL_MAX_SIZE,
  EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIME_TYPE,
  EXTENSION_URL_MIN_LENGTH,
  EXTENSION_URL_MIN_OCCURS,
  EXTENSION_URL_MIN_VALUE,
  EXTENSION_URL_QUESTIONNAIRE_HIDDEN,
  EXTENSION_URL_QUESTIONNAIRE_UNIT,
  EXTENSION_URL_QUESTIONNAIRE_UNIT_OPTION,
  EXTENSION_URL_REGEX,
  EXTENSION_URL_TEMPLATE_EXTRACT,
  EXTENSION_URL_VARIABLE,
  PREFERRED_TERMINOLOGY_SERVER_URI
} from '../lib/constants/constants';
import {
  ObservationLinkPeriodComponent
} from '../lib/widgets/observation-link-period/observation-link-period.component';
import {
  ObservationExtractComponent
} from '../lib/widgets/observation-extract/observation-extract.component';

type TestEditorScope = 'form' | 'item';

interface DedicatedExtensionMessageExpectation {
  urls: ReadonlyArray<string>;
  fieldReference: string;
  itemFieldReference?: string;
  formLocation?: string;
  itemLocation?: string;
  registered?: boolean;
}

const itemLocation = ' on a questionnaire item';
const advancedItemLocation = ' under a questionnaire item’s Advanced fields';

/**
 * Expected user-facing guidance, kept independent of the production registry so
 * adding a managed URL requires explicitly choosing and testing its exact UI label.
 */
const dedicatedExtensionMessageExpectations: ReadonlyArray<DedicatedExtensionMessageExpectation> = [
  {
    urls: [EXTENSION_URL_TEMPLATE_EXTRACT],
    fieldReference: 'the dedicated “Template-based extraction” field'
  },
  {
    urls: [EXTENSION_URL_ENTRY_FORMAT],
    fieldReference: 'the dedicated “Entry format” field',
    formLocation: itemLocation
  },
  {
    urls: [EXTENSION_URL_VARIABLE],
    fieldReference: 'the dedicated “Variables” field',
    itemFieldReference: 'the dedicated “Item variables” field'
  },
  {
    urls: [EXTENSION_URL_CUSTOM_VARIABLE_TYPE],
    fieldReference: 'the dedicated “Variable Type” field',
    formLocation: ' in the “Create/edit variables” dialog opened from the “Variables” section',
    itemLocation: ' in the “Create/edit variables” dialog opened from the “Item variables” section'
  },
  {
    urls: [EXTENSION_URL_INITIAL_EXPRESSION, EXTENSION_URL_CALCULATED_EXPRESSION],
    fieldReference: 'the dedicated “Value method” field',
    formLocation: itemLocation
  },
  {
    urls: [EXTENSION_URL_ANSWER_EXPRESSION],
    fieldReference: 'the dedicated “Answer list source” field',
    formLocation: itemLocation
  },
  {
    urls: [EXTENSION_URL_ENABLEWHEN_EXPRESSION],
    fieldReference: 'the dedicated “Conditional method” field',
    formLocation: advancedItemLocation
  },
  {
    urls: [EXTENSION_URL_CHOICE_ORIENTATION],
    fieldReference: 'the dedicated “Choice orientation” field',
    formLocation: itemLocation,
    registered: false
  },
  {
    urls: [EXTENSION_URL_COLUMN_COUNT, EXTENSION_URL_COLUMN_COUNT_LEGACY],
    fieldReference: 'the dedicated “Column count” field',
    formLocation: itemLocation,
    registered: false
  },
  {
    urls: [EXTENSION_URL_ITEM_CONTROL],
    fieldReference: 'one of the dedicated “Answer list layout”, “Question item control”, '
      + '“Group Item Control”, or “Display Item Control” fields',
    formLocation: itemLocation
  },
  {
    urls: [
      EXTENSION_URL_MIN_LENGTH,
      EXTENSION_URL_REGEX,
      EXTENSION_URL_MIN_VALUE,
      EXTENSION_URL_MAX_VALUE,
      EXTENSION_URL_MAX_SIZE,
      EXTENSION_URL_MIME_TYPE
    ],
    fieldReference: 'the dedicated “Restrictions” field',
    formLocation: itemLocation
  },
  {
    urls: [EXTENSION_URL_QUESTIONNAIRE_UNIT, EXTENSION_URL_QUESTIONNAIRE_UNIT_OPTION],
    fieldReference: 'the dedicated “Units” field',
    formLocation: itemLocation
  },
  {
    urls: [PREFERRED_TERMINOLOGY_SERVER_URI],
    fieldReference: 'the dedicated “Terminology server” field'
  },
  {
    urls: [ObservationLinkPeriodComponent.extUrl],
    fieldReference: 'the dedicated “Add link to pre-populate FHIR Observation?” field',
    formLocation: advancedItemLocation
  },
  {
    urls: [ObservationExtractComponent.extUrl],
    fieldReference: 'the dedicated “Use FHIR Observation extraction?” field',
    formLocation: advancedItemLocation
  },
  {
    urls: [EXTENSION_URL_QUESTIONNAIRE_HIDDEN],
    fieldReference: 'the dedicated “Hide this item from users?” field',
    formLocation: itemLocation
  },
  {
    urls: [EXTENSION_URL_MIN_OCCURS, EXTENSION_URL_MAX_OCCURS],
    fieldReference: 'the dedicated “Repeat count range” field',
    formLocation: itemLocation
  }
];

const expectedDedicatedExtensionUrls = dedicatedExtensionMessageExpectations
  .filter(({registered}) => registered !== false)
  .flatMap(({urls}) => urls);

function expectedManagedExtensionMessage(
  expectation: DedicatedExtensionMessageExpectation,
  scope: TestEditorScope
): string {
  const fieldReference = scope === 'item' && expectation.itemFieldReference
    ? expectation.itemFieldReference
    : expectation.fieldReference;
  const location = scope === 'form'
    ? expectation.formLocation || ''
    : expectation.itemLocation || '';
  return `This extension cannot be added here. Use ${fieldReference}${location} instead.`;
}

describe('ExtensionsService', () => {
  let service: ExtensionsService;
  let schemaService: SchemaService;

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [ExtensionsService, SchemaService]});
    service = TestBed.inject(ExtensionsService);
    schemaService = TestBed.inject(SchemaService);

    // Mock the valueXCategoryMap used by updateExtension
    schemaService._valueXCategoryMap = {
      valueString: '__$primitiveType',
      valueInteger: '__$primitiveType',
      valuePositiveInt: '__$primitiveType',
      valueCoding: '__$generalPurposeDatatype',
      valueCodeableConcept: '__$generalPurposeDatatype',
      valueBoolean: '__$primitiveType',
      valueDecimal: '__$primitiveType',
      valueId: '__$primitiveType',
      valueCode: '__$primitiveType',
    };
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should normalize whitespace before finding dedicated-field guidance', () => {
    expect(service.getManagedExtensionValidationMessage(
      '  http://hl7.org/fhir/StructureDefinition/entryFormat  ',
      'form'
    )).toBe(
      'This extension cannot be added here. Use the dedicated “Entry format” field on a questionnaire item instead.'
    );
  });

  it('should point every dedicated extension to its exact field in both editor scopes', () => {
    expect(service.extensionsEditedInWidgets.size).toBe(expectedDedicatedExtensionUrls.length);

    for (const expectation of dedicatedExtensionMessageExpectations) {
      for (const url of expectation.urls) {
        if(expectation.registered !== false) {
          expect(service.extensionsEditedInWidgets.has(url)).withContext(url).toBeTrue();
          expect(service.isNotEditableInDlg(url)).withContext(url).toBeTrue();
        }

        for (const scope of ['form', 'item'] as const) {
          expect(service.getManagedExtensionValidationMessage(url, scope))
            .withContext(`${url} at ${scope} scope`)
            .toBe(expectedManagedExtensionMessage(expectation, scope));
        }
      }
    }
  });

  it('should use generic guidance when a managed extension has no registered field label', () => {
    const extensionUrl = 'http://example.org/managed-without-label';
    service.extensionsEditedInWidgets.add(extensionUrl);

    expect(service.getManagedExtensionValidationMessage(extensionUrl)).toBe(
      'This extension is managed by a dedicated Form Builder field and cannot be added here.'
    );
  });

  it('should reserve questionnaire-hidden for its dedicated item widget', () => {
    expect(service.isNotEditableInDlg(EXTENSION_URL_QUESTIONNAIRE_HIDDEN)).toBeTrue();
  });

  it('should preserve the value when changing the value type of a sparse imported extension', () => {
    const extensionUrl = 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-columnCount';
    const factory = new FormPropertyFactory(
      new ZSchemaValidatorFactory(),
      new ValidatorRegistry(),
      new PropertyBindingRegistry(),
      new JEXLExpressionCompilerFactory(),
      new DefaultLogService(3)
    );
    const extensionsProperty = factory.createProperty({
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: {type: 'string'},
          url: {type: 'string'},
          extension: {type: 'array', items: {type: 'object', properties: {}}},
          valueAddress: {type: 'object', properties: {}},
          valueAge: {type: 'object', properties: {}},
          valueInteger: {type: 'integer'},
          valuePositiveInt: {type: 'integer'},
          '__$isValueX': {type: 'boolean'},
          '__$valueType': {type: 'string'},
          '__$valueTypeCategory': {type: 'string'},
          '__$primitiveType': {type: 'string'},
          '__$stringify': {type: 'string'}
        }
      }
    }) as ArrayProperty;
    extensionsProperty.setValue([{
      id: 'column-count-id',
      url: extensionUrl,
      valueInteger: 2
    }], false);
    service.setExtensions(extensionsProperty);

    const importedProperty = service.getFirstExtensionFormPropertyByUrl(extensionUrl) as PropertyGroup;
    expect(importedProperty.getProperty('valuePositiveInt')).toBeUndefined();

    service.resetExtension(
      extensionUrl,
      {id: 'column-count-id', url: extensionUrl, valuePositiveInt: 2},
      'valuePositiveInt',
      false
    );

    expect(service.getFirstExtensionByUrl(extensionUrl).valuePositiveInt).toBe(2);
    expect(service.getFirstExtensionByUrl(extensionUrl).valueInteger).toBeUndefined();
    expect(service.getFirstExtensionByUrl(extensionUrl).id).toBe('column-count-id');
    expect(
      (service.getFirstExtensionFormPropertyByUrl(extensionUrl) as PropertyGroup)
        .getProperty('valuePositiveInt')
    ).toBeDefined();
  });

  describe('value type changes with element fields', () => {
    const extensionUrl = 'http://example.org/value-type-change';
    const metadata = {id: 'value-note'};

    /**
     * Set the service's extensions to a form property loaded with the given extensions.
     *
     * @param extensions - Extensions to load.
     */
    function loadExtensions(extensions: fhir.Extension[]): void {
      const factory = new FormPropertyFactory(new ZSchemaValidatorFactory(), new ValidatorRegistry(),
        new PropertyBindingRegistry(), new JEXLExpressionCompilerFactory(), new DefaultLogService(3));
      const element: ISchema = {type: 'object', properties: {id: {type: 'string'}, extension: {type: 'array', items: {type: 'object'}}}};
      const extensionsProperty = factory.createProperty({
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            url: {type: 'string'},
            extension: {type: 'array', items: {type: 'object', properties: {}}},
            valueAddress: {type: 'object', properties: {}},
            valueAge: {type: 'object', properties: {}},
            valueString: {type: 'string'},
            _valueString: element,
            valueInteger: {type: 'integer'},
            _valueInteger: element,
            '__$isValueX': {type: 'boolean'},
            '__$valueType': {type: 'string'},
            '__$valueTypeCategory': {type: 'string'},
            '__$primitiveType': {type: 'string'},
            '__$stringify': {type: 'string'}
          }
        }
      }) as ArrayProperty;
      extensionsProperty.setValue(extensions, false);
      service.setExtensions(extensionsProperty);
    }

    it('should drop the element field of the previous value type', () => {
      loadExtensions([{url: extensionUrl, valueString: 'a', _valueString: metadata} as fhir.Extension]);

      service.resetExtension(extensionUrl,
        {url: extensionUrl, valueInteger: 2, _valueString: metadata} as fhir.Extension, 'valueInteger', false);

      const extension = service.getFirstExtensionByUrl(extensionUrl) as any;
      expect(extension.valueInteger).toBe(2);
      expect(extension.valueString).toBeUndefined();
      expect(extension._valueString).toBeUndefined();
    });

    it('should drop a stale element field when the value type property exists', () => {
      loadExtensions([{url: extensionUrl, valueInteger: 1} as fhir.Extension]);

      service.resetExtension(extensionUrl,
        {url: extensionUrl, valueInteger: 2, _valueString: metadata} as fhir.Extension, 'valueInteger', false);

      const extension = service.getFirstExtensionByUrl(extensionUrl) as any;
      expect(extension.valueInteger).toBe(2);
      expect(extension._valueString).toBeUndefined();
    });

    it('should keep the element field of the kept value type', () => {
      loadExtensions([{url: extensionUrl, valueInteger: 1, _valueInteger: metadata} as fhir.Extension]);

      service.resetExtension(extensionUrl,
        {url: extensionUrl, valueInteger: 2, _valueInteger: metadata} as fhir.Extension, 'valueInteger', false);

      const extension = service.getFirstExtensionByUrl(extensionUrl) as any;
      expect(extension.valueInteger).toBe(2);
      expect(extension._valueInteger.id).toBe(metadata.id);
    });

    it('should detect the value type of a value with only its element field', () => {
      const result = service.updateExtension({url: extensionUrl, _valueString: metadata} as fhir.Extension);

      expect(result['__$isValueX']).toBeTrue();
      expect(result['__$valueType']).toBe('valueString');
      expect(result['__$valueTypeCategory']).toBe('__$primitiveType');
    });
  });

  describe('updateExtension', () => {

    for (const field of ['valueString', 'valueInteger', 'valueDecimal', 'valueBoolean']) {
      it(`should recognize metadata-only ${field} as a primitive choice without adding a scalar`, () => {
        const metadata = {id: 'primitive-note', extension: [{url: 'http://example.org/note', valueString: 'Keep this note'}]};
        const result: any = service.updateExtension({url: 'http://example.org/custom', [`_${field}`]: metadata});
        expect(result.__$isValueX).toBeTrue();
        expect(result.__$valueType).toBe(field);
        expect(result.__$valueTypeCategory).toBe('__$primitiveType');
        expect(result.__$primitiveType).toBe(field);
        expect(result.__$stringify).toBe(JSON.stringify(metadata));
        expect(result[`_${field}`]).toEqual(metadata);
        expect(field in result).toBeFalse();
      });
    }

    it('should keep preferring an existing scalar over a competing metadata-only choice', () => {
      const result: any = service.updateExtension({url: 'http://example.org/custom',
        _valueInteger: {id: 'competing-note'}, valueString: 'Existing value'} as any);
      expect(result.__$valueType).toBe('valueString');
      expect(result.__$stringify).toBe('"Existing value"');
    });

    it('should ignore empty primitive companions after cleanup', () => {
      const result: any = service.updateExtension({url: 'http://example.org/custom',
        _valueInteger: {id: '', extension: []}} as any);
      expect(result._valueInteger).toBeUndefined();
      expect(result.__$isValueX).toBeFalse();
    });

    it('should preserve an imported empty MIME code and primitive metadata while cleaning unrelated empty fields', () => {
      const metadata = {id: 'mime-metadata', extension: [{url: 'http://example.org/note', valueString: 'Keep this note'}]};
      const result: any = service.updateExtension({url: EXTENSION_URL_MIME_TYPE,
        valueCode: '', id: 'empty-mime', _valueCode: metadata, extension: []});
      expect(result.valueCode).toBe('');
      expect(result.id).toBe('empty-mime');
      expect(result._valueCode).toEqual(metadata);
      expect(result.extension).toBeUndefined();
      expect(result.__$isValueX).toBeTrue();
      expect(result.__$valueType).toBe('valueCode');
      expect(result.__$stringify).toBe('""');
    });

    for (const [url, field] of [
      [EXTENSION_URL_MAX_VALUE, 'valueInteger'], [EXTENSION_URL_MIN_VALUE, 'valueDecimal'],
      [EXTENSION_URL_MIN_LENGTH, 'valueInteger'], [EXTENSION_URL_MAX_SIZE, 'valueDecimal']
    ]) {
      it(`should preserve an empty numeric JSON string for ${url.split('/').pop()} during import cleanup`, () => {
        const result: any = service.updateExtension({url, [field]: '', id: 'keep', extension: []} as any);
        expect(result[field]).toBe('');
        expect(result.id).toBe('keep');
        expect(result.extension).toBeUndefined();
        expect(result.__$isValueX).toBeTrue();
        expect(result.__$valueType).toBe(field);
        expect(result.__$stringify).toBe('""');
      });
    }

    for (const [url, field] of [[EXTENSION_URL_REGEX, 'valueString'], [EXTENSION_URL_MIME_TYPE, 'valueCode']]) {
      for (const value of [[], {}, {empty: []}]) {
        it(`should retain invalid ${field} ${JSON.stringify(value)} while cleaning empty extension metadata`, () => {
          const expected = structuredClone(value);
          const result: any = service.updateExtension({url, [field]: value, id: 'keep', extension: []} as any);
          expect(result[field]).toEqual(expected);
          expect(result.id).toBe('keep');
          expect(result.extension).toBeUndefined();
          expect(result.__$isValueX).toBeTrue();
          expect(result.__$valueType).toBe(field);
          expect(result.__$stringify).toBe(JSON.stringify(expected));
        });
      }
    }

    it('should retain whitespace numeric restriction input while cleaning unrelated empty fields', () => {
      const extension: any = {
        url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: ' ', id: ''
      };
      const result: any = service.updateExtension(extension);
      expect(result.valueInteger).toBe(' ');
      expect(result.id).toBeUndefined();
      expect(result.__$isValueX).toBeTrue();
      expect(result.__$stringify).toBe(JSON.stringify(' '));
    });

    for (const value of [' ', '\t', ' \t\r\n']) {
      it(`should retain MIME text ${JSON.stringify(value)} while preparing imported extensions for editing`, () => {
        const result: any = service.updateExtension({
          url: 'http://hl7.org/fhir/StructureDefinition/mimeType', valueCode: value, id: 'preserve-id', extension: []
        });
        expect(result.valueCode).toBe(value);
        expect(result.id).toBe('preserve-id');
        expect(result.extension).toBeUndefined();
        expect(result.__$isValueX).toBeTrue();
        expect(result.__$valueType).toBe('valueCode');
        expect(result.__$stringify).toBe(JSON.stringify(value));
      });

      it(`should retain regex text ${JSON.stringify(value)} while preparing imported extensions for editing`, () => {
        const result: any = service.updateExtension({
          url: EXTENSION_URL_REGEX, valueString: value, id: 'pattern-id', extension: []
        });
        expect(result.valueString).toBe(value);
        expect(result.id).toBe('pattern-id');
        expect(result.extension).toBeUndefined();
        expect(result.__$isValueX).toBeTrue();
        expect(result.__$valueType).toBe('valueString');
        expect(result.__$stringify).toBe(JSON.stringify(value));
      });
    }

    it('should preserve unexpected empty value fields while preparing restrictions for editing', () => {
      for (const [url, field, value] of [
        [EXTENSION_URL_MAX_SIZE, 'valueInteger', ' '],
        [EXTENSION_URL_MIN_LENGTH, 'valueDecimal', ''],
        [EXTENSION_URL_REGEX, 'valueCode', null],
        [EXTENSION_URL_MIME_TYPE, 'valueString', '\t']
      ]) {
        const result: any = service.updateExtension({url, [field as string]: value, id: 'keep'} as any);
        expect(result[field as string]).toBe(value);
        expect(result.id).toBe('keep');
        expect(result.__$valueType).toBe(field);
      }
    });

    it('should return null/undefined for null or undefined input', () => {
      expect(service.updateExtension(null)).toBeNull();
      expect(service.updateExtension(undefined)).toBeUndefined();
    });

    it('should set __$isValueX=true and __$valueType for a primitive value type extension', () => {
      const ext: any = {
        url: 'http://example.org',
        valueString: 'Test value'
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(true);
      expect(result['__$valueType']).toBe('valueString');
      expect(result['__$valueTypeCategory']).toBe('__$primitiveType');
      expect(result['__$primitiveType']).toBe('valueString');
      expect(result['__$stringify']).toBe(JSON.stringify('Test value', null, 2));
    });

    it('should set __$isValueX=true for a complex value type extension (valueCoding)', () => {
      const ext: any = {
        url: 'http://example.org',
        valueCoding: { system: 'http://loinc.org', code: '12345', display: 'Test' }
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(true);
      expect(result['__$valueType']).toBe('valueCoding');
      expect(result['__$valueTypeCategory']).toBe('__$generalPurposeDatatype');
      expect(result['__$generalPurposeDatatype']).toBe('valueCoding');
      expect(result['__$stringify']).toBe(JSON.stringify(ext.valueCoding));
    });

    it('should set __$isValueX=false and __$valueType=extension for nested extensions', () => {
      const ext: any = {
        url: 'http://example.org/nested',
        extension: [
          { url: 'name', valueId: 'patient' },
          { url: 'type', valueCode: 'Patient' }
        ]
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(false);
      expect(result['__$valueType']).toBe('extension');
      expect(result['__$valueTypeCategory']).toBeUndefined();
      // __$stringify should exclude __$ keys from nested extensions
      const parsed = JSON.parse(result['__$stringify']);
      expect(parsed.length).toBe(2);
      expect(parsed[0].url).toBe('name');
      expect(result['__$stringify']).not.toContain('\n');
    });

    it('should eliminate empty fields from the extension', () => {
      const ext: any = {
        url: 'http://example.org',
        valueString: 'hello',
        valueInteger: null,
        valueBoolean: undefined
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(true);
      expect(result['__$valueType']).toBe('valueString');
      // null/undefined values should have been eliminated
      expect(result.valueInteger).toBeUndefined();
      expect(result.valueBoolean).toBeUndefined();
    });

    it('should handle extension with integer value type', () => {
      const ext: any = {
        url: 'http://example.org',
        valueInteger: 42
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(true);
      expect(result['__$valueType']).toBe('valueInteger');
      expect(result['__$stringify']).toBe(JSON.stringify(42, null, 2));
    });

    it('should handle extension with positive integer value type', () => {
      const ext: any = {
        url: 'http://example.org',
        valuePositiveInt: 3
      };
      const result = service.updateExtension(ext);

      expect(result['__$isValueX']).toBe(true);
      expect(result['__$valueType']).toBe('valuePositiveInt');
      expect(result['__$valueTypeCategory']).toBe('__$primitiveType');
      expect(result['__$primitiveType']).toBe('valuePositiveInt');
      expect(result['__$stringify']).toBe(JSON.stringify(3, null, 2));
    });
  });

  describe('replaceAllExtensionsByUrl', () => {
    it('replaces non-consecutive matches without disturbing unrelated extensions', () => {
      const reset = jasmine.createSpy('reset');
      (service as any).extensionsProp = {
        value: [
          {url: 'before', valueString: 'before'},
          {url: 'target', valueString: 'old-1'},
          {url: 'middle', valueString: 'middle'},
          {url: 'target', valueString: 'old-2'},
          {url: 'after', valueString: 'after'}
        ],
        reset
      };

      service.replaceAllExtensionsByUrl('target', [
        {url: 'target', valueString: 'new-1'},
        {url: 'target', valueString: 'new-2'}
      ]);

      expect(reset).toHaveBeenCalledOnceWith([
        {url: 'before', valueString: 'before'},
        {url: 'target', valueString: 'new-1'},
        {url: 'target', valueString: 'new-2'},
        {url: 'middle', valueString: 'middle'},
        {url: 'after', valueString: 'after'}
      ], false);
    });
  });
});
