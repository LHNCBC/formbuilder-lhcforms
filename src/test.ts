// This file is required by karma.conf.js and loads recursively all the .spec and framework files
import './app/testing/karma-lforms-loader.js';
import 'zone.js/testing';
import { NgModule, provideZoneChangeDetection } from '@angular/core';
import { TestBed, getTestBed } from '@angular/core/testing';
import {
  BrowserTestingModule,
  platformBrowserTesting
} from '@angular/platform-browser/testing';
import {AUTOSAVE_DB_NAME, AutosaveStorageService} from './app/services/autosave-storage.service';

// Use the same change detection as the application bootstrap.
@NgModule({ providers: [provideZoneChangeDetection()] })
class ZoneTestingModule {}

getTestBed().initTestEnvironment(
  [BrowserTestingModule, ZoneTestingModule],
  platformBrowserTesting()
);

// Isolate the autosaved form of each test. The app initializer's AutosaveStorageService.init() is
// stubbed, because the tests do not wait for it, so the items stay in the memory of the test's
// service. A test of the storage calls the original init() with
// (AutosaveStorageService.prototype.init as jasmine.Spy).and.callThrough(); it then uses a
// database of its own, which the test deletes.
let autosaveDbCount = 0;

beforeEach(() => {
  const dbName = `formbuilder-unit-test-${Date.now()}-${autosaveDbCount++}`;
  TestBed.configureTestingModule({providers: [{provide: AUTOSAVE_DB_NAME, useValue: dbName}]});
  spyOn(AutosaveStorageService.prototype, 'init').and.resolveTo();
});
