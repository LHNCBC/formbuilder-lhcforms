import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MessageDlgComponent, MessageType } from './message-dlg.component';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';

describe('MessageDlgComponent', () => {
  let component: MessageDlgComponent;
  let fixture: ComponentFixture<MessageDlgComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MessageDlgComponent],
      providers: [NgbActiveModal]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(MessageDlgComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('should use the message type from options', () => {
    fixture.componentRef.setInput('options', {
      title: 'Compatibility warning',
      message: 'Some subject types are not valid.',
      type: MessageType.WARNING
    });

    fixture.detectChanges();

    const header = fixture.nativeElement.querySelector('.modal-header');
    expect(component.type).toBe(MessageType.WARNING);
    expect(header.classList).toContain('bg-warning');
    expect(header.classList).not.toContain('bg-primary');
  });
});
