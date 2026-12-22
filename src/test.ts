// This file is required by karma.conf.js and loads recursively all the .spec and framework files
import './app/testing/karma-lforms-loader.js';
import 'zone.js/testing';
import { NgModule, provideZoneChangeDetection } from '@angular/core';
import { getTestBed } from '@angular/core/testing';
import {
  BrowserTestingModule,
  platformBrowserTesting
} from '@angular/platform-browser/testing';

// Use the same change detection as the application bootstrap.
@NgModule({ providers: [provideZoneChangeDetection()] })
class ZoneTestingModule {}

getTestBed().initTestEnvironment(
  [BrowserTestingModule, ZoneTestingModule],
  platformBrowserTesting()
);
