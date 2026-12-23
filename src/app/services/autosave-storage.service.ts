/**
 * Persistent storage of the autosaved form, e.g. the Questionnaire with its contained
 * Binary resources, which may exceed the roughly 5 MB quota of localStorage.
 */
import {Injectable, InjectionToken, OnDestroy, inject, signal} from '@angular/core';

/**
 * Name of the IndexedDB database holding the autosaved form. Tests provide their own name.
 */
export const AUTOSAVE_DB_NAME = new InjectionToken<string>('AUTOSAVE_DB_NAME', {
  providedIn: 'root',
  factory: () => 'formbuilder'
});

/**
 * Where the autosaved items are persisted:
 * - 'memory': nothing is persisted, because init() has not been called, e.g. in unit tests.
 * - 'indexedDB': the IndexedDB database.
 * - 'localStorage': localStorage, if IndexedDB is not available.
 * - 'none': nothing is persisted or restored, because no browser storage is accessible,
 *   e.g. in an iframe of another site if the browser blocks third-party storage.
 */
export type AutosaveBackend = 'memory' | 'indexedDB' | 'localStorage' | 'none';

/**
 * Store the autosaved items in IndexedDB, falling back to localStorage if IndexedDB cannot be
 * opened. All items are loaded into memory by init(), which the app initializer awaits, so
 * that they can be read synchronously. Changes are applied to memory immediately and written
 * in the background, one batch at a time; changes made while a batch is written are combined
 * into the next one, of which only the latest value of each key is written.
 *
 * Values are stored as JSON text, as they were in localStorage, so that a stored value cannot
 * be shared with, or changed through, the objects of the caller.
 *
 * Other tabs of the app share the storage. After init(), the items are reloaded when another tab
 * writes them, as announced on a BroadcastChannel for IndexedDB or by the storage event for
 * localStorage, and when the page becomes visible, in case an announcement was missed, e.g.
 * while the page was in the back/forward cache.
 *
 * While a write is pending, the browser is asked to confirm leaving the page, which would
 * otherwise lose the latest changes (see hasPendingWrites and isUnloadGuardEnabled).
 */
@Injectable({
  providedIn: 'root'
})
export class AutosaveStorageService implements OnDestroy {
  static readonly STORE_NAME = 'autosave';
  // Keys of the items that were autosaved in localStorage before IndexedDB was used.
  static readonly LEGACY_KEYS = ['fhirQuestionnaire', 'containedResourceVersions', 'state'];
  // A fallback save changes this token even when it deletes or re-saves the same draft.
  static readonly FALLBACK_REVISION_KEY = 'formbuilder-fallback-draft-revision';
  // Numeric IndexedDB keys are metadata. Application items have string keys.
  private static readonly OBSERVED_FALLBACK_KEY = 0;
  static readonly OPEN_TIMEOUT_MS = 3000;

  private readonly dbName = inject(AUTOSAVE_DB_NAME);
  // JSON text of the items, by key, as changed by the caller.
  private readonly items = new Map<string, string>();
  // Last known committed values, used to recover if storage cannot be read after a failed write.
  private readonly stored = new Map<string, string>();
  private db: IDBDatabase | null = null;
  private _backend: AutosaveBackend = 'memory';
  // Incremented whenever an item changes, so that callers can cache values derived from items.
  private readonly _revision = signal(0);
  private initPromise: Promise<void> | null = null;
  // Changes waiting for the current write to finish. A null value deletes the key.
  private nextBatch: {changes: Map<string, string | null>, promise: Promise<void>,
    resolve: () => void, reject: (error: unknown) => void} | null = null;
  // Settles when the last queued write finishes.
  private writing: Promise<void> = Promise.resolve();
  // Announces the writes to IndexedDB to the other tabs, and receives theirs.
  private channel: BroadcastChannel | null = null;
  private reloadRunning = false;
  private reloadAgain = false;
  // Number of queued batches whose write has not finished.
  private pendingWrites = 0;
  // Identifies the most recent editor change, including the interval before it is queued.
  private unsavedEdit: symbol | null = null;
  /**
   * Check whether leaving the page should be confirmed while a write is pending. FormService
   * disables it for the window-open API, where the host page receives the changes.
   *
   * @returns True to ask the browser to confirm leaving the page.
   */
  isUnloadGuardEnabled: () => boolean = () => true;

