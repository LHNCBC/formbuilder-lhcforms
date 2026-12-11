/**
 * Detection of the other sessions of the app in the same browser, which share the autosaved
 * form, so that the user can be warned that the sessions overwrite each other's form.
 */
import {Injectable, OnDestroy, inject, signal} from '@angular/core';
import {AUTOSAVE_DB_NAME} from './autosave-storage.service';

/**
 * How the other sessions are detected:
 * - 'locks': with the Web Locks API, which requires a secure context (HTTPS or localhost).
 * - 'channel': with BroadcastChannel messages, if Web Locks is not available. A session whose
 *   page is frozen by the browser, e.g. in a hidden tab, may not reply to a presence check.
 * - 'none': not detected, because neither API is available.
 */
export type SessionDetectionMode = 'locks' | 'channel' | 'none';

/**
 * Message about a session on the BroadcastChannel:
 * - 'hello': the sender has started or is shown again; sessions using the channel reply
 *   'present' to it, and sessions using Web Locks check the locks again.
 * - 'present': the sender, to which the message is addressed, is open.
 * - 'bye': the sender is closed or hidden.
 */
interface SessionMessage {
  type: 'hello' | 'present' | 'bye';
  from: string;
  to?: string;
}

/**
 * Count the other sessions of the app in this browser that share the autosaved form, i.e.
 * those of the same origin, browser profile and storage partition, like the autosave storage.
 *
 * With Web Locks, each session holds an exclusive lock named after its own id from start()
 * until the page is closed, when the browser releases it, even if the page crashes. The other
 * sessions are found with navigator.locks.query(), and a shared request is queued for each of
 * their locks, so that this session is notified when they are closed. The 'hello' message on
 * the BroadcastChannel notifies the sessions of a new one. Without Web Locks, the sessions
 * announce themselves with BroadcastChannel messages only.
 */
@Injectable({
  providedIn: 'root'
})
export class SessionLockService implements OnDestroy {
  private static readonly REPLY_TIMEOUT_MS = 1000;
  private static readonly PRESENCE_CHECK_INTERVAL_MS = 15000;

  // Prefix of the session lock names and name of the channel, ending with '-', so that it is
  // not a prefix of the lock names of another database, e.g. of another unit test.
  private readonly prefix = `${inject(AUTOSAVE_DB_NAME)}-session-`;
  private readonly id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  private readonly _otherSessionCount = signal(0);
  /** Number of the other open sessions of the app in this browser. */
  readonly otherSessionCount = this._otherSessionCount.asReadonly();
  private _mode: SessionDetectionMode | null = null;
  private startPromise: Promise<void> | null = null;
  private readonly abortController = new AbortController();
  private releaseOwnLock: (() => void) | null = null;
  private channel: BroadcastChannel | null = null;
  // Lock names of the other sessions whose release is awaited ('locks' mode).
  private readonly watched = new Set<string>();
  // Ids of the other sessions ('channel' mode).
  private readonly others = new Set<string>();
  private awaitingPresence: Set<string> | null = null;
  private replyTimer: ReturnType<typeof setTimeout>;
  private presenceInterval: ReturnType<typeof setInterval>;
  private refreshRunning = false;
  private refreshAgain = false;

  /**
   * Handle a message of another session on the BroadcastChannel.
   *
   * @param event - Message event.
   */
  private readonly onMessage = (event: MessageEvent<SessionMessage>) => this.handleMessage(event.data);

  /** Announce this session again when the page becomes visible. */
  private readonly onVisibilityChange = () => {
    if(document.visibilityState === 'visible') {
      this.announce();
    }
  };

  /**
   * Announce this session again when the page is restored from the back/forward cache.
   *
   * @param event - Page show event; persisted is true when the page comes from the cache.
   */
  private readonly onPageShow = (event: PageTransitionEvent) => {
    if(event.persisted) {
      this.announce();
    }
  };

  /**
   * Without Web Locks, tell the other sessions that this one is closed or hidden in the
   * back/forward cache, and forget them; they are counted again if the page is shown.
   */
  private readonly onPageHide = () => {
    if(this._mode === 'channel') {
      this.post({type: 'bye', from: this.id});
      clearTimeout(this.replyTimer);
      this.awaitingPresence = null;
      this.others.clear();
      this._otherSessionCount.set(0);
    }
  };


  /**
   * Get how the other sessions are detected.
   *
   * @returns Detection mode, or null before start() has finished.
   */
  get mode(): SessionDetectionMode | null {
    return this._mode;
  }


  /**
   * Start counting the other sessions, and make this session known to them, until the page is
   * closed or the service is destroyed. Calling it again has no effect. Errors of the browser
   * APIs are logged, and detection then falls back to the next mode.
   *
   * @returns Promise resolved when the detection mode is set and the sessions open at the
   *   time are counted (with Web Locks) or asked to reply (with BroadcastChannel).
   */
  start(): Promise<void> {
    if(!this.startPromise) {
      this.startPromise = this.doStart();
    }
    return this.startPromise;
  }


  /**
   * Stop the detection, and release this session's lock or tell the other sessions that this
   * session is closed.
   */
  ngOnDestroy(): void {
    this.onPageHide();
    clearInterval(this.presenceInterval);
    this.abortController.abort();
    this.releaseOwnLock?.();
    this.releaseOwnLock = null;
    this.channel?.removeEventListener('message', this.onMessage);
    this.channel?.close();
    this.channel = null;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pageshow', this.onPageShow);
    window.removeEventListener('pagehide', this.onPageHide);
  }


