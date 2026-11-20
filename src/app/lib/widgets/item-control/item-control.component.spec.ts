import {ChangeDetectorRef} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {UntypedFormControl} from '@angular/forms';
import {LiveAnnouncer} from '@angular/cdk/a11y';
import {Subject} from 'rxjs';
import {FormService} from '../../../services/form.service';
import {ExtensionsService} from '../../../services/extensions.service';
import {SharedObjectService} from '../../../services/shared-object.service';
import {EXTENSION_URL_CHOICE_ORIENTATION, EXTENSION_URL_COLUMN_COUNT, EXTENSION_URL_ITEM_CONTROL} from '../../constants/constants';
import {ItemControlComponent} from './item-control.component';

describe('ItemControlComponent', () => {
  let component: ItemControlComponent;
  let fields: Record<string, any>;
  let extensions: any[];
  let extensionService: jasmine.SpyObj<ExtensionsService>;
  let cdr: jasmine.SpyObj<ChangeDetectorRef>;
  let formService: {loading: boolean, lformsVersion: string};

  function property(value: any): any {
    const prop = {value, valueChanges: new Subject<any>(), errorsChanges: new Subject<any>(), setValue: null};
    prop.setValue = (next: any) => {
      prop.value = next;
      prop.valueChanges.next(next);
    };
    return prop;
  }

  beforeEach(() => {
    fields = {};
    for (const [path, value] of Object.entries({
      '/type': 'boolean', '/repeats': false, '/__$answerOptionMethods': 'answer-option',
      '/__$isAnswerList': false, '/__$itemControl': '', '/__$choiceOrientation': '', '/__$columnCount': '',
      '/required': true, '/initial': [{valueBoolean: false}], '/__$valueMethod': 'pick-initial'
    })) {
      fields[path] = property(value);
    }
    extensions = [{
      id: 'imported-control', url: EXTENSION_URL_ITEM_CONTROL,
      valueCodeableConcept: {text: 'Imported description', coding: [
        {system: 'http://hl7.org/fhir/questionnaire-item-control', code: 'check-box'},
        {system: 'http://example.org/controls', code: 'local-checkbox'}
      ]}
    }];
    extensionService = jasmine.createSpyObj('ExtensionsService', [
      'getExtensionsByUrl', 'resetExtension', 'removeExtensionsByUrl'
    ]);
    extensionService.getExtensionsByUrl.and.callFake(url => extensions.filter(ext => ext.url === url));
    extensionService.resetExtension.and.callFake((url, value) => {
      extensions = extensions.filter(ext => ext.url !== url).concat([value]);
    });
    extensionService.removeExtensionsByUrl.and.callFake(url => {
      extensions = extensions.filter(ext => ext.url !== url);
    });
    cdr = jasmine.createSpyObj('ChangeDetectorRef', ['markForCheck']);
    formService = {loading: false, lformsVersion: '44.2.0'};
    TestBed.configureTestingModule({providers: [
      {provide: ExtensionsService, useValue: extensionService},
      {provide: FormService, useValue: formService},
      {provide: SharedObjectService, useValue: {modelInitialized$: new Subject<void>()}},
      {provide: ChangeDetectorRef, useValue: cdr},
      {provide: LiveAnnouncer, useValue: {announce: jasmine.createSpy('announce')}}
    ]});
    component = TestBed.runInInjectionContext(() => new ItemControlComponent());
    component.control = new UntypedFormControl('');
    component.schema = {widget: {note: 'Unsupported controls note'}};
    const proxy = property('');
    proxy.schema = {oneOf: [
      {enum: ['check-box'], display: 'Check-box', dataType: ['boolean', 'coding']},
      {enum: ['radio-button'], display: 'Radio Button', dataType: ['boolean', 'coding']},
      {enum: ['slider'], display: 'Slider', dataType: ['decimal']}
    ]};
    proxy.searchProperty = (path: string) => fields[path];
    component.formProperty = proxy;
    component.init();
    component.ngAfterViewInit();
  });

  afterEach(() => component.ngOnDestroy());

  it('keeps both Boolean controls available regardless of repeats', () => {
    for (const repeat of [true, false, null]) {
      fields['/repeats'].setValue(repeat);
      expect(component.getOptions()).toContain('check-box');
      expect(component.getOptions()).toContain('radio-button');
      expect(component.getItemControlOptions().map(option => option.enum[0])).toEqual(['check-box', 'radio-button']);
    }
  });

  for (const control of ['check-box', 'radio-button']) {
    it(`preserves imported ${control} metadata when repeats changes`, () => {
      extensions[0].valueCodeableConcept.coding[0].code = control;
      component.init();
      const original = JSON.parse(JSON.stringify(extensions));
      for (const repeat of [true, false, null]) {
        fields['/repeats'].setValue(repeat);
        expect(component.option).toBe(control);
        expect(extensions).toEqual(original);
      }
      expect(extensionService.resetExtension).not.toHaveBeenCalled();
    });
  }

  it('still swaps radio buttons and checkboxes for answer lists when repeats changes', () => {
    fields['/type'].value = 'coding';
    extensions[0].valueCodeableConcept.coding[0].code = 'radio-button';
    component.init();
    fields['/repeats'].setValue(true);
    expect(component.option).toBe('check-box');
    expect(component.getItemControlOptions().map(option => option.enum[0])).toEqual(['check-box']);
    fields['/repeats'].setValue(false);
    expect(component.option).toBe('radio-button');
    expect(component.getItemControlOptions().map(option => option.enum[0])).toEqual(['radio-button']);
  });

  for (const [repeats, control] of [[false, 'check-box'], [true, 'radio-button']] as const) {
    it(`keeps imported ${control} layout settings editable when repeats is ${repeats}`, () => {
      fields['/type'].value = 'coding';
      fields['/repeats'].value = repeats;
      fields['/__$isAnswerList'].value = true;
      fields['/__$choiceOrientation'].value = 'horizontal';
      fields['/__$columnCount'].value = 3;
      extensions[0].valueCodeableConcept.coding[0].code = control;
      extensions.push(
        {url: EXTENSION_URL_CHOICE_ORIENTATION, valueCode: 'horizontal'},
        {url: EXTENSION_URL_COLUMN_COUNT, valuePositiveInt: 3}
      );
      const original = JSON.parse(JSON.stringify(extensions));

      component.init();

      // Layout visibility depends on the proxy retaining radio-button or check-box,
      // even when that imported control is filtered out of the available buttons.
      expect(component.option).toBe(control);
      expect(component.formProperty.value).toBe(control);
      expect(component.getItemControl()).toBe(control);
      expect(extensions).toEqual(original);

      fields['/repeats'].setValue(!repeats);

      expect(component.option).toBe(control);
      expect(component.formProperty.value).toBe(control);
      expect(component.getItemControl()).toBe(control);
      expect(fields['/__$choiceOrientation'].value).toBe('horizontal');
      expect(fields['/__$columnCount'].value).toBe(3);
      expect(extensions).toEqual(original);
    });
  }

  it('re-reads the imported answer-list control when repeats changes with an empty selection', () => {
    fields['/type'].value = 'coding';
    fields['/repeats'].value = true;
    extensions[0].valueCodeableConcept.coding[0].code = 'radio-button';
    component.init();
    const original = JSON.parse(JSON.stringify(extensions));
    component.option = '';
    component.formProperty.setValue('', false);

    fields['/repeats'].setValue(false);

    expect(component.option).toBe('radio-button');
    expect(component.formProperty.value).toBe('radio-button');
    expect(extensions).toEqual(original);
  });

  for (const method of ['value-set', 'answer-option']) {
    it(`re-reads an imported autocomplete control when changing to ${method} with an empty selection`, () => {
      fields['/type'].value = 'coding';
      fields['/__$answerOptionMethods'].value = method === 'value-set' ? 'answer-option' : 'value-set';
      component.formProperty.schema.oneOf.push(
        {enum: ['autocomplete'], display: 'Auto-complete', dataType: ['coding']},
        {enum: ['drop-down'], display: 'Drop down', dataType: ['coding']}
      );
      extensions[0].valueCodeableConcept.coding[0].code = 'autocomplete';
      component.init();
      component.option = '';
      component.formProperty.setValue('', false);

      fields['/__$answerOptionMethods'].setValue(method);

      const expected = method === 'value-set' ? 'autocomplete' : 'drop-down';
      expect(component.option).toBe(expected);
      expect(component.formProperty.value).toBe(expected);
      expect(component.getItemControlExtension().valueCodeableConcept.coding[0].code).toBe(expected);
    });
  }

  for (const [source, target] of [['coding', 'boolean'], ['boolean', 'coding'], ['boolean', 'decimal'], ['group', 'boolean']]) {
    it(`clears the item control when changing from ${source} to ${target}`, () => {
      fields['/type'].value = source;
      component.init();
      fields['/type'].setValue(target);
      expect(component.option).toBe('');
      expect(component.formProperty.value).toBe('');
      expect(extensions).toEqual([]);
    });
  }

  it('allows changing or clearing an imported Boolean control', () => {
    component.updateItemControlExt('radio-button');
    expect(extensions[0].valueCodeableConcept.coding[0].code).toBe('radio-button');
    expect(extensions[0].id).toBe('imported-control');
    expect(extensions[0].valueCodeableConcept.text).toBeUndefined();
    expect(extensions[0].valueCodeableConcept.coding.length).toBe(1);
    component.clearExtensionItemControlSelection(false);
    expect(extensions).toEqual([]);
    expect(component.formProperty.value).toBe('');
  });

  for (const control of ['check-box', 'radio-button']) {
    it(`shows Unspecified for a local-first ${control} and preserves it during unrelated edits`, () => {
      extensions[0].valueCodeableConcept.coding[0].code = control;
      extensions[0].valueCodeableConcept.coding.reverse();
      component.init();
      const original = JSON.parse(JSON.stringify(extensions));
      expect(component.option).toBe('');
      expect(component.formProperty.value).toBe('');
      expect(component.getControlNote()).not.toContain('Current checkbox mode:');
      for (const repeat of [true, false, null]) {
        fields['/repeats'].setValue(repeat);
      }
      for (const method of ['value-set', 'answer-option']) {
        fields['/__$answerOptionMethods'].setValue(method);
      }
      expect(extensions).toEqual(original);
      expect(extensionService.resetExtension).not.toHaveBeenCalled();
      expect(extensionService.removeExtensionsByUrl).not.toHaveBeenCalled();
    });

    it(`retains the complete imported concept when explicitly selecting its ${control} coding`, () => {
      const concept = extensions[0].valueCodeableConcept;
      concept.id = 'concept-id';
      concept._text = {id: 'text-id'};
      concept.coding[0].code = control;
      concept.coding[0].id = 'standard-coding-id';
      concept.coding.reverse();
      component.init();
      const original = JSON.parse(JSON.stringify(extensions[0]));
      component.updateItemControlExt(control);
      expect(extensions[0]).toEqual({
        ...original,
        valueCodeableConcept: {...original.valueCodeableConcept, coding: original.valueCodeableConcept.coding.slice().reverse()}
      });
      expect(component.option).toBe(control);
      expect(component.formProperty.value).toBe(control);
      expect(component.getItemControl()).toBe(control);
    });
  }

  it('keeps IDs but replaces obsolete text and translations when explicitly choosing another control', () => {
    extensions[0].valueCodeableConcept.id = 'concept-id';
    extensions[0].valueCodeableConcept._text = {id: 'old-text-id'};
    extensions[0].valueCodeableConcept.coding.reverse();
    component.init();
    component.updateItemControlExt('radio-button');
    expect(extensions[0].id).toBe('imported-control');
    expect(extensions[0].valueCodeableConcept.id).toBe('concept-id');
    expect(extensions[0].valueCodeableConcept.text).toBeUndefined();
    expect(extensions[0].valueCodeableConcept._text).toBeUndefined();
    expect(extensions[0].valueCodeableConcept.coding).toEqual([{
      system: ItemControlComponent.itemControlSystem, code: 'radio-button', display: 'Radio Button'
    }]);
  });

  it('allows explicitly clearing an unrecognized imported control', () => {
    extensions[0].valueCodeableConcept.coding.reverse();
    component.init();
    component.clearExtensionItemControlSelection(false);
    expect(extensions).toEqual([]);
    expect(component.option).toBe('');
  });

  it('handles missing codings and unsupported first codes without changing the extension', () => {
    for (const concept of [{text: 'Text only'}, {coding: []}, {coding: [{code: 'slider'}]}]) {
      extensions[0].valueCodeableConcept = concept;
      const original = JSON.parse(JSON.stringify(extensions));
      component.init();
      fields['/repeats'].setValue(true);
      expect(component.option).toBe('');
      expect(extensions).toEqual(original);
    }
  });

  it('matches LHC-Forms first-code behavior even when its system is local', () => {
    extensions[0].valueCodeableConcept.coding[0].system = 'http://example.org/controls';
    component.init();
    expect(component.option).toBe('check-box');
  });

  it('reports two-state mode for either explicit Boolean initial value', () => {
    for (const valueBoolean of [false, true]) {
      fields['/initial'].setValue([{valueBoolean}]);
      expect(component.getControlNote()).toBe('Current checkbox mode: two-state (true and false).');
    }
  });

  it('reports three-state mode for an optional question or a missing initial value', () => {
    fields['/required'].setValue(false);
    expect(component.getControlNote()).toBe('Current checkbox mode: three-state (true, false, and unanswered).');
    fields['/required'].setValue(true);
    for (const initial of [[], [{valueBoolean: null}], [{}]]) {
      fields['/initial'].setValue(initial);
      expect(component.getControlNote()).toContain('Current checkbox mode: three-state');
    }
  });

  it('ignores retained initial values when the value method no longer picks an initial value', () => {
    for (const method of ['compute-initial', 'compute-continuously', 'none']) {
      fields['/__$valueMethod'].setValue(method);
      expect(component.getControlNote()).toContain('Current checkbox mode: three-state');
    }
  });

  it('refreshes the mode hint when required, initial, or value method changes', () => {
    for (const path of ['/required', '/initial', '/__$valueMethod']) {
      cdr.markForCheck.calls.reset();
      fields[path].setValue(fields[path].value);
      expect(cdr.markForCheck).toHaveBeenCalled();
    }
  });

  it('notes older preview renderers without changing the selected control', () => {
    for (const version of ['37.0.0', '44.0.0', '44.1.0']) {
      formService.lformsVersion = version;
      expect(component.getControlNote()).toContain(`loaded version: ${version}`);
      expect(component.getControlNote()).toContain('requires LHC-Forms 44.2.0 or later');
    }
    for (const version of ['44.2.0', '44.3.0', '45.0.0']) {
      formService.lformsVersion = version;
      expect(component.getControlNote()).not.toContain('loaded version:');
    }
    expect(component.option).toBe('check-box');
    expect(extensionService.resetExtension).not.toHaveBeenCalled();
  });

  it('only reports a checkbox mode for a selected Boolean checkbox', () => {
    component.updateItemControlExt('radio-button');
    expect(component.getControlNote()).toBe('');
    component.dataType = 'decimal';
    expect(component.getControlNote()).toBe('Unsupported controls note');
  });
});
