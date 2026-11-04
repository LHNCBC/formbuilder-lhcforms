import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const rows = (page: Page) => page.locator('lfb-restrictions tbody tr');
const importReview = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const warning = (page: Page) => page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
const url = (name: string) => `http://hl7.org/fhir/StructureDefinition/${name}`;

const cases = [
  {type: 'integer', operator: 'maxValue', label: 'Maximum value', bad: '10abc', reason: 'must be numeric', good: '-10', field: 'valueInteger'},
  {type: 'integer', operator: 'minValue', label: 'Minimum value', bad: '1.5', reason: 'must be a whole number', good: '-1', field: 'valueInteger'},
  {type: 'decimal', operator: 'maxValue', label: 'Maximum value', bad: '1.5abc', reason: 'must be numeric', good: '-1.25', field: 'valueDecimal'},
  {type: 'decimal', operator: 'minValue', label: 'Minimum value', bad: '1e999', reason: 'must be a finite number', good: '0.1', field: 'valueDecimal'},
  {type: 'string', operator: 'maxLength', label: 'Maximum length', bad: '10abc', reason: 'must be numeric', good: '10'},
  {type: 'text', operator: 'maxLength', label: 'Maximum length', bad: ' ', reason: 'cannot be empty', good: '0'},
  {type: 'string', operator: 'minLength', label: 'Minimum length', bad: '-1', reason: 'cannot be negative', good: '0', field: 'valueInteger'},
  {type: 'decimal', operator: 'minLength', label: 'Minimum length', bad: '1.5', reason: 'must be a whole number', good: '1', field: 'valueInteger'},
  {type: 'integer', operator: 'maxLength', label: 'Maximum length', bad: '2147483648', reason: 'is outside the supported range', good: '2147483647'}
];

async function valueInModel(page: Page, entry: typeof cases[number], version: string) {
  const item = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[0];
  return entry.operator === 'maxLength' ? item.maxLength : item.extension?.find(extension => extension.url === url(entry.operator))?.[entry.field];
}

for (const entry of cases) {
  test(`should retain invalid ${entry.type} ${entry.operator} text and clear errors after correction`, async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadILPage();
    await PWUtils.selectDataType(page, entry.type);
    await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
    await rows(page).first().getByRole('combobox').selectOption({label: entry.label});
    const input = rows(page).first().getByRole('textbox');
    await input.fill(entry.bad);
    await expect(input).toHaveValue(entry.bad);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    const icon = rows(page).first().locator('.error-column .errors');
    await expect(icon).toBeVisible();
    await input.blur();
    await input.hover();
    await icon.hover();
    await expect(page.locator('.mat-mdc-tooltip-show .mat-mdc-tooltip-surface').filter({hasText: entry.label + ' ' + entry.reason + '.'})).toBeVisible();
    await input.hover();
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
    for (const version of ['R4', 'R5']) expect(await valueInModel(page, entry, version)).toBe(entry.bad);
    await input.fill(entry.good);
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(icon).toHaveCount(0);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    expect(await valueInModel(page, entry, 'R5')).toBe(Number(entry.good));
  });
}


