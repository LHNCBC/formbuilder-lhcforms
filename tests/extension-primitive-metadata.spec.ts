import {test, expect, Page, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const note = (id: string) => ({id, extension: [{url: 'https://example.org/note', valueString: 'Keep this note',
  _valueString: {id: 'nested-note'}}]});
const fixture = () => ({resourceType: 'Questionnaire', status: 'draft', title: 'Extension primitive metadata', extension: [
  {url: 'https://example.org/first', id: 'first', valueString: 'abc', _valueString: note('first-note')},
  {url: 'https://example.org/second', id: 'second', valueString: 'unchanged', _valueString: note('second-note')},
  {url: 'https://example.org/parent', id: 'parent', extension: [{url: 'child', valueString: 'nested', _valueString: note('child-note')}]}
], item: [{linkId: 'q', text: 'Question', type: 'string', extension: [
  {url: 'https://example.org/item', id: 'item', valueString: 'item text', _valueString: note('item-note')}
]}]});

async function initialize(page: Page, expected: any = fixture()) {
  await page.route(/\/StructureDefinition(?:\?|\/)/, route => route.fulfill({json: {resourceType: 'Bundle', type: 'searchset', entry: []}}));
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  await page.locator('input[type="file"]').setInputFiles({name: 'extension-metadata.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(expected))});
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
  return expected;
}

async function openExtension(page: Page, scope: 'form' | 'item', index: number): Promise<Locator> {
  const host = page.locator(scope === 'form' ? 'lfb-form-fields' : 'lfb-item-component');
  const table = host.locator('lfb-extension').first();
  if (!await table.isVisible()) await host.getByRole('button', {name: 'Advanced fields', exact: true}).first().click();
  const dialog = page.locator('lfb-extension-dlg').last();
  // Advanced fields can rebuild the table after the first click.
  await expect(async () => {
    if (!await dialog.isVisible()) await table.locator('tbody tr').nth(index).getByLabel('Edit this row').click();
    await expect(dialog).toBeVisible({timeout: 2000});
  }).toPass({timeout: 10000});
  return dialog;
}

async function selectPrimitive(dialog: Locator, field: string, value: string) {
  await dialog.getByRole('combobox', {name: 'Primitive Type'}).selectOption({label: field.slice(5).replace(/^./, c => c.toLowerCase())});
  await dialog.locator(`input[id^="${field}"]`).fill(value);
}

async function save(dialog: Locator) {
  const dialogs = dialog.page().locator('lfb-extension-dlg');
  const count = await dialogs.count();
  await dialog.getByRole('button', {name: 'Save and close', exact: true}).click();
  await expect(dialogs).toHaveCount(count - 1);
  // Wait for the closing animation before saving a parent or opening another dialog.
  await expect(dialog.page().locator('mat-dialog-container')).toHaveCount(count - 1);
}

function move(extension: any, from: string, to: string, value: any) {
  const metadata = extension[`_${from}`];
  delete extension[from];
  delete extension[`_${from}`];
  extension[to] = value;
  if (metadata) extension[`_${to}`] = metadata;
}

for (const version of ['R4', 'R5']) {
  test(`should preserve a metadata-only primitive until explicitly choosing nested extensions in ${version}`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    const expected = await initialize(page, JSON.parse(await fs.readFile('tests/fixtures/extension-metadata-only.json', 'utf8')));
    const exportExtension = async (name: string) => {
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const path = testInfo.outputPath(`${name}.${version}.json`);
      await (await downloading).saveAs(path);
      return JSON.parse(await fs.readFile(path, 'utf8')).extension;
    };

    let dialog = await openExtension(page, 'form', 0);
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use a value type', dialog)).toBeChecked();
    await expect(dialog.getByRole('combobox', {name: 'Primitive Type'})).toHaveValue(/valueInteger$/);
    await expect(dialog.getByRole('button', {name: 'Add new extension', exact: true})).not.toBeVisible();
    await expect(dialog.getByRole('button', {name: 'Save and close', exact: true})).toBeDisabled();
    await dialog.getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(dialog).toBeHidden();
    expect(await exportExtension('unchanged-metadata-only')).toEqual(expected.extension);

    dialog = await openExtension(page, 'form', 0);
    await PWUtils.clickRadioButton(page, 'Value or extension?', 'Use an extension', dialog);
    await dialog.getByRole('button', {name: 'Add new extension', exact: true}).click();
    const child = page.locator('lfb-extension-dlg').last();
    await child.getByLabel('Url', {exact: true}).fill('https://example.org/child');
    await child.locator('input[id^="valueString"]').fill('Child extension value');
    await save(child);
    await save(dialog);
    expect(await exportExtension('nested-extension')).toEqual([{
      url: expected.extension[0].url,
      extension: [{url: 'https://example.org/child', valueString: 'Child extension value'}]
    }]);
  });

  test(`should migrate metadata in form, item, and nested Extension dialogs through ${version} export and reimport`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    const expected = await initialize(page);
    const assertOutput = async () => {
      const output = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
      expect(output.extension).toEqual(expected.extension);
      expect(output.item).toEqual(expected.item);
    };
    await assertOutput();
    let dialog = await openExtension(page, 'form', 0);
    await expect(dialog.getByRole('button', {name: 'Save and close', exact: true})).toBeDisabled();
    await dialog.getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(dialog).toBeHidden();
    await assertOutput();

    for (const [from, to, value] of [
      ['valueString', 'valueInteger', 5], ['valueInteger', 'valueDecimal', 2.5], ['valueDecimal', 'valueString', 'new text']
    ] as const) {
      dialog = await openExtension(page, 'form', 0);
      await selectPrimitive(dialog, to, String(value));
      await save(dialog);
      move(expected.extension[0], from, to, value);
      await assertOutput();
    }
    // Editing the scalar without changing its type also preserves metadata.
    dialog = await openExtension(page, 'form', 1);
    await dialog.locator('input[id^="valueString"]').fill('edited text');
    await save(dialog);
    expected.extension[1].valueString = 'edited text';
    await assertOutput();

    dialog = await openExtension(page, 'form', 2);
    await dialog.locator('lfb-extension tbody tr').first().getByLabel('Edit this row').click();
    const child = page.locator('lfb-extension-dlg').last();
    await selectPrimitive(child, 'valueInteger', '9');
    await save(child);
    await save(dialog);
    move(expected.extension[2].extension[0], 'valueString', 'valueInteger', 9);
    await assertOutput();

    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickTreeNode(page, 'Question');
    dialog = await openExtension(page, 'item', 0);
    await selectPrimitive(dialog, 'valueInteger', '7');
    await save(dialog);
    move(expected.item[0].extension[0], 'valueString', 'valueInteger', 7);
    await assertOutput();

    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const path = testInfo.outputPath(`metadata.${version}.json`);
    await (await downloading).saveAs(path);
    const output = JSON.parse(await fs.readFile(path, 'utf8'));
    expect(output.extension).toEqual(expected.extension);
    expect(output.item).toEqual(expected.item);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(path);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    await assertOutput();
  });

  test(`should preserve the original extension when canceling a primitive change in ${version}`, async ({page}) => {
    const expected = await initialize(page);
    const dialog = await openExtension(page, 'form', 0);
    await selectPrimitive(dialog, 'valueInteger', '5');
    await dialog.getByRole('button', {name: 'Discard changes', exact: true}).click();
    await page.locator('ngb-modal-window').getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(dialog).toBeHidden();
    const output = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
    expect(output.extension).toEqual(expected.extension);
    expect(output.item).toEqual(expected.item);
  });

  test(`should remove obsolete companions when choosing complex values or nested extensions in ${version}`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    const expected = await initialize(page);
    let dialog = await openExtension(page, 'form', 0);
    await PWUtils.clickRadioButton(page, 'Value or extension?', 'Use an extension', dialog);
    await dialog.getByRole('button', {name: 'Add new extension', exact: true}).click();
    const child = page.locator('lfb-extension-dlg').last();
    await child.getByLabel('Url', {exact: true}).fill('https://example.org/child');
    await child.locator('input[id^="valueString"]').fill('nested value');
    await save(child);
    await save(dialog);
    delete expected.extension[0].valueString;
    delete expected.extension[0]._valueString;
    expected.extension[0].extension = [{url: 'https://example.org/child', valueString: 'nested value'}];

    dialog = await openExtension(page, 'form', 1);
    await PWUtils.clickRadioButton(page, 'Value Type Category', 'General purpose datatype', dialog);
    await dialog.getByRole('combobox', {name: /^Value Type/}).selectOption({label: 'Coding'});
    await dialog.getByLabel('System', {exact: true}).fill('https://example.org/codes');
    await dialog.getByLabel('Code', {exact: true}).fill('test');
    await save(dialog);
    delete expected.extension[1].valueString;
    delete expected.extension[1]._valueString;
    expected.extension[1].valueCoding = {system: 'https://example.org/codes', code: 'test'};

    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const path = testInfo.outputPath(`other-choices.${version}.json`);
    await (await downloading).saveAs(path);
    const output = JSON.parse(await fs.readFile(path, 'utf8'));
    expect(output.extension).toEqual(expected.extension);
    expect(output.item).toEqual(expected.item);
  });
}
