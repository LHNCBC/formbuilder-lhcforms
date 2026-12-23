import {TestBed, fakeAsync, flushMicrotasks, tick} from '@angular/core/testing';

import {AUTOSAVE_DB_NAME, AutosaveStorageService} from './autosave-storage.service';

describe('AutosaveStorageService', () => {
  const LEGACY_KEYS = AutosaveStorageService.LEGACY_KEYS;
  let dbName: string;
  let dbCount = 0;
  let services: AutosaveStorageService[];

  /**
   * Create a service using the test database.
   *
   * @returns A new service.
   */
  const createService = (): AutosaveStorageService => {
    const service = TestBed.runInInjectionContext(() => new AutosaveStorageService());
    services.push(service);
    return service;
  };

  /**
   * Run an IndexedDB request.
   *
   * @param request - Request to run.
   * @returns Promise resolved with the result of the request.
   */
  const runRequest = <T>(request: IDBRequest<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  /**
   * Read all application items (string keys) in the test database, bypassing the service.
   *
   * @returns Stored values, by key.
   */
  const readDb = async (): Promise<{[key: string]: any}> => {
    const db = await runRequest(indexedDB.open(dbName));
    try {
      const store = db.transaction(AutosaveStorageService.STORE_NAME, 'readonly')
        .objectStore(AutosaveStorageService.STORE_NAME);
      const keys = await runRequest(store.getAllKeys());
      const values = await runRequest(store.getAll());
      return Object.fromEntries(keys.flatMap((key, i) => typeof key === 'string' ? [[key, values[i]]] : []));
    }
    finally {
      db.close();
    }
  };

  /**
   * Delete a database, waiting until it is deleted.
   *
   * @param name - Name of the database.
   */
  const deleteDb = (name: string): Promise<void> => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  /**
   * Write a value to the test database, bypassing the services.
   *
   * @param key - Key of the value.
   * @param value - Value to write.
   */
  const writeDb = async (key: string, value: string): Promise<void> => {
    const db = await runRequest(indexedDB.open(dbName));
    try {
      await runRequest(db.transaction(AutosaveStorageService.STORE_NAME, 'readwrite')
        .objectStore(AutosaveStorageService.STORE_NAME).put(value, key));
    }
    finally {
      db.close();
    }
  };

  /**
   * Wait until a condition is met, failing the test if it is not met within a second.
   *
   * @param condition - Function returning true when the condition is met.
   */
  const waitUntil = async (condition: () => boolean): Promise<void> => {
    const start = Date.now();
    while(!condition()) {
      if(Date.now() - start > 1000) {
        fail('The condition was not met within a second.');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };

  /**
   * Dispatch the event of the page becoming visible.
   */
  const showPage = () => document.dispatchEvent(new Event('visibilitychange'));

  /**
   * Remove the items autosaved in localStorage by earlier versions of the app.
   */
  const clearLegacyItems = () => [...LEGACY_KEYS, AutosaveStorageService.FALLBACK_REVISION_KEY]
    .forEach((key) => localStorage.removeItem(key));

  beforeEach(() => {
    dbName = `formbuilder-autosave-spec-${Date.now()}-${dbCount++}`;
    services = [];
    clearLegacyItems();
    TestBed.configureTestingModule({providers: [{provide: AUTOSAVE_DB_NAME, useValue: dbName}]});
    // src/test.ts stubs init() for the other tests.
    (AutosaveStorageService.prototype.init as jasmine.Spy).and.callThrough();
  });

  afterEach(async () => {
    for(const service of services) {
      await service.whenIdle();
      service.ngOnDestroy();
    }
    clearLegacyItems();
    await deleteDb(dbName);
  });

  it('keeps the items in memory only before it is initialized', async () => {
    const service = createService();
    expect(service.backend).toBe('memory');

    await service.setItems({fhirQuestionnaire: {resourceType: 'Questionnaire'}});

    expect(service.get('fhirQuestionnaire')).toEqual({resourceType: 'Questionnaire'});
    expect(localStorage.getItem('fhirQuestionnaire')).toBeNull();
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(dbName);
  });

  it('stores the items in IndexedDB as JSON text and loads them on init', async () => {
    const service = createService();
    await service.init();
    expect(service.backend).toBe('indexedDB');

    await service.setItems({
      fhirQuestionnaire: {resourceType: 'Questionnaire', title: 'Saved'},
      containedResourceVersions: [],
      state: 'fl-editor'
    });

    expect(await readDb()).toEqual({
      fhirQuestionnaire: '{"resourceType":"Questionnaire","title":"Saved"}',
      containedResourceVersions: '[]',
      state: '"fl-editor"'
    });
    const loaded = createService();
    await loaded.init();
    expect(loaded.get('fhirQuestionnaire')).toEqual({resourceType: 'Questionnaire', title: 'Saved'});
    expect(loaded.get('containedResourceVersions')).toEqual([]);
    expect(loaded.get('state')).toBe('fl-editor');

    await loaded.setItems({state: null, containedResourceVersions: undefined});

    expect(loaded.has('state')).toBeFalse();
    expect(Object.keys(await readDb())).toEqual(['fhirQuestionnaire']);
  });

  it('returns a new copy of an item on each read', async () => {
    const service = createService();
    const questionnaire = {resourceType: 'Questionnaire', item: [{linkId: 'q1'}]};
    await service.setItems({fhirQuestionnaire: questionnaire});
    questionnaire.item[0].linkId = 'changed';

    const copy = service.get('fhirQuestionnaire');
    copy.item.push({linkId: 'q2'});

    expect(service.get('fhirQuestionnaire')).toEqual({resourceType: 'Questionnaire', item: [{linkId: 'q1'}]});
    expect(service.get('missing')).toBeNull();
  });

  it('changes the revision whenever the items change', async () => {
    const service = createService();
    const revisions = [service.revision];
    await service.setItems({state: 'fl-editor'});
    revisions.push(service.revision);
    await service.init();
    revisions.push(service.revision);
    await service.setItems({state: null});
    revisions.push(service.revision);

    expect(new Set(revisions).size).toBe(revisions.length);
  });

  it('writes only the latest of the values changed while a write is in progress', async () => {
    const service = createService();
    await service.init();
    const write = spyOn<any>(service, 'writeToIndexedDB').and.callThrough();

    const first = service.setItems({fhirQuestionnaire: {id: '1'}});
    const second = service.setItems({fhirQuestionnaire: {id: '2'}, state: 'fl-editor'});
    const third = service.setItems({fhirQuestionnaire: {id: '3'}});
    expect(service.get('fhirQuestionnaire')).toEqual({id: '3'});
    await Promise.all([first, second, third]);

    expect(write).toHaveBeenCalledTimes(1);
    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"3"}', state: '"fl-editor"'});
  });

  it('restores the committed draft after a failed write and keeps a newer queued write', async () => {
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'old'}, state: 'fl-editor'});
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const write = service['writeToIndexedDB'].bind(service);
    let rejectWrite: (error: unknown) => void = null;
    // Fail the writes of a too large questionnaire, immediately or when rejectWrite() is called.
    spyOn<any>(service, 'writeToIndexedDB').and.callFake((changes: Map<string, string | null>) => {
      if(!changes.get('fhirQuestionnaire')?.includes('too-large')) {
        return write(changes);
      }
      return rejectWrite ? new Promise((_, reject) => rejectWrite = reject) : Promise.reject(quotaError);
    });

    await expectAsync(service.setItems({fhirQuestionnaire: {id: 'too-large'}})).toBeRejectedWith(quotaError);

    expect(service.get('fhirQuestionnaire')).toEqual({id: 'old'});
    expect(service.get('state')).toBe('fl-editor');
    await service.whenIdle();
    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"old"}', state: '"fl-editor"'});

    // The value set while the failed write is in progress is kept and written.
    rejectWrite = () => undefined;
    const failed = service.setItems({fhirQuestionnaire: {id: 'too-large'}});
    await Promise.resolve();
    const newer = service.setItems({fhirQuestionnaire: {id: 'newer'}});
    rejectWrite(quotaError);

    await expectAsync(failed).toBeRejectedWith(quotaError);
    await newer;
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'newer'});
    expect((await readDb()).fhirQuestionnaire).toBe('{"id":"newer"}');
  });

  it('keeps the draft and its version records loaded on init when a write fails', async () => {
    const previous = createService();
    await previous.init();
    await previous.setItems({fhirQuestionnaire: {id: 'previous'}, containedResourceVersions: [{id: 'old-resource'}]});
    previous.ngOnDestroy();
    const service = createService();
    await service.init();
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const write = service['writeToIndexedDB'].bind(service);
    spyOn<any>(service, 'writeToIndexedDB').and.callFake((changes: Map<string, string | null>) =>
      changes.get('fhirQuestionnaire')?.includes('too-large') ? Promise.reject(quotaError) : write(changes));

    await expectAsync(service.setItems({
      fhirQuestionnaire: {id: 'too-large'},
      containedResourceVersions: [{id: 'new-resource'}]
    })).toBeRejectedWith(quotaError);
    await service.whenIdle();

    expect(service.get('fhirQuestionnaire')).toEqual({id: 'previous'});
    expect(service.get('containedResourceVersions')).toEqual([{id: 'old-resource'}]);
    expect(await readDb()).toEqual({
      fhirQuestionnaire: '{"id":"previous"}',
      containedResourceVersions: '[{"id":"old-resource"}]'
    });
  });

  it('keeps the item that another tab writes while a write fails, and loads it', async () => {
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'old'}});
    const otherTab = createService();
    await otherTab.init();
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const write = service['writeToIndexedDB'].bind(service);
    spyOn<any>(service, 'writeToIndexedDB').and.callFake(async (changes: Map<string, string | null>) => {
      if(!changes.get('fhirQuestionnaire')?.includes('too-large')) {
        return write(changes);
      }
      await otherTab.setItems({fhirQuestionnaire: {id: 'newer'}});
      throw quotaError;
    });

    await expectAsync(service.setItems({fhirQuestionnaire: {id: 'too-large'}})).toBeRejectedWith(quotaError);
    await service.whenIdle();

    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"newer"}'});
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'newer'});
  });

  it('leaves the committed draft available to other tabs after a failed write', async () => {
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'old'}});
    const otherTab = createService();
    await otherTab.init();
    expect(otherTab.get('fhirQuestionnaire')).toEqual({id: 'old'});
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    spyOn<any>(service, 'writeToIndexedDB').and.rejectWith(quotaError);

    await expectAsync(service.setItems({fhirQuestionnaire: {id: 'too-large'}})).toBeRejectedWith(quotaError);
    await service.whenIdle();

    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"old"}'});
    await otherTab.reload();
    expect(otherTab.get('fhirQuestionnaire')).toEqual({id: 'old'});
  });

  it('does not announce a failed write to other tabs', async () => {
    const service = createService();
    await service.init();
    const otherTab = createService();
    await otherTab.init();
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    spyOn<any>(service, 'writeToIndexedDB').and.callFake(async () => {
      await otherTab.setItems({fhirQuestionnaire: {id: 'newer'}});
      throw quotaError;
    });
    const postMessage = spyOn(BroadcastChannel.prototype, 'postMessage').and.callThrough();

    await expectAsync(service.setItems({fhirQuestionnaire: {id: 'too-large'}})).toBeRejectedWith(quotaError);
    await service.whenIdle();

    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"newer"}'});
    // Only the other tab announced its write.
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('keeps the item that another tab writes to localStorage while a write fails', async () => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.throwError(new DOMException('Access is denied', 'SecurityError'));
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'old'}, state: 'fl-editor'});
    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const write = service['writeToLocalStorage'].bind(service);
    spyOn<any>(service, 'writeToLocalStorage').and.callFake((changes: Map<string, string | null>) => {
      if(!changes.get('fhirQuestionnaire')?.includes('too-large')) {
        return write(changes);
      }
      // Another tab saves while this write is failing.
      localStorage.setItem('fhirQuestionnaire', '{"id":"newer"}');
      localStorage.setItem('state', 'item-editor');
      throw quotaError;
    });

    await expectAsync(service.setItems({fhirQuestionnaire: {id: 'too-large'}, state: 'home'}))
      .toBeRejectedWith(quotaError);
    await service.whenIdle();

    expect(localStorage.getItem('fhirQuestionnaire')).toBe('{"id":"newer"}');
    expect(localStorage.getItem('state')).toBe('item-editor');
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'newer'});
    expect(service.get('state')).toBe('item-editor');
  });

  it('rolls back a localStorage draft when writing its version records fails', async () => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.throwError(new DOMException('Access is denied', 'SecurityError'));
    const service = createService();
    await service.init();
    await service.setItems({
      fhirQuestionnaire: {id: 'old'},
      containedResourceVersions: [{id: 'previous-resource'}]
    });

    const quotaError = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    const setItem = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(function(key: string, value: string) {
      if(key === 'containedResourceVersions' && value.includes('new-resource')) {
        throw quotaError;
      }
      setItem.call(this, key, value);
    });
    await expectAsync(service.setItems({
      fhirQuestionnaire: {id: 'new'},
      containedResourceVersions: [{id: 'new-resource'}]
    })).toBeRejectedWith(quotaError);

    expect(localStorage.getItem('fhirQuestionnaire')).toBe('{"id":"old"}');
    expect(localStorage.getItem('containedResourceVersions')).toBe('[{"id":"previous-resource"}]');
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'old'});
    expect(service.get('containedResourceVersions')).toEqual([{id: 'previous-resource'}]);
  });

  it('moves the items autosaved in localStorage to IndexedDB', async () => {
    const previous = createService();
    await previous.init();
    await previous.setItems({fhirQuestionnaire: {id: 'previous'}, containedResourceVersions: [{id: 'a'}]});
    previous.close();
    localStorage.setItem('fhirQuestionnaire', '{"id":"legacy"}');
    localStorage.setItem('state', 'item-editor');

    const service = createService();
    await service.init();

    expect(service.get('fhirQuestionnaire')).toEqual({id: 'legacy'});
    expect(service.get('state')).toBe('item-editor');
    // The version records of the previous form do not belong to the legacy form.
    expect(service.has('containedResourceVersions')).toBeFalse();
    expect(await readDb()).toEqual({fhirQuestionnaire: '{"id":"legacy"}', state: '"item-editor"'});
    LEGACY_KEYS.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
  });

  it('restores the last draft and its provenance across fallback and IndexedDB saves', async () => {
    const healthy = createService();
    await healthy.init();
    const fallback = createService();
    spyOn<any>(fallback, 'openWithTimeout').and.rejectWith(new DOMException('Blocked', 'InvalidStateError'));
    spyOn(console, 'warn');
    await fallback.init();
    const local = {fhirQuestionnaire: {id: 'local'}, containedResourceVersions: [{id: 'local-resource'}]};
    const indexed = {fhirQuestionnaire: {id: 'indexed'}, containedResourceVersions: [{id: 'indexed-resource'}]};
    await fallback.setItems(local);
    await healthy.setItems(indexed);

    const restored = createService();
    await restored.init();
    expect(restored.get('fhirQuestionnaire')).toEqual(indexed.fhirQuestionnaire);
    expect(restored.get('containedResourceVersions')).toEqual(indexed.containedResourceVersions);

    // A later fallback save of exactly the same data is a new revision.
    await fallback.setItems(local);
    const reopened = createService();
    await reopened.init();
    expect(reopened.get('fhirQuestionnaire')).toEqual(local.fhirQuestionnaire);
    expect(reopened.get('containedResourceVersions')).toEqual(local.containedResourceVersions);

    await fallback.setItems({fhirQuestionnaire: null, containedResourceVersions: null});
    const cleared = createService();
    await cleared.init();
    expect(cleared.has('fhirQuestionnaire')).toBeFalse();
    expect(cleared.has('containedResourceVersions')).toBeFalse();
  });

  it('recognizes a legacy provenance update even when the fallback token and questionnaire are unchanged', async () => {
    const healthy = createService();
    await healthy.init();
    const fallback = createService();
    spyOn<any>(fallback, 'openWithTimeout').and.rejectWith(new DOMException('Blocked', 'InvalidStateError'));
    spyOn(console, 'warn');
    await fallback.init();
    await fallback.setItems({fhirQuestionnaire: {id: 'local'}, containedResourceVersions: [{version: 'R5'}]});
    await healthy.setItems({fhirQuestionnaire: {id: 'indexed'}, containedResourceVersions: []});
    localStorage.setItem('containedResourceVersions', '[{"version":"R4"}]');

    const restored = createService();
    await restored.init();
    expect(restored.get('fhirQuestionnaire')).toEqual({id: 'local'});
    expect(restored.get('containedResourceVersions')).toEqual([{version: 'R4'}]);
    expect(localStorage.getItem('fhirQuestionnaire')).toBeNull();
  });

  it('retains both pre-revision drafts when their save order is unknown', async () => {
    const previous = createService();
    await previous.init();
    await writeDb('fhirQuestionnaire', '{"id":"indexed"}');
    localStorage.setItem('fhirQuestionnaire', '{"id":"legacy"}');

    const restored = createService();
    await restored.init();
    expect(restored.get('fhirQuestionnaire')).toEqual({id: 'indexed'});
    expect(localStorage.getItem('fhirQuestionnaire')).toBe('{"id":"legacy"}');
  });

  it('reconciles a newer fallback save made while migration was committing', async () => {
    const service = createService();
    localStorage.setItem('fhirQuestionnaire', '{"id":"first"}');
    const commit = service['writeToIndexedDB'].bind(service);
    const write = spyOn<any>(service, 'writeToIndexedDB').and.callFake(async (changes, migration) => {
      const handled = await commit(changes, migration);
      if(write.calls.count() === 1) {
        localStorage.setItem('fhirQuestionnaire', '{"id":"second"}');
        localStorage.setItem('containedResourceVersions', '[{"version":"R4"}]');
      }
      return handled;
    });

    await service.init();
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'second'});
    expect(service.get('containedResourceVersions')).toEqual([{version: 'R4'}]);
    expect(localStorage.getItem('fhirQuestionnaire')).toBeNull();
  });

  it('moves only the legacy items found if the questionnaire is not among them', async () => {
    const previous = createService();
    await previous.init();
    await previous.setItems({fhirQuestionnaire: {id: 'previous'}, state: 'fl-editor'});
    previous.close();
    localStorage.setItem('state', 'item-editor');

    const service = createService();
    await service.init();

    expect(service.get('fhirQuestionnaire')).toEqual({id: 'previous'});
    expect(service.get('state')).toBe('item-editor');
    expect(localStorage.getItem('state')).toBeNull();
  });

  it('skips the invalid items autosaved in localStorage', async () => {
    spyOn(console, 'error');
    localStorage.setItem('fhirQuestionnaire', '{invalid');
    localStorage.setItem('containedResourceVersions', '[]');

    const service = createService();
    await service.init();

    expect(service.has('fhirQuestionnaire')).toBeFalse();
    expect(service.get('containedResourceVersions')).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(
      'Ignoring the invalid autosaved "fhirQuestionnaire" in localStorage.', jasmine.any(SyntaxError));
    LEGACY_KEYS.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
  });

  it('keeps the items in localStorage if they cannot be moved to IndexedDB', async () => {
    spyOn(console, 'error');
    localStorage.setItem('fhirQuestionnaire', '{"id":"legacy"}');
    const service = createService();
    spyOn<any>(service, 'writeToIndexedDB').and.rejectWith(new DOMException('Full', 'QuotaExceededError'));

    await service.init();

    expect(service.backend).toBe('localStorage');
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'legacy'});
    expect(localStorage.getItem('fhirQuestionnaire')).toBe('{"id":"legacy"}');
  });

  it('uses localStorage, in the legacy format, if IndexedDB cannot be opened', async () => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.throwError(new DOMException('Access is denied', 'SecurityError'));
    localStorage.setItem('fhirQuestionnaire', '{"id":"legacy"}');
    const service = createService();

    await service.init();

    expect(service.backend).toBe('localStorage');
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'legacy'});
    await service.setItems({state: 'fl-editor', containedResourceVersions: [], fhirQuestionnaire: null});
    expect(localStorage.getItem('state')).toBe('fl-editor');
    expect(localStorage.getItem('containedResourceVersions')).toBe('[]');
    expect(localStorage.getItem('fhirQuestionnaire')).toBeNull();
  });

  it('uses localStorage if IndexedDB does not open in time', fakeAsync(() => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.returnValue({} as IDBOpenDBRequest);
    const service = createService();
    let initialized = false;

    service.init().then(() => initialized = true);
    tick(AutosaveStorageService.OPEN_TIMEOUT_MS - 1);
    flushMicrotasks();
    expect(initialized).toBeFalse();
    tick(1);
    flushMicrotasks();

    expect(initialized).toBeTrue();
    expect(service.backend).toBe('localStorage');
  }));

  it('neither stores nor restores items if no browser storage is accessible', async () => {
    const securityError = new DOMException('Access is denied', 'SecurityError');
    spyOn(indexedDB, 'open').and.throwError(securityError);
    const localStorageGetter = spyOnProperty(window, 'localStorage', 'get').and.throwError(securityError);
    spyOn(console, 'warn');
    spyOn(console, 'error');
    const service = createService();

    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'unsaved'}});
    // Let afterEach() clean up localStorage.
    localStorageGetter.and.callThrough();

    expect(service.backend).toBe('none');
    expect(service.has('fhirQuestionnaire')).toBeFalse();
    expect(console.error).toHaveBeenCalledOnceWith(
      'Browser storage is not available; the form is not saved automatically.', securityError);
  });

  it('reloads the items written by another tab', async () => {
    const service = createService();
    await service.init();
    const otherTab = createService();
    await otherTab.init();

    await otherTab.setItems({fhirQuestionnaire: {id: 'other-tab'}});
    expect(service.has('fhirQuestionnaire')).toBeFalse();
    await service.reload();

    expect(service.get('fhirQuestionnaire')).toEqual({id: 'other-tab'});
  });

  it('reloads the items when another tab writes them to IndexedDB', async () => {
    const service = createService();
    await service.init();
    const otherTab = createService();
    await otherTab.init();

    await otherTab.setItems({fhirQuestionnaire: {id: 'other-tab'}});

    await waitUntil(() => service.has('fhirQuestionnaire'));
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'other-tab'});
  });

  it('reloads the items when another tab writes them to localStorage', async () => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.throwError(new DOMException('Access is denied', 'SecurityError'));
    const service = createService();
    await service.init();
    expect(service.backend).toBe('localStorage');

    // The storage event is fired only in the other tabs, so it is dispatched here.
    localStorage.setItem('fhirQuestionnaire', '{"id":"other-tab"}');
    window.dispatchEvent(new StorageEvent('storage', {key: 'fhirQuestionnaire'}));

    await waitUntil(() => service.has('fhirQuestionnaire'));
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'other-tab'});
  });

  it('reloads the items when the page becomes visible', async () => {
    const visibilityState = spyOnProperty(document, 'visibilityState', 'get').and.returnValue('hidden');
    const service = createService();
    await service.init();
    await writeDb('fhirQuestionnaire', '{"id":"missed"}');
    const reload = spyOn(service, 'reload').and.callThrough();

    showPage();
    expect(reload).not.toHaveBeenCalled();
    visibilityState.and.returnValue('visible');
    showPage();

    await waitUntil(() => service.has('fhirQuestionnaire'));
    expect(service.get('fhirQuestionnaire')).toEqual({id: 'missed'});
  });

  it('reloads once more if a change is announced during a reload', async () => {
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    const service = createService();
    await service.init();
    const reloads: (() => void)[] = [];
    const reload = spyOn(service, 'reload').and.callFake(() => new Promise<void>((resolve) => reloads.push(resolve)));

    showPage();
    showPage();
    showPage();
    expect(reload).toHaveBeenCalledTimes(1);
    reloads[0]();
    await waitUntil(() => reload.calls.count() === 2);
    reloads[1]();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('keeps the revision if the reloaded items have not changed', async () => {
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'saved'}});
    const revision = service.revision;

    await service.reload();

    expect(service.revision).toBe(revision);
  });

  describe('unload guard', () => {
    /**
     * Run the service's beforeunload handler. The event is not dispatched on window, because
     * Karma reports a beforeunload event as a full page reload.
     *
     * @param service - Service whose handler is run.
     * @returns The event, canceled when leaving the page must be confirmed.
     */
    const runBeforeUnload = (service: AutosaveStorageService): BeforeUnloadEvent => {
      const event = new Event('beforeunload', {cancelable: true}) as BeforeUnloadEvent;
      service['onBeforeUnload'](event);
      return event;
    };

    /**
     * Make the IndexedDB writes of a service wait until they are released.
     *
     * @param service - Initialized service.
     * @returns Function releasing the writes waiting so far, and the spy of the writes.
     */
    const holdWrites = (service: AutosaveStorageService): {release: () => void, writes: jasmine.Spy} => {
      const write = service['writeToIndexedDB'].bind(service);
      const held: (() => void)[] = [];
      const writes = spyOn<any>(service, 'writeToIndexedDB').and.callFake((changes: Map<string, string | null>) =>
        new Promise<void>((resolve) => held.push(resolve)).then(() => write(changes)));
      return {release: () => held.splice(0).forEach((release) => release()), writes};
    };

    it('asks to confirm leaving the page until the queued writes finish', async () => {
      const service = createService();
      await service.init();
      const {release, writes} = holdWrites(service);
      expect(service.hasPendingWrites).toBeFalse();
      expect(runBeforeUnload(service).defaultPrevented).toBeFalse();

      const first = service.setItems({fhirQuestionnaire: {id: '1'}});
      await Promise.resolve();
      const second = service.setItems({fhirQuestionnaire: {id: '2'}});
      expect(service.hasPendingWrites).toBeTrue();
      expect(runBeforeUnload(service).defaultPrevented).toBeTrue();

      release();
      await first;
      expect(service.hasPendingWrites).toBeTrue();
      await waitUntil(() => writes.calls.count() === 2);
      release();
      await second;
      expect(service.hasPendingWrites).toBeFalse();
      expect(runBeforeUnload(service).defaultPrevented).toBeFalse();
    });

    it('guards debounced edits through a failed write and until the newest edit is saved', async () => {
      const service = createService();
      await service.init();
      service.markFormChanged();
      expect(service.hasPendingWrites).toBeFalse();
      expect(runBeforeUnload(service).defaultPrevented).toBeTrue();
      const write = spyOn<any>(service, 'writeToIndexedDB').and.rejectWith(new Error('Write failed'));
      await expectAsync(service.setItems({fhirQuestionnaire: {id: 'first'}})).toBeRejected();
      expect(runBeforeUnload(service).defaultPrevented).toBeTrue();

      write.and.callThrough();
      const first = service.setItems({fhirQuestionnaire: {id: 'first'}});
      service.markFormChanged();
      await first;
      await service.setItems({state: 'fl-editor'});
      expect(runBeforeUnload(service).defaultPrevented).toBeTrue();
      await service.setItems({fhirQuestionnaire: {id: 'second'}});
      expect(runBeforeUnload(service).defaultPrevented).toBeFalse();
    });

    it('stops asking after a failed write', async () => {
      const service = createService();
      await service.init();
      spyOn<any>(service, 'writeToIndexedDB').and.rejectWith(new DOMException('Full', 'QuotaExceededError'));

      const failed = service.setItems({fhirQuestionnaire: {id: 'too-large'}});
      expect(service.hasPendingWrites).toBeTrue();
      await expectAsync(failed).toBeRejected();

      expect(service.hasPendingWrites).toBeFalse();
    });

    it('does not ask when the guard is disabled', async () => {
      const service = createService();
      await service.init();
      const {release, writes} = holdWrites(service);
      service.isUnloadGuardEnabled = () => false;

      const pending = service.setItems({fhirQuestionnaire: {id: '1'}});

      expect(service.hasPendingWrites).toBeTrue();
      expect(runBeforeUnload(service).defaultPrevented).toBeFalse();
      await waitUntil(() => writes.calls.count() === 1);
      release();
      await pending;
    });

    it('listens for page unloads only while browser storage is used', async () => {
      const addListener = spyOn(window, 'addEventListener').and.callThrough();
      const removeListener = spyOn(window, 'removeEventListener').and.callThrough();
      const memory = createService();
      await memory.setItems({fhirQuestionnaire: {id: '1'}});
      expect(memory.hasPendingWrites).toBeFalse();

      const service = createService();
      await service.init();
      const handler = service['onBeforeUnload'];
      expect(addListener).toHaveBeenCalledWith('beforeunload', handler);

      service.ngOnDestroy();
      expect(removeListener).toHaveBeenCalledWith('beforeunload', handler);
    });
  });

  it('stops reloading the items when it is destroyed', async () => {
    spyOn(console, 'warn');
    spyOn(indexedDB, 'open').and.throwError(new DOMException('Access is denied', 'SecurityError'));
    spyOnProperty(document, 'visibilityState', 'get').and.returnValue('visible');
    const service = createService();
    await service.init();
    const reload = spyOn(service, 'reload').and.resolveTo();

    service.ngOnDestroy();
    window.dispatchEvent(new StorageEvent('storage', {key: 'fhirQuestionnaire'}));
    showPage();

    expect(reload).not.toHaveBeenCalled();
  });

  it('closes the database, and forgets its items, when another tab deletes it', async () => {
    const service = createService();
    await service.init();
    await service.setItems({fhirQuestionnaire: {id: 'saved'}});

    await deleteDb(dbName);

    expect(service.has('fhirQuestionnaire')).toBeFalse();
    await service.setItems({state: 'fl-editor'});
    expect(await readDb()).toEqual({state: '"fl-editor"'});
  });

  it('creates the object store if the database exists without it', async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    const service = createService();

    await service.init();
    await service.setItems({state: 'fl-editor'});

    expect(service.backend).toBe('indexedDB');
    expect(await readDb()).toEqual({state: '"fl-editor"'});
  });
});
