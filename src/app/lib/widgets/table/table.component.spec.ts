import { ComponentFixture, TestBed } from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {ArrayProperty, FormComponent, ObjectProperty} from '@lhncbc/ngx-schema-form';

import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import {TableService} from '../../../services/table.service';
import { TableComponent } from './table.component';

xdescribe('TableComponent', () => {
  let component: TableComponent;
  let fixture: ComponentFixture<TableComponent>;

  CommonTestingModule.setUpTestBed(TableComponent, true);

  beforeEach(() => {
    fixture = TestBed.createComponent(TableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Schema-form table row updates', () => {
  CommonTestingModule.setUpTestBedConfig({imports: [TestComponent], providers: [TableService]});

  it('renders external changes to nested object fields and array rows', async () => {
    const fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = {type: 'object', properties: {
      entries: {type: 'array', widget: {id: 'array'}, items: {
        type: 'object', widget: {id: 'lfb-object'}, properties: {text: {type: 'string'}}
      }}
    }};
    fixture.componentInstance.model = {entries: [{text: 'first'}]};
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
    const entries = (form.rootProperty as ObjectProperty).getProperty('entries') as ArrayProperty;
    const host: HTMLElement = fixture.nativeElement;
    const selector = 'lfb-array lfb-object input[type="text"]';
    expect(host.querySelector<HTMLInputElement>(selector)?.value).toBe('first');
    const second = entries.addItem({text: 'second'}) as ObjectProperty;
    await fixture.whenStable();
    const inputs = host.querySelectorAll<HTMLInputElement>(selector);
    expect(inputs.length).toBe(2);
    expect(inputs.item(1)?.value).toBe('second');
    second.getProperty('text').setValue('updated', false);
    await fixture.whenStable();
    expect(inputs.item(1)?.value).toBe('updated');
    entries.removeItem(second);
    await fixture.whenStable();
    expect(host.querySelectorAll(selector).length).toBe(1);
  });

  for (const widget of ['table', 'table-edit-row-in-dlg', 'identifier', 'contained']) {
    it(`renders rows added and removed externally in the ${widget} widget`, async () => {
      const fixture = TestBed.createComponent(TestComponent);
      const field = widget === 'identifier' ? 'use' : 'id';
      fixture.componentInstance.schema = {type: 'object', properties: {
        entries: {
          type: 'array', widget: {id: widget, showFields: [{field}]},
          items: {type: 'object', properties: {[field]: {type: 'string'}}}
        }
      }};
      fixture.componentInstance.model = {entries: [{[field]: 'first'}]};
      fixture.autoDetectChanges();
      await fixture.whenStable();

      const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
      const entries = (form.rootProperty as ObjectProperty).getProperty('entries') as ArrayProperty;
      const host: HTMLElement = fixture.nativeElement;
      const selector = 'tbody tr.lfb-table-row';
      expect(host.querySelectorAll(selector).length).toBe(1);
      const added = entries.addItem({[field]: 'second'});
      await fixture.whenStable();
      const rows = host.querySelectorAll(selector);
      expect(rows.length).toBe(2);
      const cell = rows.item(1)?.querySelector('td');
      if (widget === 'identifier' || widget === 'contained') {
        expect(cell?.textContent.trim()).toBe('second');
      } else {
        expect(cell?.querySelector('input')?.value).toBe('second');
      }
      entries.removeItem(added);
      await fixture.whenStable();
      expect(host.querySelectorAll(selector).length).toBe(1);
    });
  }
});
