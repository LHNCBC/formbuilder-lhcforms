import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgbModalConfig } from '@ng-bootstrap/ng-bootstrap';

import { LfbSpinnerComponent } from './lfb-spinner.component';

describe('LfbSpinnerComponent', () => {
  let component: LfbSpinnerComponent;
  let fixture: ComponentFixture<LfbSpinnerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ LfbSpinnerComponent ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(LfbSpinnerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens and closes the loading dialog when show changes', async () => {
    TestBed.inject(NgbModalConfig).animation = false;
    fixture.autoDetectChanges();
    fixture.componentRef.setInput('show', false);
    await fixture.whenStable();

    const statusSelector = '.lfb-spinner [role="status"]';
    expect(document.querySelector(statusSelector)).toBeNull();

    fixture.componentRef.setInput('show', true);
    await fixture.whenStable();
    expect(document.querySelector(statusSelector)?.textContent.trim()).toBe('Loading...');

    fixture.componentRef.setInput('show', false);
    await fixture.whenStable();
    expect(document.querySelector(statusSelector)).toBeNull();
  });
});
