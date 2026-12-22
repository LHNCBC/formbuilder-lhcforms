import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BooleanControlledComponent } from './boolean-controlled.component';
import {FormsModule} from '@angular/forms';
import {AppModule} from '../../../app.module';

describe('BooleanControlledComponent', () => {
  let component: BooleanControlledComponent;
  let fixture: ComponentFixture<BooleanControlledComponent>;

  beforeEach((() => {
    TestBed.configureTestingModule({
      imports: [FormsModule, AppModule, BooleanControlledComponent]
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(BooleanControlledComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('updates the selected radio button and label when the inputs change', async () => {
    fixture.autoDetectChanges();
    fixture.componentRef.setInput('bool', false);
    fixture.componentRef.setInput('label', 'Enable restrictions');
    await fixture.whenStable();

    const host: HTMLElement = fixture.nativeElement;
    const no = host.querySelector<HTMLInputElement>('input[id^="booleanControlled_No"]');
    const yes = host.querySelector<HTMLInputElement>('input[id^="booleanControlled_Yes"]');
    const label = host.querySelector('lfb-label label');
    expect(no.checked).toBeTrue();
    expect(yes.checked).toBeFalse();
    expect(label.textContent.trim()).toBe('Enable restrictions');

    fixture.componentRef.setInput('bool', true);
    fixture.componentRef.setInput('label', 'Enable variables');
    await fixture.whenStable();

    expect(no.checked).toBeFalse();
    expect(yes.checked).toBeTrue();
    expect(label.textContent.trim()).toBe('Enable variables');
  });
});
