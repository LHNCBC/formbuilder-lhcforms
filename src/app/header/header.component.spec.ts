import { ComponentFixture, TestBed } from '@angular/core/testing';

import { HeaderComponent } from './header.component';
import {MatIconTestingModule} from '@angular/material/icon/testing';
import {LoginService} from '../services/login.service';

describe('HeaderComponent', () => {
  let component: HeaderComponent;
  let fixture: ComponentFixture<HeaderComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HeaderComponent, MatIconTestingModule],
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(HeaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('updates the visible profile when the login service emits', async () => {
    fixture.componentRef.setInput('isFirebaseEnabled', true);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const header: HTMLElement = fixture.nativeElement;
    expect(header.textContent).toContain('Sign in');

    const loginService = TestBed.inject(LoginService);
    loginService.service$.next({event: 'signedIn', userProfile: {displayName: 'Test User'}});
    await fixture.whenStable();
    expect(header.textContent).toContain('Test User');

    loginService.service$.next({event: 'signedOut', userProfile: {}});
    await fixture.whenStable();
    expect(header.textContent).toContain('Sign in');
    expect(header.textContent).not.toContain('Test User');
  });
});
