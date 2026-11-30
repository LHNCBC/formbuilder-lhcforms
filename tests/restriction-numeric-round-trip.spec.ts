import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

function moveBounds(item: any, type: string) {
  const from = type === 'integer' ? 'valueDecimal' : 'valueInteger';
  const to = type === 'integer' ? 'valueInteger' : 'valueDecimal';
  item.type = type;
  for (const extension of item.extension) {
    extension[to] = extension[from];
    delete extension[from];
    if (extension[`_${from}`]) {
      extension[`_${to}`] = extension[`_${from}`];
      delete extension[`_${from}`];
    }
  }
}

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const version of ['R4', 'R5']) {
  test(`should restore numeric bounds after an integer/decimal round trip and ${version} export/reimport`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    const expected = await PWUtils.uploadFile(page, 'restriction-numeric-round-trip.json');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const rows = page.locator('lfb-restrictions tbody tr');
    const assertItems = async () => {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    };

    for (const [index, item] of expected.item.entries()) {
      await PWUtils.clickTreeNode(page, item.text);
      await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'integer'});
      moveBounds(item, 'integer');
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(2);
      await assertItems();

      // An unrelated edit and item switch must retain numeric values and their metadata.
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
      await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
      await rows.last().getByRole('textbox').fill('12');
      item.maxLength = 12;
      await assertItems();
      await PWUtils.clickTreeNode(page, expected.item[1 - index].text);
      await PWUtils.clickTreeNode(page, item.text);
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(2);

      await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'decimal'});
      moveBounds(item, 'decimal');
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(0);
      await assertItems();
    }
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);

    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    await expect(page.locator('lfb-restriction-conflict-dlg')).toHaveCount(0);
    const path = testInfo.outputPath(`numeric-round-trip.${version}.json`);
    await (await downloading).saveAs(path);
    expect(JSON.parse(await fs.readFile(path, 'utf8')).item).toEqual(expected.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(path);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const item of expected.item) {
      await PWUtils.clickTreeNode(page, item.text);
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(0);
    }
    await assertItems();
  });

  test(`should keep imported numeric strings invalid through an integer/decimal round trip and ${version} export`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    const expected = JSON.parse(await fs.readFile('tests/fixtures/restriction-numeric-round-trip.json', 'utf8'));
    expected.title = 'Imported numeric restriction strings';
    expected.item = expected.item.slice(0, 1);
    for (const extension of expected.item[0].extension) extension.valueDecimal = String(extension.valueDecimal);
    await page.locator('input[type="file"]').setInputFiles({name: 'numeric-strings.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(expected))});
    const review = page.locator('lfb-restriction-import-dlg');
    await expect(review.locator('tbody tr')).toHaveCount(2);
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickTreeNode(page, expected.item[0].text);
    await PWUtils.clickMenuBarButton(page, 'Edit form attributes');
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickTreeNode(page, expected.item[0].text);
    const rows = page.locator('lfb-restrictions tbody tr');

    for (const type of ['integer', 'decimal']) {
      await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: type});
      moveBounds(expected.item[0], type);
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(2);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
    await expect(rows.locator('[role="alert"]')).toHaveCount(2);
    for (const alert of await rows.locator('[role="alert"]').all()) await expect(alert).toContainText('imported value is text');

    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const warning = page.locator('lfb-restriction-conflict-dlg');
    await expect(warning.locator('tbody tr')).toHaveCount(2);
    const downloading = page.waitForEvent('download');
    await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
    const path = testInfo.outputPath(`imported-numeric-strings.${version}.json`);
    await (await downloading).saveAs(path);
    expect(JSON.parse(await fs.readFile(path, 'utf8')).item).toEqual(expected.item);
  });
}