  /**
   * Choose the detection mode, set up its listeners, and announce this session.
   */
  private async doStart(): Promise<void> {
    this.channel = this.openChannel();
    const locked = await this.acquireOwnLock();
    if(this.abortController.signal.aborted) {
      this.releaseOwnLock?.();
      return;
    }
    this._mode = locked ? 'locks' : this.channel ? 'channel' : 'none';
    if(this._mode === 'none') {
      return;
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pageshow', this.onPageShow);
    if(this._mode === 'channel') {
      window.addEventListener('pagehide', this.onPageHide);
      this.presenceInterval = setInterval(() => {
        if(document.visibilityState === 'visible' && this.others.size) {
          this.announce();
        }
      }, SessionLockService.PRESENCE_CHECK_INTERVAL_MS);
    }
    this.post({type: 'hello', from: this.id});
    if(this._mode === 'locks') {
      await this.refresh();
    }
  }


  /**
   * Open the BroadcastChannel of the sessions.
   *
   * @returns The channel, or null if BroadcastChannel is not available.
   */
  private openChannel(): BroadcastChannel | null {
    if(typeof BroadcastChannel === 'undefined') {
      return null;
    }
    try {
      const channel = new BroadcastChannel(this.prefix);
      channel.addEventListener('message', this.onMessage);
      return channel;
    }
    catch(error) {
      console.warn('Unable to detect other sessions with BroadcastChannel.', error);
      return null;
    }
  }


  /**
   * Hold the exclusive lock of this session until releaseOwnLock() is called or the page is
   * closed.
   *
   * @returns Promise resolved with true when the lock is held, or false if Web Locks is not
   *   available, fails, e.g. in a sandboxed iframe, or the service is destroyed meanwhile.
   */
  private acquireOwnLock(): Promise<boolean> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if(!locks?.request) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      locks.request(this.prefix + this.id, {signal: this.abortController.signal}, () => {
        resolve(true);
        return new Promise<void>((release) => this.releaseOwnLock = release);
      }).catch((error) => {
        if(!this.abortController.signal.aborted) {
          console.warn('Unable to detect other sessions with Web Locks.', error);
        }
        resolve(false);
      });
    });
  }


  /**
   * Announce this session again, e.g. after the page was hidden or frozen, when messages of
   * the other sessions may have been missed. In channel mode keep peers counted until they
   * have had time to reply. With Web Locks, check the locks again.
   */
  private announce(): void {
    if(this._mode === 'locks') {
      this.post({type: 'hello', from: this.id});
      this.refresh();
    }
    else if(this._mode === 'channel' && !this.awaitingPresence) {
      const awaitingPresence = new Set(this.others);
      this.awaitingPresence = awaitingPresence;
      this.post({type: 'hello', from: this.id});
      this.replyTimer = setTimeout(() => {
        awaitingPresence.forEach((id) => this.others.delete(id));
        this.awaitingPresence = null;
        this._otherSessionCount.set(this.others.size);
      }, SessionLockService.REPLY_TIMEOUT_MS);
    }
  }


  /**
   * Count the exclusive session locks held by the other sessions, and await their release.
   * Calls made while counting are combined into one more count afterwards.
   *
   * @returns Promise resolved when counted. Errors are logged.
   */
  private async refresh(): Promise<void> {
    if(this.refreshRunning) {
      this.refreshAgain = true;
      return;
    }
    this.refreshRunning = true;
    try {
      do {
        this.refreshAgain = false;
        const {held = []} = await navigator.locks.query();
        if(this.abortController.signal.aborted) {
          return;
        }
        // The shared locks are the requests of the sessions awaiting the release of a lock.
        const names = new Set(held
          .filter((lock) => lock.mode === 'exclusive' && lock.name?.startsWith(this.prefix))
          .map((lock) => lock.name)
          .filter((name) => name !== this.prefix + this.id));
        this._otherSessionCount.set(names.size);
        names.forEach((name) => this.watch(name));
      } while(this.refreshAgain);
    }
    catch(error) {
      console.warn('Unable to count the other sessions with Web Locks.', error);
    }
    finally {
      this.refreshRunning = false;
    }
  }


  /**
   * Count the sessions again when the session holding the lock is closed. The shared request
   * is granted only after the exclusive lock is released.
   *
   * @param name - Lock name of another session.
   */
  private watch(name: string): void {
    if(this.watched.has(name)) {
      return;
    }
    this.watched.add(name);
    navigator.locks.request(name, {mode: 'shared', signal: this.abortController.signal}, () => undefined)
      .then(() => {
        this.watched.delete(name);
        return this.refresh();
      }, () => this.watched.delete(name));
  }


  /**
   * Handle a message of another session on the BroadcastChannel.
   *
   * @param message - Message; messages of this session or addressed to another one are ignored.
   */
  private handleMessage(message: SessionMessage): void {
    if(!message?.from || message.from === this.id || (message.to && message.to !== this.id)) {
      return;
    }
    if(this._mode === 'locks') {
      if(message.type === 'hello') {
        this.refresh();
      }
      return;
    }
    if(this._mode !== 'channel') {
      return;
    }
    if(message.type === 'hello') {
      this.post({type: 'present', from: this.id, to: message.from});
    }
    if(message.type === 'hello' || message.type === 'present') {
      this.others.add(message.from);
      this.awaitingPresence?.delete(message.from);
    }
    else if(message.type === 'bye') {
      this.others.delete(message.from);
      this.awaitingPresence?.delete(message.from);
    }
    this._otherSessionCount.set(this.others.size);
  }


  /**
   * Post a message to the other sessions, if the channel is open.
   *
   * @param message - Message to post.
   */
  private post(message: SessionMessage): void {
    try {
      this.channel?.postMessage(message);
    }
    catch(error) {
      console.warn('Unable to notify the other sessions.', error);
    }
  }
}
