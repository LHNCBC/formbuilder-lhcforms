import { TestBed } from '@angular/core/testing';

import { ValidationService } from './validation.service';
import { FormService } from './form.service';
import { HttpClientTestingModule } from '@angular/common/http/testing';

describe('ValidationService', () => {
  let service: ValidationService;
  let formServiceSpy = jasmine.createSpyObj('FormService', ['getTreeNodeById', 'updateValidationStatus', 'getTreeNodeByLinkId', 'updateLinkIdForLinkIdTracker', 'treeNodeHasDuplicateLinkIdByLinkIdTracker'  ]);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        ValidationService,
        { provide: FormService, useValue: formServiceSpy }
      ]
    });
    service = TestBed.inject(ValidationService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should retain duplicate restriction status during background validation and clear it after correction', () => {
    formServiceSpy.getTreeNodeById.and.returnValue(null);
    formServiceSpy.updateValidationStatus.calls.reset();
    const item = {id: 'probe', linkId: 'probe', type: 'string', restrictions: [
      {operator: 'maxLength', value: '40'}, {operator: 'maxLength', value: '7'}
    ]};
    const errors = service.validateRestrictions(item);
    expect(errors.length).toBe(2);
    const duplicateStatus = () => formServiceSpy.updateValidationStatus.calls.allArgs()
      .filter(args => args[2] === 'restrictionDuplicates');
    expect(duplicateStatus()[0][3]).toEqual(errors);
    formServiceSpy.updateValidationStatus.calls.reset();
    service.validateRestrictions({id: 'probe', linkId: 'probe', type: 'string', maxLength: 40}, false);
    expect(duplicateStatus()).toEqual([]);
    item.restrictions.pop();
    expect(service.validateRestrictions(item)).toBeNull();
    expect(duplicateStatus()).toEqual([['probe', 'probe', 'restrictionDuplicates', null]]);
  });
});
