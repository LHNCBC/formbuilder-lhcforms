import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UnitsComponent } from './units.component';

xdescribe('UnitsComponent', () => {
  let component: UnitsComponent;
  let fixture: ComponentFixture<UnitsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UnitsComponent]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(UnitsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