async function upload(page: Page, questionnaire: object) {
  await page.locator('input[type="file"]').setInputFiles({name: 'invalid-numbers.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))});
}

for (const version of ['R4', 'R5']) {
  test(`should import ${version} null item entries while preserving restriction warnings and values`, async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const question = {id: 'original-id', linkId: 'q', type: 'string', text: 'Question', maxLength: 'bad'};
    const nested = {linkId: 'nested', type: 'integer', text: 'Nested question', extension: [
      {url: url('maxValue'), valueInteger: '10abc', id: 'restriction-id'}
    ]};
    await upload(page, {
      resourceType: 'Questionnaire', status: 'draft', title: 'Null item import',
      meta: {profile: [`http://hl7.org/fhir/${version === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]},
      item: [null, question, null, {linkId: 'group', type: 'group', text: 'Group', item: [null, nested, null]}, null]
    });
    await expect(importReview(page).locator('tbody tr')).toHaveCount(2);
    await expect(importReview(page)).toContainText('Maximum length must be numeric.');
    await expect(importReview(page)).toContainText('Maximum value must be numeric.');
    await importReview(page).getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Null item import');
    for (const target of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, target)).item).toEqual([
        question, {linkId: 'group', type: 'group', text: 'Group', item: [nested]}
      ]);
    }
    await page.getByRole('button', {name: 'Edit questions', exact: true}).first().click();
    await expect(page.locator('tree-root')).toContainText('Question');
    await expect(page.locator('tree-root')).toContainText('Group');
    expect(errors).toEqual([]);
  });
}

test('should retain restriction values on their own questions when cleanup removes an earlier empty item', async ({page}, testInfo) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  const fixture = await PWUtils.uploadFile(page, 'restriction-item-position.json');
  await expect(importReview(page).locator('tbody tr')).toHaveCount(1);
  await expect(importReview(page)).toContainText('linkId: A');
  await importReview(page).getByRole('button', {name: 'Continue import'}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  const expected = [{linkId: 'A', maxLength: 'bad'}, {linkId: 'B', maxLength: 10}];
  const values = (questionnaire: any) => questionnaire.item.map(({linkId, maxLength}) => ({linkId, maxLength}));
  await page.getByRole('button', {name: 'Preview', exact: true}).click();
  const previewWarning = page.locator('lfb-preview-dlg .preview-restriction-warning');
  await previewWarning.getByRole('button', {name: 'Show issues', exact: true}).click();
  await expect(previewWarning.locator('tbody tr')).toHaveCount(1);
  await expect(previewWarning).toContainText('linkId: A');
  await expect(previewWarning).not.toContainText('linkId: B');
  await page.getByText('View/Validate Questionnaire JSON', {exact: true}).first().click();
  for (const version of ['R4', 'R5']) {
    await page.getByText(version + ' Version', {exact: true}).click();
    await page.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
    expect(values(JSON.parse(await PWUtils.getClipboardContent(page)))).toEqual(expected);
  }
  await page.locator('mat-dialog-actions').getByRole('button', {name: 'Close', exact: true}).click();
  for (const version of ['R4', 'R5']) {
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    await expect(warning(page).locator('tbody tr')).toHaveCount(1);
    await expect(warning(page)).toContainText('linkId: A');
    await expect(warning(page)).not.toContainText('linkId: B');
    const downloadPromise = page.waitForEvent('download');
    await warning(page).getByRole('button', {name: 'Export anyway'}).click();
    const output = testInfo.outputPath(`item-position.${version}.json`);
    await (await downloadPromise).saveAs(output);
    expect(values(JSON.parse(await fs.readFile(output, 'utf8')))).toEqual(expected);
  }
});

test('should warn for unvisited items and preserve invalid text in Preview, downloads, and reopened editors', async ({page}, testInfo) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  const fixture = await PWUtils.readJSONFile('restriction-numeric-invalid.json');
  await upload(page, fixture);
  await expect(importReview(page).locator('tbody tr')).toHaveCount(5);
  await expect(importReview(page)).toContainText('linkId: name');
  await expect(importReview(page)).toContainText('Some values are not valid FHIR.');
  await expect(importReview(page).locator('tbody td:last-child')).toHaveText([
    'Maximum length cannot be empty.', 'Minimum length cannot be empty.',
    'Maximum value must be numeric.', 'Minimum value must be numeric.', 'Maximum size cannot be negative.'
  ]);
  await importReview(page).screenshot({path: testInfo.outputPath('numeric-restriction-warning.png')});
  await importReview(page).getByRole('button', {name: 'Continue import'}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  await page.getByRole('button', {name: 'Preview', exact: true}).click();
  await expect(warning(page)).not.toBeVisible();
  await page.locator('lfb-preview-dlg .preview-restriction-warning').getByRole('button', {name: 'Show issues', exact: true}).click();
  await expect(page.locator('lfb-preview-dlg .preview-restriction-warning tbody tr')).toHaveCount(5);
  await page.getByText('View/Validate Questionnaire JSON', {exact: true}).first().click();
  for (const version of ['R4', 'R5']) {
    await page.getByText(version + ' Version', {exact: true}).click();
    await page.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
    expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(fixture.item);
  }
  await page.locator('mat-dialog-actions').getByRole('button', {name: 'Close', exact: true}).click();
  let exported: object;
  for (const version of ['R4', 'R5']) {
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const downloadPromise = page.waitForEvent('download');
    await warning(page).getByRole('button', {name: 'Export anyway'}).click();
    const file = testInfo.outputPath(`invalid.${version}.json`);
    await (await downloadPromise).saveAs(file);
    exported = JSON.parse(await fs.readFile(file, 'utf8'));
    expect((exported as any).item).toEqual(fixture.item);
  }
  await upload(page, exported);
  await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
  await expect(importReview(page).locator('tbody tr')).toHaveCount(5);
  await importReview(page).getByRole('button', {name: 'Continue import'}).click();
  await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
  await PWUtils.clickAndToggleTreeNode(page, 'Details');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(5);
  for (const [name, values] of [['Patient name', [' ', ' ']], ['Score', ['10abc']], ['Ratio', ['1.5abc']], ['Report', ['-1']]] as const) {
    await PWUtils.clickTreeNode(page, name);
    await expect(rows(page).getByRole('textbox')).toHaveCount(values.length);
    for (const [index, value] of values.entries()) {
      await expect(rows(page).nth(index).getByRole('textbox')).toHaveValue(value);
      await expect(rows(page).nth(index).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    }
  }
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(fixture.item);
  const size = page.getByRole('textbox', {name: 'Maximum size value'});
  const unit = page.getByRole('combobox', {name: 'Maximum size unit'});
  await expect(unit).toHaveValue(/MB$/);
  await size.fill('10abc');
  await unit.selectOption({label: 'GB'});
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[1].item[3].extension[0].valueDecimal).toBe('10abc GB');
  await PWUtils.clickTreeNode(page, 'Score');
  await PWUtils.expectDataTypeValue(page, /integer/);
  await expect(rows(page).getByRole('textbox')).toHaveValue('10abc');
  await PWUtils.clickTreeNode(page, 'Report');
  await expect(size).toHaveValue('10abc');
  await expect(unit).toHaveValue(/GB$/);
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[1].item[3].extension[0]).toEqual({url: url('maxSize'), valueDecimal: '10abc GB', id: 'size-id'});
  await size.hover();
  await rows(page).locator('.error-column .errors').hover();
  await expect(page.locator('.mat-mdc-tooltip-show .mat-mdc-tooltip-surface').filter({hasText: 'Maximum size must be'})).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('numeric-restriction-errors.png')});
  await size.hover();
  await size.fill('2');
  await unit.selectOption({label: 'KB'});
  await expect(size).not.toHaveAttribute('aria-invalid', 'true');
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[1].item[3].extension[0].valueDecimal).toBe(2048);
});

test('should retain malformed and overflowing attachment sizes, accept zero and fractions, and remove an empty size', async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadILPage();
  await PWUtils.selectDataType(page, 'attachment');
  await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
  await rows(page).first().getByRole('combobox').selectOption({label: 'Maximum size'});
  const input = page.getByRole('textbox', {name: 'Maximum size value'});
  const unit = page.getByRole('combobox', {name: 'Maximum size unit'});
  await unit.selectOption({label: 'MB'});
  for (const invalid of ['abc', 'NaN', 'Infinity', '1e999', '1e308', ' ']) {
    await input.fill(invalid);
    await expect(input).toHaveValue(invalid);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(1);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension[0].valueDecimal).toBe(invalid + ' MB');
  }
  for (const [text, bytes] of [['0', 0], ['0.5', 524288], ['0.000001', 1]] as const) {
    await input.fill(text);
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension[0].valueDecimal).toBe(bytes);
  }
  await input.fill('');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toBeUndefined();
});

test('should update numeric and pair errors independently and allow canceling invalid imports', async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadILPage();
  await PWUtils.selectDataType(page, 'integer');
  await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
  for (const [index, label, value] of [[0, 'Minimum value', '10abc'], [1, 'Maximum value', '5'], [2, 'Maximum length', '2'], [3, 'Minimum length', '5']] as const) {
    if (index) await page.getByRole('button', {name: 'Add new restriction'}).click();
    await rows(page).nth(index).getByRole('combobox').selectOption({label});
    await rows(page).nth(index).getByRole('textbox').fill(value);
  }
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(3);
  await rows(page).nth(0).getByRole('textbox').fill('10');
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(4);
  await rows(page).nth(1).getByRole('textbox').fill('10');
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(2);
  await rows(page).nth(3).getByRole('textbox').fill('');
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  const before = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
  await upload(page, await PWUtils.readJSONFile('restriction-numeric-invalid.json'));
  await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
  await importReview(page).getByRole('button', {name: 'Cancel import', exact: true}).click();
  expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(before);
});
