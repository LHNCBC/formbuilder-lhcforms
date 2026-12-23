import { ComponentFixture, TestBed } from '@angular/core/testing';

import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import {By} from '@angular/platform-browser';
import {FormComponent, ISchema, ObjectProperty} from '@lhncbc/ngx-schema-form';

const schema: ISchema = {
  type: 'object',
  properties: {
    fieldA: {
      enum: [
        'one',
        'two',
        'three',
        'four'
      ],
      type: 'string',
      title: 'Field A',
      widget: {
        id: 'lb-radio',
        layout: 'row',
        labelPosition: 'left',
        labelWidthClass: 'col-sm-2',
        controlWidthClass: 'col-sm-6'
      }
    },
  }
};

const model: any = {fieldA: 'two'};

describe('formProperty: lb-radio', () => {
  let fixture: ComponentFixture<TestComponent>;

  CommonTestingModule.setUpTestBed(TestComponent, true);

  beforeEach(() => {
    fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = schema;
    fixture.componentInstance.model = model;
    fixture.detectChanges();
  });

  it('should create', () => {
    const instance = fixture.componentInstance;
    expect(instance).toBeTruthy();
    // expect(instance.formProperty.value).toBe('two');
    let radioEl = fixture.debugElement.queryAll(By.css('input'))[1].nativeElement;
    expect(radioEl.checked).toBe(true);
    expect(instance.model.fieldA).toBe('two');
    radioEl = fixture.debugElement.queryAll(By.css('input'))[0].nativeElement;
    expect(radioEl.checked).toBe(false);
    radioEl.click();
    expect(radioEl.checked).toBe(true);
    expect(instance.model.fieldA).toBe('one');
  });
});

describe('Schema-form checkbox and radio updates', () => {
  CommonTestingModule.setupTestBedWithTestForm();

  for (const widget of ['checkbox', 'left-label-checkbox', 'boolean-radio', 'lb-radio']) {
    it(`reflects external selection changes in the ${widget} widget`, async () => {
      const fixture = TestBed.createComponent(TestComponent);
      const isLabelRadio = widget === 'lb-radio';
      const field: ISchema = isLabelRadio
        ? {type: 'string', enum: ['first', 'second'], widget: {id: widget}}
        : {type: 'boolean', widget: {id: widget}};
      fixture.componentInstance.schema = {type: 'object', properties: {choice: field}};
      fixture.componentInstance.model = {choice: isLabelRadio ? 'first' : false};
      fixture.autoDetectChanges();
      await fixture.whenStable();

      const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
      const property = (form.rootProperty as ObjectProperty).getProperty('choice');
      const host: HTMLElement = fixture.nativeElement;
      const radios = host.querySelectorAll<HTMLInputElement>('input[type="radio"]');
      if (widget === 'boolean-radio' || isLabelRadio) {
        expect(radios[0].checked).toBeTrue();
        expect(radios[1].checked).toBeFalse();
        property.setValue(isLabelRadio ? 'second' : true, false);
        await fixture.whenStable();
        expect(radios[0].checked).toBeFalse();
        expect(radios[1].checked).toBeTrue();
      } else {
        const checkbox = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
        expect(checkbox.checked).toBeFalse();
        property.setValue(null, false);
        await fixture.whenStable();
        expect(checkbox.indeterminate).toBeTrue();
        property.setValue(true, false);
        await fixture.whenStable();
        expect(checkbox.checked).toBeTrue();
        expect(checkbox.indeterminate).toBeFalse();
      }
    });
  }
});
