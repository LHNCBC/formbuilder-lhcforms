import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { AnswerOptionComponent } from './answer-option.component';
import { AnswerOptionService } from '../../../services/answer-option.service';
import { TableService } from '../../../services/table.service';
import { CommonTestingModule, TestComponent } from '../../../testing/common-testing.module';

describe('AnswerOptionComponent', () => {
  CommonTestingModule.setUpTestBedConfig({imports: [TestComponent], providers: [TableService]});

  it('updates the reference icon when only the item linkId changes', async () => {
    TestBed.inject(AnswerOptionService).addEnableWhenReference('source', 'target', 'Follow-up', 2);
    const fixture = TestBed.createComponent(TestComponent);
    fixture.componentInstance.schema = {type: 'object', properties: {
      linkId: {type: 'string'},
      type: {type: 'string'},
      repeats: {type: 'boolean'},
      answerOption: {
        type: 'array',
        widget: {id: 'answer-option', showLinkStatus: true, showFields: [{field: 'valueInteger'}]},
        items: {type: 'object', properties: {valueInteger: {type: 'integer'}}}
      }
    }};
    fixture.componentInstance.model = {
      linkId: 'source', type: 'integer', repeats: false, answerOption: [{valueInteger: 1}, {valueInteger: 2}]
    };
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const table = fixture.debugElement.query(By.directive(AnswerOptionComponent));
    const component: AnswerOptionComponent = table.componentInstance;
    const linkId = component.formProperty.findRoot().getProperty('linkId');
    const referenceIcon = () => table.nativeElement.querySelector('fa-icon#link');
    expect(referenceIcon()).not.toBeNull();

    linkId.setValue('renamed', false);
    await fixture.whenStable();
    expect(referenceIcon()).toBeNull();

    linkId.setValue('source', false);
    await fixture.whenStable();
    expect(referenceIcon()).not.toBeNull();
  });
});