  /**
   * Reload the items when another tab changes the autosaved form in localStorage, the
   * fallback storage.
   *
   * @param event - Storage event; its key is null when another tab cleared the storage.
   */
  private readonly onStorage = (event: StorageEvent) => {
    if(this._backend === 'localStorage' &&
      (event.key === null || AutosaveStorageService.LEGACY_KEYS.includes(event.key))) {
      this.scheduleReload();
    }
  };

  /**
   * Reload the items when the page becomes visible, in case another tab changed them while
   * their change notifications could not be received.
   */
  private readonly onVisibilityChange = () => {
    if(document.visibilityState === 'visible') {
      this.scheduleReload();
    }
  };

  /**
   * Ask the browser to confirm leaving the page while the latest changes are not written yet.
   *
   * @param event - Event of the page being unloaded.
   */
  private readonly onBeforeUnload = (event: BeforeUnloadEvent) => {
    if((this.unsavedEdit || this.hasPendingWrites) && this.isUnloadGuardEnabled()) {
      event.preventDefault();
      // Older browsers show the dialog only when returnValue is set.
      event.returnValue = true;
    }
  };


  /**
   * Get where the items are persisted.
   *
   * @returns Storage backend.
   */
  get backend(): AutosaveBackend {
    return this._backend;
  }


  /**
   * Check whether changes are queued or being written to the storage. Leaving the page then
   * could lose them, so the browser is asked to confirm leaving (see isUnloadGuardEnabled).
   *
   * @returns True while a write is pending.
   */
  get hasPendingWrites(): boolean {
    return this.pendingWrites > 0;
  }


  /**
   * Get a number that changes whenever an item is set, removed, or reloaded.
   *
   * @returns Revision of the items.
   */
  get revision(): number {
    return this._revision();
  }


  /**
   * Open the storage and load the stored items into memory. IndexedDB is used if it opens
   * within OPEN_TIMEOUT_MS; items autosaved in localStorage by an earlier version are then moved
   * to it. Otherwise, localStorage is used. Then, the items written by other tabs are reloaded
   * (see the class description). Calling it again returns the first call's promise.
   *
   * @returns Promise resolved when the items are loaded. It is never rejected.
   */
  init(): Promise<void> {
    this.initPromise ??= this.doInit().then(() => this.listenForChanges());
    return this.initPromise;
  }


  /**
   * Check whether an item is stored.
   *
   * @param key - Key of the item.
   * @returns True if the item is stored.
   */
  has(key: string): boolean {
    return this.items.has(key);
  }


  /**
   * Get a stored item.
   *
   * @param key - Key of the item.
   * @returns A new copy of the item, or null if it is not stored.
   */
  get(key: string): any {
    const json = this.items.get(key);
    return json === undefined ? null : JSON.parse(json);
  }


  /** Protect an editor change from unload until its questionnaire write succeeds. */
  markFormChanged(): void {
    this.unsavedEdit = Symbol();
  }


