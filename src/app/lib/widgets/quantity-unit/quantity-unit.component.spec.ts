import { ComponentFixture, TestBed } from '@angular/core/testing';

import { QuantityUnitComponent } from './quantity-unit.component';

describe('QuantityUnitComponent', () => {
  let component: QuantityUnitComponent;
  let fixture: ComponentFixture<QuantityUnitComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QuantityUnitComponent]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(QuantityUnitComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  xit('should create', () => {
    expect(component).toBeTruthy();
  });
});
