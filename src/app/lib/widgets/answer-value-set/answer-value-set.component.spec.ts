import { ComponentFixture, TestBed } from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {FormComponent, ObjectProperty} from '@lhncbc/ngx-schema-form';

import {CommonTestingModule, TestComponent} from '../../../testing/common-testing.module';
import { AnswerValueSetComponent } from './answer-value-set.component';

describe('AnswerValueSetComponent', () => {
  let component: AnswerValueSetComponent;
  let fixture: ComponentFixture<AnswerValueSetComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AnswerValueSetComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AnswerValueSetComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  xit('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Answer value set source changes', () => {
  CommonTestingModule.setupTestBedWithTestForm();

  it('switches the visible editor when the answer source changes externally', async () => {
    const fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = {type: 'object', properties: {
      __$answerOptionMethods: {type: 'string'},
      answerValueSet: {type: 'string', widget: {id: 'answer-value-set'}}
    }};
    fixture.componentInstance.model = {__$answerOptionMethods: 'snomed-value-set'};
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const form: FormComponent = fixture.debugElement.query(By.directive(FormComponent)).componentInstance;
    const source = (form.rootProperty as ObjectProperty).getProperty('__$answerOptionMethods');
    const host: HTMLElement = fixture.nativeElement.querySelector('lfb-answer-value-set');
    expect(host.querySelector('input[placeholder="Enter SNOMED ECL"]')).toBeTruthy();
    source.setValue('value-set', false);
    await fixture.whenStable();
    expect(host.querySelector('input[placeholder="Enter SNOMED ECL"]')).toBeNull();
    expect(host.querySelector('input[type="url"]')).toBeTruthy();
  });
});
