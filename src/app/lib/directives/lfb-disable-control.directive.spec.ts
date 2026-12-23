import { LfbDisableControlDirective } from './lfb-disable-control.directive';
import {ComponentFixture, TestBed} from "@angular/core/testing";
import {Component, DebugElement, Input} from "@angular/core";
import {By} from "@angular/platform-browser";
import {FormControl, FormsModule, ReactiveFormsModule} from "@angular/forms";

@Component({
  template: `<input [lfbDisableControl]="isDisabled" [formControl]="control" />`,
  imports: [LfbDisableControlDirective, ReactiveFormsModule]
})
class TestHostComponent {
  @Input() isDisabled = true;
  control = new FormControl();
}

describe('LfbDisableControlDirective', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let debugElement: DebugElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent, FormsModule, ReactiveFormsModule],
    }).compileComponents();
    fixture = TestBed.createComponent(TestHostComponent);
    debugElement = fixture.debugElement.query(By.directive(LfbDisableControlDirective));
  });

  it('should create an instance', () => {
    fixture.detectChanges();
    expect(debugElement.nativeElement.disabled).toBe(true);
    fixture.componentRef.setInput('isDisabled', false);
    fixture.detectChanges();
    expect(debugElement.nativeElement.disabled).toBe(false);
    fixture.componentRef.setInput('isDisabled', true);
    fixture.detectChanges();
    expect(debugElement.nativeElement.disabled).toBe(true);
  });
});
