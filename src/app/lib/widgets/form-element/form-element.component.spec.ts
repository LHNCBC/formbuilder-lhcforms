import { ComponentFixture, TestBed } from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {FormComponent, ObjectProperty} from '@lhncbc/ngx-schema-form';

import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import { AppFormElementComponent } from './form-element.component';

describe('FormElementComponent', () => {
  let component: AppFormElementComponent;
  let fixture: ComponentFixture<AppFormElementComponent>;

  CommonTestingModule.setUpTestBed(AppFormElementComponent, true);

  beforeEach(() => {
    fixture = TestBed.createComponent(AppFormElementComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.componentRef.setInput(
      'formProperty',
      CommonTestingModule.createProperty({type: 'string'}, 'value')
    );
    fixture.detectChanges();

    expect(component).toBeTruthy();
  });

  it('should not fail when the form property is temporarily unavailable', () => {
    expect(() => fixture.detectChanges()).not.toThrow();

    fixture.componentRef.setInput(
      'formProperty',
      CommonTestingModule.createProperty({type: 'string'}, 'value')
    );

    expect(() => fixture.detectChanges()).not.toThrow();
  });

  it('updates validation classes when the same property changes', async () => {
    const property = CommonTestingModule.createProperty({type: 'string', minLength: 2}, 'valid');
    fixture.componentRef.setInput('formProperty', property);
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.lfb-hover-scope');
    expect(wrapper.classList.contains('has-success')).toBeTrue();
    property.setValue('x', false);
    await fixture.whenStable();
    expect(wrapper.classList.contains('has-error')).toBeTrue();
    property.setValue('valid', false);
    await fixture.whenStable();
    expect(wrapper.classList.contains('has-error')).toBeFalse();
  });
});

describe('Schema layout updates', () => {
  CommonTestingModule.setupTestBedWithTestForm();

  for (const widget of ['grid', 'row-layout', 'left-label-form-group']) {
    it(`shows and hides a conditional field in the ${widget} when its sibling changes`, async () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.componentInstance.schema = {
        type: 'object',
        widget: {id: widget, showFields: ['mode', 'detail']},
        formLayout: {targetPage: 'itemLevel', basic: [{fields: ['mode', 'detail']}]},
        properties: {
          mode: {type: 'string'},
          detail: {type: 'string', placeholder: 'Detail', visibleIf: {mode: ['show']}}
        }
      };
      fixture.componentInstance.model = {mode: 'hide'};
      fixture.autoDetectChanges();
      await fixture.whenStable();

      const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
      const root = form.rootProperty as ObjectProperty;
      const layout: HTMLElement = fixture.nativeElement.querySelector(`lfb-${widget}`);
      const selector = 'input[placeholder="Detail"]';
      expect(layout.querySelector(selector)).toBeNull();
      root.getProperty('mode').setValue('show', false);
      await fixture.whenStable();
      root.getProperty('detail').setValue('new detail', false);
      await fixture.whenStable();
      expect(layout.querySelector<HTMLInputElement>(selector)?.value).toBe('new detail');
      root.getProperty('mode').setValue('hide', false);
      await fixture.whenStable();
      expect(layout.querySelector(selector)).toBeNull();
    });
  }
});
