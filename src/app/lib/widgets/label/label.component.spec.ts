import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LabelComponent } from './label.component';

describe('LabelComponent', () => {
  let component: LabelComponent;
  let fixture: ComponentFixture<LabelComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ LabelComponent ]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(LabelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('updates the label text and its control association when the inputs change', async () => {
    fixture.autoDetectChanges();
    fixture.componentRef.setInput('title', 'Code');
    fixture.componentRef.setInput('for', 'code');
    fixture.componentRef.setInput('labelId', 'code-label');
    await fixture.whenStable();

    const host: HTMLElement = fixture.nativeElement;
    const label = host.querySelector('label');
    expect(label.textContent.trim()).toBe('Code');
    expect(label.htmlFor).toBe('code');
    expect(label.id).toBe('code-label');

    fixture.componentRef.setInput('title', 'Display');
    fixture.componentRef.setInput('for', 'display');
    fixture.componentRef.setInput('labelId', 'display-label');
    await fixture.whenStable();

    expect(label.textContent.trim()).toBe('Display');
    expect(label.htmlFor).toBe('display');
    expect(label.id).toBe('display-label');
  });
});
