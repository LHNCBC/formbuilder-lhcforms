import {TestBed} from '@angular/core/testing';
import {AUTOSAVE_DB_NAME} from './autosave-storage.service';
import {SessionLockService} from './session-lock.service';

describe('SessionLockService', () => {
  let prefix: string;
  let services: SessionLockService[];

  /**
   * Create a service as another session of the app, sharing the database name of the test.
   *
   * @returns New service, destroyed after the test unless destroyed by the test.
   */
  function createSession(): SessionLockService {
    const service = TestBed.runInInjectionContext(() => new SessionLockService());
    services.push(service);
    return service;
  }

  /**
   * Wait until a condition is met.
   *
   * @param condition - Condition to check.
   * @param description - Description of the condition, for the failure message.
   * @returns Promise resolved when the condition is met, or rejected after 3 seconds.
   */
  async function waitFor(condition: () => boolean, description: string): Promise<void> {
    const deadline = Date.now() + 3000;
    while(!condition()) {
      if(Date.now() > deadline) {
        throw new Error(`Timed out waiting for ${description}.`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /**
   * Hold a session lock directly, as a session that does not send messages, e.g. one whose
   * page crashes later.
   *
   * @param name - Lock name.
   * @returns Function releasing the lock, and a promise resolved when the lock is held.
   */
  function holdLock(name: string): {held: Promise<void>, release: () => void} {
    let release: () => void;
    let resolveHeld: () => void;
    const held = new Promise<void>((resolve) => resolveHeld = resolve);
    navigator.locks.request(name, () => {
      resolveHeld();
      return new Promise<void>((resolve) => release = resolve);
    });
    return {held, release: () => release()};
  }

  beforeEach(() => {
    prefix = `${TestBed.inject(AUTOSAVE_DB_NAME)}-session-`;
    services = [];
  });

  afterEach(() => {
    services.forEach((service) => service.ngOnDestroy());
  });

  describe('with Web Locks', () => {
    it('should count the other sessions as they open and close', async () => {
      const first = createSession();
      await first.start();
      expect(first.mode).toBe('locks');
      expect(first.otherSessionCount()).toBe(0);

      const second = createSession();
      await second.start();
      expect(second.otherSessionCount()).toBe(1);
      await waitFor(() => first.otherSessionCount() === 1, 'the first session to count the second');

      const third = createSession();
      await third.start();
      expect(third.otherSessionCount()).toBe(2);
      await waitFor(() => first.otherSessionCount() === 2 && second.otherSessionCount() === 2,
        'the sessions to count the third');

      second.ngOnDestroy();
      await waitFor(() => first.otherSessionCount() === 1 && third.otherSessionCount() === 1,
        'the sessions to stop counting the second');
    });

    it('should count a session that sends no messages until its lock is released', async () => {
      const other = holdLock(`${prefix}crashing`);
      await other.held;
      const session = createSession();
      await session.start();
      expect(session.otherSessionCount()).toBe(1);

      other.release();
      await waitFor(() => session.otherSessionCount() === 0, 'the released lock to be uncounted');
    });

    it('should ignore the locks of another database and the requests awaiting a release', async () => {
      const dbName = TestBed.inject(AUTOSAVE_DB_NAME);
      const otherDb = holdLock(`${dbName}0-session-other`);
      await otherDb.held;
      const session = createSession();
      await session.start();
      // Each session queues a shared request on the lock of the other.
      const other = createSession();
      await other.start();
      await waitFor(() => session.otherSessionCount() === 1, 'the other session to be counted');
      expect(other.otherSessionCount()).toBe(1);
      otherDb.release();
    });

    it('should release its lock when destroyed, also while starting', async () => {
      const session = createSession();
      await session.start();
      session.ngOnDestroy();
      const starting = createSession();
      const started = starting.start();
      starting.ngOnDestroy();
      await started;

      // The browser releases a lock asynchronously after its callback promise settles.
      let held: LockInfo[] = [];
      const deadline = Date.now() + 3000;
      do {
        held = ((await navigator.locks.query()).held ?? []).filter((lock) => lock.name.startsWith(prefix));
      } while(held.length && Date.now() < deadline && await new Promise((resolve) => setTimeout(resolve, 10, true)));
      expect(held).toEqual([]);
    });
  });

  describe('without Web Locks', () => {
    beforeEach(() => {
      spyOnProperty(navigator, 'locks').and.returnValue(undefined);
    });

    it('should count the other sessions with BroadcastChannel messages', async () => {
      const first = createSession();
      await first.start();
      expect(first.mode).toBe('channel');
      const second = createSession();
      await second.start();
      await waitFor(() => first.otherSessionCount() === 1 && second.otherSessionCount() === 1,
        'the sessions to count each other');

      second.ngOnDestroy();
      await waitFor(() => first.otherSessionCount() === 0, 'the closed session to be uncounted');
    });

    it('should be uncounted while its page is hidden, and counted again when shown', async () => {
      const first = createSession();
      await first.start();
      const second = createSession();
      await second.start();
      await waitFor(() => first.otherSessionCount() === 1, 'the second session to be counted');

      second['onPageHide']();
      expect(second.otherSessionCount()).toBe(0);
      await waitFor(() => first.otherSessionCount() === 0, 'the hidden session to be uncounted');
      second['onPageShow']({persisted: true} as PageTransitionEvent);
      await waitFor(() => first.otherSessionCount() === 1 && second.otherSessionCount() === 1,
        'the shown session to be counted again');
    });

    it('should retire an unresponsive peer while retaining a peer that replies', async () => {
      const first = createSession();
      const second = createSession();
      await first.start();
      await second.start();
      const crashed = new BroadcastChannel(prefix);
      crashed.postMessage({type: 'hello', from: 'crashing-peer'});
      try {
        await waitFor(() => first.otherSessionCount() === 2, 'both peers to be counted');
        crashed.close();
        first['onPageShow']({persisted: true} as PageTransitionEvent);
        expect(first.otherSessionCount()).toBe(2);
        await waitFor(() => first.otherSessionCount() === 1, 'the unresponsive peer to expire');
        second.ngOnDestroy();
        await waitFor(() => first.otherSessionCount() === 0, 'the peer that replied to leave');
      }
      finally {
        crashed.close();
      }
    });

    it('should detect nothing when BroadcastChannel is not available either', async () => {
      const original = window.BroadcastChannel;
      (window as any).BroadcastChannel = undefined;
      try {
        const session = createSession();
        await session.start();
        expect(session.mode).toBe('none');
        expect(session.otherSessionCount()).toBe(0);
      }
      finally {
        window.BroadcastChannel = original;
      }
    });
  });

  it('should fall back to BroadcastChannel when the lock cannot be requested', async () => {
    spyOn(navigator.locks, 'request').and.rejectWith(new DOMException('Denied', 'SecurityError'));
    const warn = spyOn(console, 'warn');
    const session = createSession();
    await session.start();

    expect(session.mode).toBe('channel');
    expect(warn).toHaveBeenCalledWith('Unable to detect other sessions with Web Locks.', jasmine.any(DOMException));
  });
});
