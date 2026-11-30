import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ExtensionObjComponent } from './extension-obj.component';
import {CommonTestingModule} from "../../../testing/common-testing.module";
import {ExtensionsService} from '../../../services/extensions.service';
import {Util} from '../../util';
import copy from 'fast-copy';

describe('SingleExtensionComponent', () => {
  let component: ExtensionObjComponent;
  let fixture: ComponentFixture<ExtensionObjComponent>;

  CommonTestingModule.setUpTestBedConfig({import: [ExtensionObjComponent]});

  beforeEach(() => {
    fixture = TestBed.createComponent(ExtensionObjComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('ExtensionObjComponent primitive metadata choices', () => {
  let fixture: ComponentFixture<ExtensionObjComponent>;
  let component: ExtensionObjComponent;
  const url = 'https://example.org/custom';
  const metadata = {id: 'primitive-note', extension: [{url: 'https://example.org/note', valueString: 'Keep this note'}]};

  CommonTestingModule.setUpTestBedConfig({import: [ExtensionObjComponent]});

  function initialize(value: any): void {
    fixture = TestBed.createComponent(ExtensionObjComponent);
    component = fixture.componentInstance;
    component.model = TestBed.inject(ExtensionsService).updateExtension(copy(value));
    fixture.detectChanges();
  }

  function output(): any {
    return Util.convertToQuestionnaireJSON({resourceType: 'Questionnaire', status: 'draft',
      extension: [component.sfFormRootProperty.value]}).extension[0];
  }

  for (const field of ['valueString', 'valueInteger']) {
    it(`should retain existing ${field} metadata during initialization`, () => {
      const original = {url, id: 'extension-id', [field]: field === 'valueInteger' ? 5 : 'abc', [`_${field}`]: metadata};
      initialize(original);
      expect(output()).toEqual(original);
    });
  }

  for (const field of ['valueString', 'valueInteger', 'valueDecimal', 'valueBoolean']) {
    it(`should initialize metadata-only ${field} in primitive mode without adding a scalar`, () => {
      const original = {url, [`_${field}`]: metadata};
      initialize(original);
      const root = component.sfFormRootProperty;
      expect(root.getProperty('__$isValueX').value).toBeTrue();
      expect(root.getProperty('__$valueTypePrimitive').value).toBe(field);
      expect(output()).toEqual(original);
    });
  }

  it('should remove a metadata-only primitive when explicitly switching to nested extensions', () => {
    initialize({url, _valueInteger: metadata});
    const root = component.sfFormRootProperty;
    expect(root.getProperty('__$isValueX').value).toBeTrue();
    root.getProperty('__$isValueX').setValue(false, false);
    root.getProperty('extension').reset([{url: 'child', valueString: 'nested'}], false);
    expect(output()).toEqual({url, extension: [{url: 'child', valueString: 'nested'}]});
  });

  it('should move a metadata-only primitive to a newly selected primitive type', () => {
    initialize({url, _valueInteger: metadata});
    component.sfFormRootProperty.getProperty('__$valueTypePrimitive').setValue('valueString', false);
    expect(output()).toEqual({url, _valueString: metadata});
  });

  it('should move metadata through repeated primitive selections without modifying the input model', () => {
    const original = {url, id: 'extension-id', valueString: 'abc', _valueString: metadata};
    initialize(original);
    const inputModel = copy(component.model);
    for (const [field, value] of [['valueInteger', 5], ['valueDecimal', 2.5], ['valueString', 'new text']] as const) {
      component.sfFormRootProperty.getProperty('__$valueTypePrimitive').setValue(field, false);
      component.sfFormRootProperty.getProperty(field).setValue(value, false);
      expect(output()).toEqual({url, id: 'extension-id', [field]: value, [`_${field}`]: metadata});
    }
    expect(component.model).toEqual(inputModel);
  });

  it('should remove primitive companions when choosing nested extensions, without resurrecting them on return', () => {
    initialize({url, valueString: 'abc', _valueString: metadata});
    const root = component.sfFormRootProperty;
    root.getProperty('__$isValueX').setValue(false, false);
    root.getProperty('extension').reset([{url: 'child', valueString: 'nested'}], false);
    expect(output()).toEqual({url, extension: [{url: 'child', valueString: 'nested'}]});
    root.getProperty('__$isValueX').setValue(true, false);
    expect(output()).toEqual({url, valueString: 'abc'});
  });

  it('should remove the old primitive companion when choosing a complex value', () => {
    initialize({url, valueString: 'abc', _valueString: metadata});
    const root = component.sfFormRootProperty;
    root.getProperty('__$valueTypeCategory').setValue('__$valueGeneralPurposeDatatype', false);
    root.getProperty('__$valueGeneralPurposeDatatype').setValue('valueCoding', false);
    root.getProperty('valueCoding').setValue({system: 'https://example.org/codes', code: 'test'}, false);
    expect(output()).toEqual({url, valueCoding: {system: 'https://example.org/codes', code: 'test'}});
  });
});
