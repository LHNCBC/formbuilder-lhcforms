import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const version of ['R4', 'R5']) {
  test(`should migrate restriction metadata during type changes and corrections through ${version} export and reimport`, async ({page}, testInfo) => {
    const expected = await PWUtils.uploadFile(page, 'restriction-metadata-migration.json');
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expect(review.locator('tbody tr')).toHaveCount(3);
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const rows = page.locator('lfb-restrictions tbody tr');
    const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
    const move = (extension, from: string, to: string, value) => {
      extension[to] = value;
      extension[`_${to}`] = extension[`_${from}`];
      delete extension[from];
      delete extension[`_${from}`];
    };
    const assertItems = async () => {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    };

    await PWUtils.clickTreeNode(page, 'Decimal maximum');
    await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'integer'});
    expected.item[0].type = 'integer';
    move(expected.item[0].extension[0], 'valueDecimal', 'valueInteger', 2);
    await assertItems();

    await PWUtils.clickTreeNode(page, 'Integer bounds');
    await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'decimal'});
    expected.item[1].type = 'decimal';
    for (const extension of expected.item[1].extension) move(extension, 'valueInteger', 'valueDecimal', extension.valueInteger);
    await assertItems();

    await PWUtils.clickTreeNode(page, 'Wrong integer maximum');
    const maximum = rowFor('Maximum value').getByRole('textbox');
    await expect(maximum).toHaveAttribute('aria-invalid', 'true');
    await maximum.fill('6');
    move(expected.item[2].extension[0], 'valueDecimal', 'valueInteger', 6);
    await expect(maximum).not.toHaveAttribute('aria-invalid', 'true');
    await assertItems();

    await PWUtils.clickTreeNode(page, 'Wrong MIME field');
    await rows.first().locator('input[list]').fill('image/jpeg');
    move(expected.item[3].extension[0], 'valueString', 'valueCode', 'image/jpeg');
    await assertItems();

    await PWUtils.clickTreeNode(page, 'Wrong regex field');
    await rows.first().getByRole('textbox').fill('[A-Z]+');
    move(expected.item[4].extension[0], 'valueCode', 'valueString', '[A-Z]+');
    await assertItems();

    // A fractional bound cannot silently become an integer. Keep its value and metadata for correction.
    await PWUtils.clickTreeNode(page, 'Fractional maximum');
    await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'integer'});
    expected.item[5].type = 'integer';
    move(expected.item[5].extension[0], 'valueDecimal', 'valueInteger', '2.1');
    await expect(maximum).toHaveValue('2.1');
    await expect(maximum).toHaveAttribute('aria-invalid', 'true');
    await assertItems();
    await maximum.fill('3');
    expected.item[5].extension[0].valueInteger = 3;
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    await assertItems();

    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const output = testInfo.outputPath(`metadata-migration.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    await expect(review).toHaveCount(0);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const item of expected.item) await PWUtils.clickTreeNode(page, item.text);
    await assertItems();

    // Removing a restriction also removes its migrated metadata.
    await PWUtils.clickTreeNode(page, 'Decimal maximum');
    await maximum.fill('');
    delete expected.item[0].extension;
    await assertItems();
  });
}

test('should review competing metadata-only values before cleaning them on import', async ({page}) => {
  const url = 'http://hl7.org/fhir/StructureDefinition/maxValue';
  const input = {resourceType: 'Questionnaire', status: 'draft', title: 'Competing metadata', item: [
    {linkId: 'q', text: 'Integer maximum', type: 'integer', extension: [{
      url, valueInteger: 2, _valueInteger: {id: 'keep'}, _valueDecimal: {id: 'remove'}
    }]},
    {linkId: 'metadata-only', text: 'Metadata only', type: 'integer', extension: [{
      url, valueDecimal: 5, _valueInteger: {id: 'keep-only-metadata'}
    }]}
  ]};
  await page.locator('input[type="file"]').setInputFiles({name: 'competing-metadata.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input))});
  const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
  const rows = review.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Keep valueInteger: 2; remove _valueDecimal: {"id":"remove"}.');
  await expect(rows.nth(1)).toContainText('Keep _valueInteger: {"id":"keep-only-metadata"}; remove valueDecimal: 5.');
  await review.getByRole('button', {name: 'Continue import', exact: true}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(input.title);
  const expected = structuredClone(input.item);
  delete expected[0].extension[0]._valueDecimal;
  delete expected[1].extension[0].valueDecimal;
  for (const version of ['R4', 'R5']) expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await PWUtils.clickTreeNode(page, 'Metadata only');
  for (const version of ['R4', 'R5']) expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);
  await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'decimal'});
  expected[1].type = 'decimal';
  expected[1].extension[0]._valueDecimal = expected[1].extension[0]._valueInteger;
  delete expected[1].extension[0]._valueInteger;
  for (const version of ['R4', 'R5']) expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);
});
