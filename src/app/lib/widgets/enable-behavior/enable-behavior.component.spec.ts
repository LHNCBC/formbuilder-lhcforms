import { ComponentFixture, TestBed } from '@angular/core/testing';
import {By} from '@angular/platform-browser';

import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import { EnableBehaviorComponent } from './enable-behavior.component';

xdescribe('EnableBehaviorComponent', () => {
  let component: EnableBehaviorComponent;
  let fixture: ComponentFixture<EnableBehaviorComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [EnableBehaviorComponent]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(EnableBehaviorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Optional disabled-display selection', () => {
  CommonTestingModule.setupTestBedWithTestForm();

  it('updates the default radio when the selected value or disabled state changes externally', async () => {
    const fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = {type: 'object', properties: {
      disabledDisplay: {type: 'string', enum: ['hidden', 'protected'],
        widget: {id: 'enable-behavior', emptyOptionLabel: 'Use renderer default'}}
    }};
    fixture.componentInstance.model = {disabledDisplay: 'protected'};
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const widget: EnableBehaviorComponent = fixture.debugElement.query(By.directive(EnableBehaviorComponent)).componentInstance;
    const radio: HTMLInputElement = fixture.nativeElement.querySelector('input[id$=".empty"]');
    expect(radio.checked).toBeFalse();
    widget.formProperty.setValue(null, false);
    await fixture.whenStable();
    expect(radio.checked).toBeTrue();
    widget.formProperty.setValue('hidden', false);
    await fixture.whenStable();
    expect(radio.checked).toBeFalse();
    widget.control.disable();
    await fixture.whenStable();
    expect(radio.disabled).toBeTrue();
  });
});
