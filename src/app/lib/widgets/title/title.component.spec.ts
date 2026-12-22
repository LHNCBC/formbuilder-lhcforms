import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TitleComponent } from './title.component';
import {MatIconModule} from '@angular/material/icon';
import {MatIconTestingModule} from '@angular/material/icon/testing';

describe('TitleComponent', () => {
  let component: TitleComponent;
  let fixture: ComponentFixture<TitleComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        MatIconModule,
        MatIconTestingModule,
        TitleComponent
      ],
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TitleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('updates the title and tooltip when the inputs change', async () => {
    fixture.autoDetectChanges();
    fixture.componentRef.setInput('title', 'Code');
    await fixture.whenStable();

    const host: HTMLElement = fixture.nativeElement;
    expect(host.textContent.trim()).toBe('Code');
    expect(host.querySelector('[aria-label]')).toBeNull();

    fixture.componentRef.setInput('title', 'Display');
    fixture.componentRef.setInput('helpMessage', 'Text shown to the user');
    await fixture.whenStable();

    expect(host.textContent.trim()).toBe('Display');
    expect(host.querySelector('[aria-label]')?.getAttribute('aria-label'))
      .toBe('Tooltip for Display: Text shown to the user');
  });
});
