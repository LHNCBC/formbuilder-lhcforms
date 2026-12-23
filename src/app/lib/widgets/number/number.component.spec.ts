import { ComponentFixture, TestBed } from '@angular/core/testing';

import {FormComponent, ObjectProperty} from '@lhncbc/ngx-schema-form';
import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import {By} from '@angular/platform-browser';

describe('NumberComponent', () => {
  let component: TestComponent;
  let fixture: ComponentFixture<TestComponent>;

  CommonTestingModule.setUpTestBed(TestComponent, true);

  beforeEach(() => {
    fixture = TestBed.createComponent(TestComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  for (const widget of ['number', 'integer', 'positive-integer', 'unsigned-integer']) {
    it(`renders programmatic value changes for the ${widget} widget`, async () => {
      const isDecimal = widget === 'number';
      component.schema = {type: 'object', properties: {
        quantity: {type: isDecimal ? 'number' : 'integer', minimum: 1, widget: {id: widget}}
      }};
      component.model = {quantity: 2};
      fixture.autoDetectChanges();
      await fixture.whenStable();

      const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
      const property = (form.rootProperty as ObjectProperty).getProperty('quantity');
      const host: HTMLElement = fixture.nativeElement;
      const input = host.querySelector('input[type="number"]') as HTMLInputElement;
      expect(input.value).toBe('2');

      if (!isDecimal) {
        property.setValue(-1, false);
        await fixture.whenStable();
        expect(input.value).toBe('-1');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('minimum 1');
      }

      const nextValue = isDecimal ? 3.5 : 3;
      property.setValue(nextValue, false);
      await fixture.whenStable();
      expect(input.value).toBe(String(nextValue));
      expect(host.querySelector('[role="alert"]')).toBeNull();
    });
  }
});