  /**
   * Set or remove items, in one transaction in IndexedDB. A successful questionnaire save
   * clears the unload guard for the edit it saved, including after a previous failed write.
   *
   * @param changes - Items to set, by key. An item whose value is null or undefined is removed.
   * @returns Promise resolved when the items are written, or rejected with the storage error if
   *   they could not be written. On failure the cache restores committed values, including
   *   changes saved by another tab, and retains newer changes queued in this tab.
   */
  setItems(changes: {[key: string]: any}): Promise<void> {
    if(this._backend === 'none') {
      return Promise.resolve();
    }
    const serialized = new Map<string, string | null>();
    for(const [key, value] of Object.entries(changes)) {
      serialized.set(key, value === null || value === undefined ? null : JSON.stringify(value));
    }
    this.applyToMemory(serialized);
    if(this._backend === 'memory') {
      return Promise.resolve();
    }
    const write = this.enqueue(serialized);
    if(!this.unsavedEdit || !serialized.has('fhirQuestionnaire')) {
      return write;
    }
    const edit = this.unsavedEdit;
    return write.then(() => {
      if(this.unsavedEdit === edit) {
        this.unsavedEdit = null;
      }
    });
  }


  /**
   * Wait until all queued writes are finished.
   *
   * @returns Promise resolved when no write is pending.
   */
  async whenIdle(): Promise<void> {
    let writing: Promise<void>;
    do {
      writing = this.writing;
      await writing;
    } while(writing !== this.writing);
  }


  /**
   * Reload the items from the storage after the pending writes, e.g. to restore a form that
   * was autosaved by another tab after this one loaded its items. The loaded items are discarded
   * if an item is changed while they are read. The revision changes only if the loaded items
   * differ from the items in memory.
   *
   * @returns Promise resolved when the items are reloaded, or kept if they cannot be read.
   */
  async reload(): Promise<void> {
    if(this._backend !== 'indexedDB' && this._backend !== 'localStorage') {
      return;
    }
    await this.whenIdle();
    const revision = this.revision;
    try {
      const loaded = await this.readPersistedItems();
      this.replaceStored(loaded);
      if(revision === this.revision && !this.nextBatch && !this.hasItems(loaded)) {
        this.replaceItems(loaded);
      }
    }
    catch(error) {
      console.error('Unable to reload the autosaved form.', error);
    }
  }


  /**
   * Close the IndexedDB database, e.g. before a test deletes it. A later write reopens it.
   */
  close(): void {
    this.db?.close();
    this.db = null;
  }


  /**
   * Stop reloading the items written by other tabs and guarding page unloads, and close the
   * database, when the injector that created the service is destroyed, e.g. between unit tests.
   */
  ngOnDestroy(): void {
    this.channel?.close();
    this.channel = null;
    window.removeEventListener('storage', this.onStorage);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.close();
  }


