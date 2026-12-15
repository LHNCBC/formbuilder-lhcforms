import {ComponentFixture, TestBed} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { AutoCompleteComponent } from './auto-complete.component';
import {CommonTestingModule} from '../../../testing/common-testing.module';

describe('AutoCompleteComponent', () => {
  let component: AutoCompleteComponent;
  let fixture: ComponentFixture<AutoCompleteComponent>;

  CommonTestingModule.setUpTestBed(AutoCompleteComponent, true);

  beforeEach(() => {
    fixture = TestBed.createComponent(AutoCompleteComponent);
    component = fixture.componentInstance;
    component.options = {
      acOptions: {
        toolTip: 'Test placeholder',
        matchListValue: true,
        maxSelect: 1,
        sort: false,
        autocomp: true,
      },
      fhirOptions: {
        // fhirServer: 'https://clinicaltables.nlm.nih.gov/fhir/R4',
        // valueSetUri: 'http://clinicaltables.nlm.nih.gov/fhir/R4/ValueSet/conditions',
        fhirServer: 'https://a.com/fhir',
        valueSetUri: 'http://a.com/fhir/ValueSet/vs1',
        operation: '$expand',
        count: 7
      }
    };
  });

  it('should create', () => {
    fixture.detectChanges();
    // @ts-ignore
    expect(component).toBeTruthy();
  });

  it('displays an externally replaced coding and clears the selection when the model is removed', async () => {
    fixture.componentRef.setInput('model', {code: 'one', display: 'First'});
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(input.value).toBe('First');

    fixture.componentRef.setInput('model', {code: 'two'});
    await fixture.whenStable();
    expect(input.value).toBe('two');
    expect(component.autoComp.getSelectedCodes()).toEqual(['two']);

    fixture.componentRef.setInput('model', null);
    await fixture.whenStable();
    expect(input.value).toBe('');
    expect(component.autoComp.getSelectedCodes()).toEqual([]);
  });
});
