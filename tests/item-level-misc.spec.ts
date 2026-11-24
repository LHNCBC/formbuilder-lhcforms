import {test, expect} from '@playwright/test';
import { MainPO } from './po/main-po';
import {PWUtils} from "./pw-utils";

test.describe('item-level fields', () => {
  let mainPO: MainPO;

  test.beforeEach(async ({page}) => {
    await page.goto('/');
    mainPO = new MainPO(page);
    await mainPO.loadILPage();
  });

  test('should show correct units when adding loinc question of a decimal type', async ({page}) => {
    await page.getByRole('button', {name: 'Add new item from LOINC'}).click();
    const dlg = page.getByRole('dialog', {name: 'Add LOINC item'});
    await expect(dlg).toBeVisible();
    await dlg.getByLabel('Question').click();
    const inputEl = dlg.getByLabel('Search for a LOINC item:');
    await inputEl.fill('18833-4');
    await expect(dlg.getByRole('listbox')).toBeVisible();
    await dlg.getByRole('option', {name: /18833-4/}).click();
    await expect(inputEl).toHaveValue('18833-4: Body weight');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect(page.locator('input[id^="units"]')).toHaveValue('kilogram');
  });

  test('should add a LOINC panel', async ({page, browser}) => {
    await page.getByRole('button', {name: 'Add new item from LOINC'}).click();
    const dlg = page.getByRole('dialog', {name: 'Add LOINC item'});
    await expect(dlg).toBeVisible();
    await dlg.getByLabel('Panel').click();
    const inputEl = dlg.getByLabel('Search for a LOINC item:');
    await inputEl.fill('34565-2');
    await expect(dlg.getByRole('listbox')).toBeVisible();
    await dlg.getByRole('option', {name: /34565-2/}).click();
    await expect(inputEl).toHaveValue('34565-2: Vital signs, weight & height panel');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect(page.getByLabel('Question text', {exact: true})).toHaveValue('Vital signs, weight and height panel');
  });

  test('should import help text item from file and the autosaved form', async ({page, browser}) => {
    const newHelpText = 'testing help text from the autosaved form';
    const helpTextInputEl = page.getByLabel('Help text', {exact: true});
    const helpString = /^A <b>plain<\/b> text instruction/;
    await PWUtils.uploadFile(page, 'help-text-sample1.json', true);
    await PWUtils.getButton(page, 'Toolbar with button groups', 'Edit questions').click();
    await expect(helpTextInputEl).toHaveValue(helpString);
    const qJson = await PWUtils.getQuestionnaireJSON(page, 'R4');
    expect(qJson.item[0].item[2].text).toMatch(helpString);
    expect(qJson.item[0].item[2].type).toEqual('display');
    expect(qJson.item[0].item[2].extension).toEqual(PWUtils.helpTextExtension);

    await helpTextInputEl.clear();
    await helpTextInputEl.fill(newHelpText);
    // Capture the browser storage, including the autosaved form in IndexedDB, to initiate next session with it.
    // Wait until debounce time (500ms) before capturing the storage.
    await PWUtils.waitUntilAutoSavedItemIsUpdated(page, 'fhirQuestionnaire', newHelpText);
    const sState = await page.context().storageState({indexedDB: true});
    const context = await browser.newContext({storageState: sState});
    page = await context.newPage();
    await page.goto('/');

    await page.getByLabel('Would you like to start from where you left off before?').click();
    await page.getByRole('button', {name: 'Continue'}).click();
    await expect(helpTextInputEl).toHaveValue(newHelpText);
  });
});