  /**
   * Start reloading the items when another tab writes them or the page becomes visible, and
   * ask the browser to confirm leaving the page while a write is pending. Nothing is done if
   * no browser storage is used.
   */
  private listenForChanges(): void {
    if(this._backend !== 'indexedDB' && this._backend !== 'localStorage') {
      return;
    }
    if(this._backend === 'indexedDB' && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`${this.dbName}-${AutosaveStorageService.STORE_NAME}`);
      this.channel.addEventListener('message', () => this.scheduleReload());
    }
    window.addEventListener('storage', this.onStorage);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }


  /**
   * Reload the items, or, if they are being reloaded, reload them again afterwards, so that the
   * changes announced during a reload are not missed and reloads do not pile up.
   */
  private scheduleReload(): void {
    if(this.reloadRunning) {
      this.reloadAgain = true;
      return;
    }
    this.reloadRunning = true;
    (async () => {
      do {
        this.reloadAgain = false;
        await this.reload();
      } while(this.reloadAgain);
      this.reloadRunning = false;
    })();
  }


  /**
   * Check whether the items in memory are the given items.
   *
   * @param loaded - JSON text of the items, by key.
   * @returns True if the items in memory have the same keys and JSON text.
   */
  private hasItems(loaded: Map<string, string>): boolean {
    return loaded.size === this.items.size &&
      [...loaded].every(([key, json]) => this.items.get(key) === json);
  }


  /**
   * Choose the storage and load its items. See init().
   */
  private async doInit(): Promise<void> {
    try {
      const db = await this.openWithTimeout();
      this._backend = 'indexedDB';
      await this.migrateFromLocalStorage();
      if(this._backend === 'indexedDB') {
        const loaded = await this.readAll(db);
        this.replaceItems(loaded);
        this.replaceStored(loaded);
      }
      return;
    }
    catch(error) {
      this.close();
      console.warn('IndexedDB is not available; the form is autosaved in localStorage instead.', error);
    }
    try {
      const loaded = this.readLocalStorage();
      this.replaceItems(loaded);
      this.replaceStored(loaded);
      this._backend = 'localStorage';
    }
    catch(error) {
      this._backend = 'none';
      this.replaceItems(new Map());
      this.replaceStored(new Map());
      console.error('Browser storage is not available; the form is not saved automatically.', error);
    }
  }


  /**
   * Open the database, giving up after OPEN_TIMEOUT_MS, e.g. if another tab blocks an upgrade.
   * A database that opens after the timeout is closed.
   *
   * @returns The open database.
   */
  private openWithTimeout(): Promise<IDBDatabase> {
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`Opening IndexedDB took more than ${AutosaveStorageService.OPEN_TIMEOUT_MS} ms.`));
      }, AutosaveStorageService.OPEN_TIMEOUT_MS);
    });
    const open = this.getDb().then((db) => {
      if(timedOut) {
        this.close();
      }
      return db;
    });
    // A failure after the timeout is already handled as the timeout.
    open.catch(() => undefined);
    return Promise.race([open, timeout]).finally(() => clearTimeout(timer));
  }


  /**
   * Get the open database, opening it if needed.
   *
   * @returns The open database.
   */
  private async getDb(): Promise<IDBDatabase> {
    if(!this.db) {
      const db = await this.openDb();
      db.onversionchange = (event) => this.onVersionChange(event);
      db.onclose = () => {
        if(this.db === db) {
          this.db = null;
        }
      };
      this.db = db;
    }
    return this.db;
  }


  /**
   * Open the database, creating its object store if it is missing, e.g. in a database of the
   * same name that was created by another script without the store.
   *
   * @param version - Version to open, or undefined to open the current version, or version 1
   *   if the database does not exist.
   * @returns The open database.
   */
  private openDb(version?: number): Promise<IDBDatabase> {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = version ? indexedDB.open(this.dbName, version) : indexedDB.open(this.dbName);
      request.onupgradeneeded = () => {
        if(!request.result.objectStoreNames.contains(AutosaveStorageService.STORE_NAME)) {
          request.result.createObjectStore(AutosaveStorageService.STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        if(db.objectStoreNames.contains(AutosaveStorageService.STORE_NAME)) {
          resolve(db);
        }
        else {
          db.close();
          this.openDb(db.version + 1).then(resolve, reject);
        }
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => console.warn('Opening IndexedDB is blocked by another tab.');
    });
  }


  /**
   * Close the database when another tab upgrades or deletes it, so that it is not blocked.
   * A deleted database's items are no longer stored, so they are removed from memory too.
   *
   * @param event - Version change event; its newVersion is null if the database is deleted.
   */
  private onVersionChange(event: IDBVersionChangeEvent): void {
    this.close();
    if(event.newVersion === null) {
      this.replaceItems(new Map());
      this.replaceStored(new Map());
    }
  }


  /**
   * Read all the items of the database.
   *
   * @param db - Open database.
   * @returns JSON text of the items, by key.
   */
  private readAll(db: IDBDatabase): Promise<Map<string, string>> {
    return new Promise<Map<string, string>>((resolve, reject) => {
      const loaded = new Map<string, string>();
      const transaction = db.transaction(AutosaveStorageService.STORE_NAME, 'readonly');
      const request = transaction.objectStore(AutosaveStorageService.STORE_NAME).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if(cursor) {
          if(typeof cursor.value === 'string') {
            loaded.set(String(cursor.key), cursor.value);
          }
          cursor.continue();
        }
      };
      transaction.oncomplete = () => resolve(loaded);
      transaction.onabort = () => reject(transaction.error);
    });
  }


  /**
   * Read the items autosaved in localStorage. The guiding step ('state') is stored there as plain
   * text, and the other items as JSON text. Items that are not valid JSON are skipped.
   *
   * @returns JSON text of the items, by key.
   * @throws The SecurityError of an inaccessible localStorage.
   */
  private readLocalStorage(): Map<string, string> {
    const loaded = new Map<string, string>();
    for(const key of AutosaveStorageService.LEGACY_KEYS) {
      const value = window.localStorage.getItem(key);
      if(value === null) {
        continue;
      }
      if(key === 'state') {
        loaded.set(key, JSON.stringify(value));
        continue;
      }
      try {
        JSON.parse(value);
        loaded.set(key, value);
      }
      catch(error) {
        console.error(`Ignoring the invalid autosaved "${key}" in localStorage.`, error);
      }
    }
    return loaded;
  }


  /**
   * Reconcile the fallback draft with the committed IndexedDB draft. Only remove the
   * localStorage snapshot handled by the transaction. Concurrent saves stay recoverable.
   */
  private async migrateFromLocalStorage(): Promise<void> {
    for(;;) {
      let legacyItems: Map<string, string>;
      let revision: string | null;
      let snapshot: (string | null)[];
      let hasDraft: boolean;
      try {
        revision = this.fallbackRevision();
        snapshot = AutosaveStorageService.LEGACY_KEYS.map(key => localStorage.getItem(key));
        if(revision === null && snapshot.every(value => value === null)) {
          return;
        }
        legacyItems = this.readLocalStorage();
        hasDraft = legacyItems.has('fhirQuestionnaire') || localStorage.getItem(AutosaveStorageService.FALLBACK_REVISION_KEY) !== null;
      }
      catch {
        // localStorage is inaccessible. The IndexedDB draft is still available.
        return;
      }
      const keys = hasDraft ? AutosaveStorageService.LEGACY_KEYS : [...legacyItems.keys()];
      const changes = new Map<string, string | null>(keys.map((key) => [key, legacyItems.get(key) ?? null]));
      let handled: boolean;
      try {
        handled = await this.writeToIndexedDB(changes, {revision});
      }
      catch(error) {
        console.error('Unable to move the autosaved form from localStorage to IndexedDB; ' +
          'it is autosaved in localStorage instead.', error);
        this.close();
        this._backend = 'localStorage';
        this.replaceItems(legacyItems);
        this.replaceStored(legacyItems);
        return;
      }
      try {
        if(this.fallbackRevision() !== revision ||
          AutosaveStorageService.LEGACY_KEYS.some((key, index) => localStorage.getItem(key) !== snapshot[index])) {
          // Reconcile a save that committed while the IndexedDB transaction was pending.
          continue;
        }
        if(handled) {
          [...AutosaveStorageService.LEGACY_KEYS, AutosaveStorageService.FALLBACK_REVISION_KEY]
            .forEach(key => localStorage.removeItem(key));
        }
      }
      catch(error) {
        console.warn('Unable to clean up the autosave fallback after migration.', error);
      }
      return;
    }
  }


  /**
   * Identify the current fallback draft. Compare the questionnaire and provenance even
   * when a token exists: an older editor can update either key without changing the token.
   * The token distinguishes repeated saves of the same draft and records a deletion.
   * @returns The fallback revision, or null when localStorage contains no draft.
   */
  private fallbackRevision(): string | null {
    const token = localStorage.getItem(AutosaveStorageService.FALLBACK_REVISION_KEY);
    const draft = localStorage.getItem('fhirQuestionnaire');
    return token === null && draft === null ? null :
      JSON.stringify([token, draft, localStorage.getItem('containedResourceVersions')]);
  }


  /**
   * Apply changes to the items in memory.
   *
   * @param changes - JSON text of the items, by key. A null value removes the key.
   */
  private applyToMemory(changes: Map<string, string | null>): void {
    for(const [key, json] of changes) {
      if(json === null) {
        this.items.delete(key);
      }
      else {
        this.items.set(key, json);
      }
    }
    this._revision.update(value => value + 1);
  }


  /**
   * Replace all the items in memory.
   *
   * @param loaded - JSON text of the items, by key.
   */
  private replaceItems(loaded: Map<string, string>): void {
    this.items.clear();
    loaded.forEach((json, key) => this.items.set(key, json));
    this._revision.update(value => value + 1);
  }


  /**
   * Record changes known to be in the storage.
   *
   * @param changes - JSON text of the items, by key. A null value means the key is not stored.
   */
  private updateStored(changes: Map<string, string | null>): void {
    changes.forEach((json, key) => json === null ? this.stored.delete(key) : this.stored.set(key, json));
  }


  /**
   * Record all the items known to be in the storage.
   *
   * @param loaded - JSON text of the items, by key.
   */
  private replaceStored(loaded: Map<string, string>): void {
    this.stored.clear();
    loaded.forEach((json, key) => this.stored.set(key, json));
  }


  /**
   * Queue changes to be written after the current write, combined with other queued changes.
   *
   * @param changes - JSON text of the items, by key. A null value removes the key.
   * @returns Promise settled when the batch with the changes is written. See setItems().
   */
  private enqueue(changes: Map<string, string | null>): Promise<void> {
    if(!this.nextBatch) {
      let resolve: () => void;
      let reject: (error: unknown) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const batch = {changes: new Map<string, string | null>(), promise, resolve, reject};
      this.nextBatch = batch;
      this.pendingWrites++;
      this.writing = this.writing.then(() => this.writeBatch(batch));
    }
    changes.forEach((json, key) => this.nextBatch.changes.set(key, json));
    return this.nextBatch.promise;
  }


  /**
   * Write a batch of changes and restore the cache from storage if the write fails.
   *
   * @param batch - Queued batch, no longer accepting changes once this starts.
   */
  private async writeBatch(batch: AutosaveStorageService['nextBatch']): Promise<void> {
    if(this.nextBatch === batch) {
      this.nextBatch = null;
    }
    try {
      if(this._backend === 'indexedDB') {
        await this.writeToIndexedDB(batch.changes);
      }
      else {
        this.writeToLocalStorage(batch.changes);
      }
      this.updateStored(batch.changes);
    }
    catch(error) {
      await this.restoreAfterFailedWrite();
      batch.reject(error);
      return;
    }
    finally {
      this.pendingWrites--;
    }
    batch.resolve();
    try {
      this.channel?.postMessage('changed');
    }
    catch(error) {
      console.warn('Unable to announce the autosaved form to other tabs.', error);
    }
  }


  /**
   * Reload committed values after a failed write. Keep newer changes queued during the
   * write or reload so the next batch can persist them.
   */
  private async restoreAfterFailedWrite(): Promise<void> {
    try {
      this.replaceStored(await this.readPersistedItems());
    }
    catch(error) {
      console.error('Unable to reload the last autosaved form after a failed write.', error);
    }
    this.replaceItems(this.stored);
    if(this.nextBatch) {
      this.applyToMemory(this.nextBatch.changes);
    }
  }


  /**
   * Read a snapshot of the persisted items from the selected storage backend.
   * @returns JSON text of the persisted items, by key.
   */
  private async readPersistedItems(): Promise<Map<string, string>> {
    return this._backend === 'indexedDB'
      ? this.readAll(await this.getDb())
      : this.readLocalStorage();
  }


  /**
   * Write changes and the identity of the fallback draft they supersede in one transaction.
   * A migration skips a fallback already observed by the last IndexedDB writer. If neither
   * draft has ordering information, retain both and continue using the IndexedDB draft.
   *
   * @param changes - JSON text of the items, by key. A null value removes the key.
   * @param migration - Fallback revision read during migration, omitted for ordinary saves.
   * @returns True if the transaction handled the snapshot, false if it must be retained.
   */
  private async writeToIndexedDB(changes: Map<string, string | null>, migration?: {revision: string | null}): Promise<boolean> {
    const db = await this.getDb();
    return new Promise<boolean>((resolve, reject) => {
      const transaction = db.transaction(AutosaveStorageService.STORE_NAME, 'readwrite');
      const store = transaction.objectStore(AutosaveStorageService.STORE_NAME);
      let handled = true;
      transaction.oncomplete = () => resolve(handled);
      transaction.onabort = () => reject(transaction.error ?? new DOMException('The write was aborted.', 'AbortError'));
      const writeChanges = () => changes.forEach((json, key) => {
        if(json === null) {
          store.delete(key);
        }
        else {
          store.put(json, key);
        }
      });
      if(!changes.has('fhirQuestionnaire') && !migration) {
        writeChanges();
        return;
      }
      // Sampling localStorage after acquiring the write transaction orders concurrent
      // IndexedDB saves and recoveries, even when the tabs have different clocks.
      const existingDraft = migration ? store.getKey('fhirQuestionnaire') : null;
      const observed = store.get(AutosaveStorageService.OBSERVED_FALLBACK_KEY);
      observed.onsuccess = () => {
        let revision: string | null;
        try {
          revision = this.fallbackRevision();
        }
        catch {
          // IndexedDB can still accept ordinary saves when localStorage is inaccessible.
          if(migration) {
            handled = false;
            return;
          }
          store.delete(AutosaveStorageService.OBSERVED_FALLBACK_KEY);
          writeChanges();
          return;
        }
        if(migration && revision !== migration.revision) {
          handled = false;
          return;
        }
        if(!changes.has('fhirQuestionnaire')) {
          writeChanges();
          return;
        }
        if(migration && observed.result?.revision === revision) {
          return;
        }
        if(migration && observed.result === undefined && existingDraft.result !== undefined) {
          handled = false;
          return;
        }
        store.put({revision}, AutosaveStorageService.OBSERVED_FALLBACK_KEY);
        writeChanges();
      };
    });
  }


  /**
   * Write changes to localStorage in the legacy format. Undo completed changes if any
   * operation fails, so the questionnaire and its version records stay together.
   *
   * @param changes - JSON text of the items, by key. A null value removes the key.
   * @throws The error of localStorage, e.g. a QuotaExceededError.
   */
  private writeToLocalStorage(changes: Map<string, string | null>): void {
    const storage = window.localStorage;
    const entries = new Map(changes);
    if(entries.has('fhirQuestionnaire')) {
      entries.set(AutosaveStorageService.FALLBACK_REVISION_KEY, crypto.getRandomValues(new Uint32Array(4)).join('-'));
    }
    const applied: {key: string, previous: string | null, value: string | null}[] = [];
    try {
      for(const [key, json] of entries) {
        const previous = storage.getItem(key);
        const value = json !== null && key === 'state' ? JSON.parse(json) : json;
        this.writeLocalStorageItem(storage, key, value);
        applied.push({key, previous, value});
      }
    }
    catch(error) {
      for(const {key, previous, value} of applied.reverse()) {
        try {
          if(storage.getItem(key) === value) {
            this.writeLocalStorageItem(storage, key, previous);
          }
        }
        catch(restoreError) {
          console.error(`Unable to restore the autosaved "${key}" after a failed write.`, restoreError);
        }
      }
      throw error;
    }
  }


  /**
   * Write a serialized localStorage value or remove its key.
   * @param storage - Browser localStorage.
   * @param key - Item to update.
   * @param value - Serialized value, or null to remove the key.
   */
  private writeLocalStorageItem(storage: Storage, key: string, value: string | null): void {
    if(value === null) {
      storage.removeItem(key);
    }
    else {
      storage.setItem(key, value);
    }
  }
}
