import {TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {FormComponent, ObjectProperty} from '@lhncbc/ngx-schema-form';
import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import {DateUtil} from '../../date-util';
import { DateRangeComponent } from './date-range.component';

describe('DateRangeComponent', () => {
  it('should be defined', () => {
    expect(DateRangeComponent).toBeTruthy();
  });
});

describe('Date and time model updates', () => {
  CommonTestingModule.setupTestBedWithTestForm();

  for (const widget of ['datetime', 'instant']) {
    it(`renders a new timestamp in the ${widget} input`, async () => {
      const fixture = TestBed.createComponent(TestComponent);
      const initial = '2025-05-10T15:30:00Z';
      const replacement = '2026-07-12T16:45:01Z';
      fixture.componentInstance.schema = {type: 'object', properties: {
        timestamp: {type: 'string', widget: {id: widget}}
      }};
      fixture.componentInstance.model = {timestamp: initial};
      fixture.autoDetectChanges();
      await fixture.whenStable();

      const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
      const property = (form.rootProperty as ObjectProperty).getProperty('timestamp');
      const input: HTMLInputElement = fixture.nativeElement.querySelector('input.form-control');
      expect(input.value).toBe(DateUtil.formatToLocal(DateUtil.parseISOToDateTime(initial)));
      property.setValue(replacement, false);
      await fixture.whenStable();
      expect(input.value).toBe(DateUtil.formatToLocal(DateUtil.parseISOToDateTime(replacement)));
    });
  }

  it('shows and clears the range error when the end date changes externally', async () => {
    const fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = {type: 'object', properties: {
      period: {type: 'object', widget: {id: 'date-range'}, properties: {
        start: {type: 'string'}, end: {type: 'string'}
      }}
    }};
    fixture.componentInstance.model = {period: {start: '2026-02-01', end: '2026-02-05'}};
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
    const end = (form.rootProperty as ObjectProperty).getProperty('period/end');
    const host: HTMLElement = fixture.nativeElement.querySelector('lfb-date-range');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    end.setValue('2026-01-01', false);
    await fixture.whenStable();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('End date must be on or after start date');
    end.setValue('2026-03-01', false);
    await fixture.whenStable();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

