import { ComponentFixture, TestBed } from '@angular/core/testing';

import fhir from 'fhir/r4';

import { RestrictionsComponent } from './restrictions.component';
import {RestrictionNumericUtil} from '../../restriction-numeric-util';

xdescribe('RestrictionsComponent', () => {
  let component: RestrictionsComponent;
  let fixture: ComponentFixture<RestrictionsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ RestrictionsComponent ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(RestrictionsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

for (const original of ['', []]) {
  describe(`RestrictionsComponent imported numeric ${typeof original} with blank display`, () => {
    it('should show an imported numeric type error even when its textbox is empty', () => {
      const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
      component.showErrorObject = {properties: ['value'], codes: ['RESTRICTION_NUMBER_INVALID']};
      const property = {value: '', _errors: [{code: 'RESTRICTION_NUMBER_INVALID', message: 'Imported value must be a JSON number.'}]};
      const row = {getProperty: () => property} as any;
      component.getRowPropertyFieldErrors(row).subscribe(message => expect(message).toBe('Imported value must be a JSON number.'));
      property._errors = null;
      component.getRowPropertyFieldErrors(row).subscribe(message => expect(message).toBeNull());
    });

    it('should retain a numeric extension when schema-form omits its empty display value', () => {
      const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
      component.dataType = 'integer';
      component.formProperty = {root: {getProperty: () => ({value: 'integer'})}} as any;
      const extensions: any[] = [{url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: original, id: 'keep'}];
      expect(component.updateOptionExtensions(extensions, 'maxValue', [{operator: 'maxValue', __$valueType: typeof original}])).toBeFalse();
      expect(extensions).toEqual([{url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: original, id: 'keep'}]);
    });

    it('should retain an imported empty maximum length until its marker is cleared', () => {
      const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
      component.dataType = 'string';
      const property = {value: original, reset: jasmine.createSpy('reset')};
      component.formProperty = {root: {getProperty: () => property}} as any;
      component.updateMaxLength(null, typeof original);
      expect(property.reset).toHaveBeenCalledWith(original, false);
      property.reset.calls.reset();
      component.updateMaxLength(null);
      expect(property.reset).toHaveBeenCalledWith(null, false);
    });
  });
}

describe('RestrictionsComponent primitive metadata migration', () => {
  for (const operator of ['minValue', 'maxValue']) {
    for (const original of [2.1, 2147483648, '2.1']) {
      it(`should retain the JSON type of ${JSON.stringify(original)} through an integer/decimal ${operator} round trip`, () => {
        const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
        component.formProperty = {root: {getProperty: () => ({value: component.dataType})}} as any;
        const url = `http://hl7.org/fhir/StructureDefinition/${operator}`;
        const metadata = {id: 'note', extension: [{url: 'https://example.org/note', valueString: 'Keep this note'}]};
        const extensions: any[] = [{url, id: 'bound', valueDecimal: original, _valueDecimal: metadata}];
        for (const type of ['integer', 'decimal']) {
          component.dataType = type;
          const row = component.getRestrictionValue(extensions[0]);
          // A deliberate question type change selects the destination value field.
          delete row.__$valueField;
          component.updateOptionExtensions(extensions, operator, [row]);
          const field = type === 'integer' ? 'valueInteger' : 'valueDecimal';
          expect(extensions).toEqual([{url, id: 'bound', [field]: original, [`_${field}`]: metadata}]);
        }
        const row = component.getRestrictionValue(extensions[0]);
        const issue = RestrictionNumericUtil.issue('decimal', operator, row.value, row.__$valueField, row.__$valueType);
        if (typeof original === 'number') expect(issue).toBeNull();
        else expect(issue?.message).toContain('imported value is text');
      });
    }
  }

  for (const type of ['integer', 'decimal']) {
    for (const original of [[], '', '2']) {
      it(`should retain imported ${JSON.stringify(original)} and metadata when migrating a maximum to ${type}`, () => {
        const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
        component.dataType = type;
        component.formProperty = {root: {getProperty: () => ({value: type})}} as any;
        const from = type === 'integer' ? 'valueDecimal' : 'valueInteger';
        const to = type === 'integer' ? 'valueInteger' : 'valueDecimal';
        const metadata = {id: 'note', extension: [{url: 'https://example.org/note', valueString: 'Keep this note'}]};
        const url = 'http://hl7.org/fhir/StructureDefinition/maxValue';
        const extensions: any[] = [{url, id: 'maximum', [from]: original, [`_${from}`]: metadata}];
        const row: any = {operator: 'maxValue', __$valueType: typeof original};
        // Schema-form omits a blank display string from the emitted row.
        if (String(original)) row.value = String(original);
        component.updateOptionExtensions(extensions, 'maxValue', [row]);
        expect(extensions).toEqual([{url, id: 'maximum', [to]: original, [`_${to}`]: metadata}]);
        expect(component.updateOptionExtensions(extensions, 'maxValue', [row])).toBeFalse();

        // Explicit correction clears the imported type marker; removal also removes metadata.
        delete row.__$valueType;
        row.value = '6';
        component.updateOptionExtensions(extensions, 'maxValue', [row]);
        expect(extensions).toEqual([{url, id: 'maximum', [to]: 6, [`_${to}`]: metadata}]);
        component.updateOptionExtensions(extensions, 'maxValue', []);
        expect(extensions).toEqual([]);
      });
    }
  }

  for (const [type, from, to, text, value] of [
    ['integer', 'valueDecimal', 'valueInteger', '2', 2],
    ['decimal', 'valueInteger', 'valueDecimal', '2.5', 2.5],
    ['integer', 'valueDecimal', 'valueInteger', '2.1', '2.1']
  ] as const) {
    it(`should migrate ${from} metadata when rewriting a ${type} maximum to ${text}`, () => {
      const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
      component.dataType = type;
      component.formProperty = {root: {getProperty: () => ({value: type})}} as any;
      const metadata = {id: 'keep', extension: [{url: 'http://example.org/note', valueString: 'Keep note'}]};
      const url = 'http://hl7.org/fhir/StructureDefinition/maxValue';
      const extensions: any[] = [{url, [from]: 2, [`_${from}`]: metadata}];
      component.updateOptionExtensions(extensions, 'maxValue', [{operator: 'maxValue', value: text}]);
      expect(extensions).toEqual([{url, [to]: value, [`_${to}`]: metadata,
        ...(typeof value === 'string' ? {[RestrictionNumericUtil.EDITOR_INPUT]: value} : {})}]);
      component.updateOptionExtensions(extensions, 'maxValue', []);
      expect(extensions).toEqual([]);
    });
  }

  it('should migrate the corrected MIME row metadata without changing its neighboring occurrence', () => {
    const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
    component.dataType = 'attachment';
    (component as any).mimeExtensions = new Map();
    (component as any).nextMimeExtensionId = 0;
    component.formProperty = {properties: [], root: {getProperty: () => ({value: 'attachment'})}} as any;
    const url = 'http://hl7.org/fhir/StructureDefinition/mimeType';
    const extensions: any[] = [
      {url, valueString: 'application/pdf', _valueString: {id: 'corrected-row'}},
      {url, valueCode: 'image/png', _valueCode: {id: 'neighbor'}}
    ];
    const rows = extensions.map(extension => component.getRestrictionValue(extension));
    delete rows[0].__$valueField;
    rows[0].value = 'image/jpeg';
    component.updateOptionExtensions(extensions, 'mimeType', rows);
    expect(extensions).toEqual([
      {url, valueCode: 'image/jpeg', _valueCode: {id: 'corrected-row'}},
      {url, valueCode: 'image/png', _valueCode: {id: 'neighbor'}}
    ]);
  });
});

describe('RestrictionsComponent editor numeric input origin', () => {
  for (const operator of ['minValue', 'maxValue']) {
    for (const text of ['2.1', '1e3', '2147483648']) {
      it(`should recognize reopened editor ${operator} ${text} and convert it when decimal is selected`, () => {
        const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
        component.dataType = 'integer';
        component.formProperty = {root: {getProperty: () => ({value: component.dataType})}} as any;
        const url = `http://hl7.org/fhir/StructureDefinition/${operator}`;
        const extensions: any[] = [];
        component.updateOptionExtensions(extensions, operator, [{operator, value: text}]);
        expect(extensions).toEqual([{url, valueInteger: text, [RestrictionNumericUtil.EDITOR_INPUT]: text}]);
        const reopened = component.getRestrictionValue(structuredClone(extensions[0]));
        expect(reopened.__$valueType).toBeUndefined();
        expect(RestrictionNumericUtil.issue('integer', operator, reopened.value)).not.toBeNull();

        component.dataType = 'decimal';
        const row = component.getRestrictionValue(extensions[0]);
        delete row.__$valueField;
        component.updateOptionExtensions(extensions, operator, [row]);
        expect(extensions).toEqual([{url, valueDecimal: Number(text)}]);
      });
    }
  }

  it('should save an explicit edit even when only the input origin changes', () => {
    const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
    component.dataType = 'integer';
    component.formProperty = {root: {getProperty: () => ({value: 'integer'})}} as any;
    const extension: any = {url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: '2.1'};
    const row = component.getRestrictionValue(extension);
    expect(row.__$valueType).toBe('string');
    delete row.__$valueType;
    expect(component.updateOptionExtensions([extension], 'maxValue', [row])).toBeTrue();
    expect(RestrictionNumericUtil.isEditorInput(extension, 'valueInteger')).toBeTrue();
    expect(component.getRestrictionValue(extension).__$valueType).toBeUndefined();
  });
});

describe('RestrictionsComponent MIME occurrence metadata', () => {
  let component: RestrictionsComponent;
  const url = 'http://hl7.org/fhir/StructureDefinition/mimeType';

  beforeEach(() => {
    component = Object.create(RestrictionsComponent.prototype);
    component.dataType = 'attachment';
    (component as any).mimeExtensions = new Map();
    (component as any).nextMimeExtensionId = 0;
    component.formProperty = {properties: [], root: {getProperty: () => ({value: 'attachment'})}} as any;
  });

  for (const original of [[], '']) {
    for (const field of ['valueCode', 'valueString']) {
      it(`should preserve an imported MIME ${typeof original} in ${field} when schema-form omits its blank display`, () => {
        const extensions: any[] = [
          {url, [field]: original, id: 'array', [`_${field}`]: {id: 'primitive-array'}},
          {url, valueCode: 'application/pdf', id: 'neighbor', _valueCode: {id: 'primitive-neighbor'}}
        ];
        const expected = structuredClone(extensions);
        const rows = extensions.map(extension => component.getRestrictionValue(extension));
        delete rows[0].value;
        expect(component.updateOptionExtensions(extensions, 'mimeType', rows)).toBeFalse();
        component.updateOptionExtensions(extensions, 'maxSize', [{operator: 'maxSize', value: '1024'}]);
        expect(extensions).toEqual([...expected, {url: 'http://hl7.org/fhir/StructureDefinition/maxSize', valueDecimal: 1024}]);

        // An explicit correction clears the import marker and updates only that occurrence.
        delete rows[0].__$valueType;
        delete rows[0].__$valueField;
        rows[0].value = 'image/png';
        component.updateOptionExtensions(extensions, 'mimeType', rows);
        expect(extensions[0]).toEqual({url, valueCode: 'image/png', id: 'array', _valueCode: {id: 'primitive-array'}});
        expect(extensions[1]).toEqual(expected[1]);
      });
    }
  }

  for (const removed of [0, 1, 2]) {
    it(`should keep each surviving MIME occurrence's metadata when occurrence ${removed} is cleared or removed`, () => {
      const extensions: any[] = ['application/pdf', 'image/png', 'text/plain'].map((valueCode, index) => ({
        url, valueCode, id: `metadata-${index}`, _valueCode: {id: `primitive-${index}`}
      }));
      const expected = extensions.filter((_, index) => index !== removed);
      const rows = extensions.map(extension => component.getRestrictionValue(extension));
      rows[removed].value = '';

      component.updateOptionExtensions(extensions, 'mimeType', rows.filter(row => row.value !== ''));

      expect(extensions).toEqual(expected);
      // Removing the cleared row and editing a survivor must keep the same association.
      rows.splice(removed, 1);
      rows[0].value = 'image/jpeg';
      component.updateOptionExtensions(extensions, 'mimeType', rows);
      expect(extensions).toEqual([{...expected[0], valueCode: 'image/jpeg'}, expected[1]]);
    });
  }

  for (const id of [undefined, 'duplicate']) {
    it(`should distinguish equal MIME values with ${id ? 'duplicate' : 'missing'} extension ids`, () => {
      const extensions: any[] = ['first', 'second'].map(primitiveId => ({
        url, valueCode: 'application/pdf', ...(id ? {id} : {}), _valueCode: {id: primitiveId}
      }));
      const expected = {...extensions[1]};
      const rows = extensions.map(extension => component.getRestrictionValue(extension));
      component.updateOptionExtensions(extensions, 'mimeType', rows.slice(1));
      expect(extensions).toEqual([expected]);
      expect(component.updateOptionExtensions(extensions, 'mimeType', rows.slice(1))).toBeFalse();
    });
  }

  it('should move metadata with reordered rows and give a new occurrence its own extension', () => {
    const extensions: any[] = [
      {url, valueCode: 'application/pdf', id: 'pdf'}, {url, valueCode: 'image/png', id: 'png'}
    ];
    const rows = extensions.map(extension => component.getRestrictionValue(extension));
    rows.reverse();
    component.updateOptionExtensions(extensions, 'mimeType', rows);
    expect(extensions).toEqual([
      {url, valueCode: 'image/png', id: 'png'}, {url, valueCode: 'application/pdf', id: 'pdf'}
    ]);
    rows[1] = {operator: 'mimeType', value: 'text/plain'};
    component.updateOptionExtensions(extensions, 'mimeType', rows);
    expect(extensions).toEqual([
      {url, valueCode: 'image/png', id: 'png'}, {url, valueCode: 'text/plain'}
    ]);
  });
});

describe('RestrictionsComponent.updateOptionExtensions', () => {
  const metadata = {id: 'note'};

  /**
   * Create a component for the item data type, without the Angular dependencies.
   *
   * @param dataType - Item data type.
   * @returns The component.
   */
  function createComponent(dataType: string): RestrictionsComponent {
    const component = Object.create(RestrictionsComponent.prototype) as RestrictionsComponent;
    (component as any).dataType = dataType;
    component.formProperty = {root: {getProperty: () => ({value: dataType})}} as any;
    return component;
  }

  it('should migrate the element field of the previous value type', () => {
    const extUrl = RestrictionsComponent.optionsDef.minValue.extUrl;
    const extensions = [{url: extUrl, valueInteger: 1, _valueInteger: metadata} as fhir.Extension];

    const changed = createComponent('decimal').updateOptionExtensions(extensions, 'minValue', [{value: '1.5'}]);

    expect(changed).toBeTrue();
    expect(extensions).toEqual([{url: extUrl, valueDecimal: 1.5, _valueDecimal: metadata} as fhir.Extension]);
  });

  it('should drop a stale element field of another value type', () => {
    const extUrl = RestrictionsComponent.optionsDef.minValue.extUrl;
    const extensions = [{url: extUrl, valueDecimal: 1.5, _valueInteger: metadata} as fhir.Extension];

    const changed = createComponent('decimal').updateOptionExtensions(extensions, 'minValue', [{value: '1.5'}]);

    expect(changed).toBeTrue();
    expect(extensions).toEqual([{url: extUrl, valueDecimal: 1.5} as fhir.Extension]);
  });

  it('should keep the element field of an unchanged value type', () => {
    const extUrl = RestrictionsComponent.optionsDef.minValue.extUrl;
    const extensions = [{url: extUrl, valueDecimal: 1.5, _valueDecimal: metadata} as fhir.Extension];

    const changed = createComponent('decimal').updateOptionExtensions(extensions, 'minValue', [{value: '2'}]);

    expect(changed).toBeTrue();
    expect(extensions).toEqual([{url: extUrl, valueDecimal: 2, _valueDecimal: metadata} as fhir.Extension]);
  });
});
