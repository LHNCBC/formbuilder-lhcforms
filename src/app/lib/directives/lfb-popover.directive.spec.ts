import {ComponentFixture, TestBed} from "@angular/core/testing";
import { LfbPopoverDirective } from './lfb-popover.directive';
import {Component, Input, ViewChild} from "@angular/core";
import {By} from "@angular/platform-browser";

@Component({
  template: `
    <button lfbPopover #lfbPopover="lfbPopover"
      [lfbPopoverTitle]="title" [lfbPopoverContent]="content">Button with popover</button>`,
  imports: [
    LfbPopoverDirective
  ]
}) class TestHostComponent{
  @Input() title = 'Help';
  @Input() content = 'First message';
  @ViewChild('lfbPopover', {static: false, read: LfbPopoverDirective}) lfbPopover: LfbPopoverDirective;
}

describe('LfbPopoverDirective', () => {
  let fixture: ComponentFixture<TestHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LfbPopoverDirective]
    }).compileComponents();
  });
  beforeEach(async () => {
    fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
  });

  it('should create an instance', () => {
    const directiveEl = fixture.debugElement.query(By.directive(LfbPopoverDirective));
    expect(directiveEl).toBeTruthy();
  });

  it('updates the open popover when its title and content change', () => {
    const host = fixture.componentInstance;
    host.lfbPopover.open();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.popover-body').textContent).toBe('First message');

    fixture.componentRef.setInput('title', 'Updated help');
    fixture.componentRef.setInput('content', 'Second message');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.popover-header').textContent).toBe('Updated help');
    expect(fixture.nativeElement.querySelector('.popover-body').textContent).toBe('Second message');
  });
});
