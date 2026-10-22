import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const url = 'http://hl7.org/fhir/StructureDefinition/regex';
const message = 'Regex pattern is invalid.';
const rows = (page: Page) => page.locator('lfb-restrictions tbody tr');
const importReview = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const warning = (page: Page) => page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
const tooltip = (page: Page) => page.locator('.mat-mdc-tooltip-show .mat-mdc-tooltip-surface').filter({hasText: message});
const itemErrors = (page: Page) => page.locator('mat-sidenav-content > div.mt-1 > ul > li.text-danger > ul > li');

async function start(page: Page, type: string) {
  await page.goto('/');
  await new MainPO(page).loadILPage();
  await PWUtils.selectDataType(page, type);
  await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
  await rows(page).first().getByRole('combobox').selectOption({label: 'Regex pattern'});
}

for (const type of ['string', 'text']) {
  test(`should validate ${type} regex syntax and preserve original text until corrected or cleared`, async ({page}) => {
    await start(page, type);
    const input = rows(page).first().getByRole('textbox');
    const icon = rows(page).first().locator('.error-column .errors');
    for (const pattern of ['[abc', '(test', 'a{2,1}']) {
      await input.fill(pattern);
      await expect(input).toHaveValue(pattern);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toHaveClass(/\binvalid\b/);
      await expect(itemErrors(page)).toHaveText([message]);
      const errorId = await input.getAttribute('aria-describedby');
      await expect(page.locator(`[id="${errorId}"]`)).toHaveText(message);
      await input.blur();
      await input.hover();
      await icon.hover();
      await expect(tooltip(page)).toBeVisible();
      await input.hover();
      await expect(tooltip(page)).not.toBeVisible();
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
      for (const version of ['R4', 'R5']) {
        const item = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[0];
        expect(item.extension).toEqual([{url, valueString: pattern}]);
      }
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).focus();
      await page.keyboard.press('Shift+Tab');
      await expect(icon).toBeFocused();
      await expect(tooltip(page)).toBeVisible();
      await input.fill('^[a-z]+$');
      await expect(input).not.toHaveAttribute('aria-invalid', 'true');
      await expect(icon).toHaveCount(0);
      await expect(itemErrors(page)).toHaveCount(0);
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    }
    // Match Preview's raw and /pattern/flags formats; retain escapes and surrounding spaces.
    for (const pattern of ['^\\d{2}\\.\\d{2}$', '/^[a-z]+$/i', '/a\\/b/i', ' [a-z]+ ']) {
      await input.fill(pattern);
      await expect(input).not.toHaveAttribute('aria-invalid', 'true');
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toEqual([{url, valueString: pattern}]);
    }
    await input.fill('/test/ii');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await input.fill('');
    await expect(icon).toHaveCount(0);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toBeUndefined();
  });
}

test('should warn for unvisited regex errors and preserve patterns and metadata through Preview, R4/R5 downloads, and reimport', async ({page}, testInfo) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  const fixture = await PWUtils.uploadFile(page, 'restriction-regex-invalid.json');
  await expect(importReview(page).locator('tbody tr')).toHaveCount(3);
  await expect(importReview(page).locator('tbody td:last-child')).toHaveText([message, message, message]);
  await expect(importReview(page)).toContainText('linkId: reference');
  await expect(importReview(page)).toContainText('linkId: notes');
  await expect(importReview(page)).toContainText('linkId: code');
  await importReview(page).getByRole('button', {name: 'Continue import'}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  await page.getByRole('button', {name: 'Preview', exact: true}).click();
  await expect(warning(page)).not.toBeVisible();
  await page.locator('lfb-preview-dlg .preview-restriction-warning').getByRole('button', {name: 'Show issues', exact: true}).click();
  await expect(page.locator('lfb-preview-dlg .preview-restriction-warning tbody tr')).toHaveCount(3);
  await page.getByText('View/Validate Questionnaire JSON', {exact: true}).first().click();
  for (const version of ['R4', 'R5']) {
    await page.getByText(version + ' Version', {exact: true}).click();
    await page.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
    expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(fixture.item);
  }
  await page.locator('mat-dialog-actions').getByRole('button', {name: 'Close', exact: true}).click();
  let exported: any;
  for (const version of ['R4', 'R5']) {
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const downloadPromise = page.waitForEvent('download');
    await warning(page).getByRole('button', {name: 'Export anyway'}).click();
    const file = testInfo.outputPath(`invalid-regex.${version}.json`);
    await (await downloadPromise).saveAs(file);
    exported = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(exported.item).toEqual(fixture.item);
  }
  await page.locator('input[type="file"]').setInputFiles({name: 'exported-regex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported))});
  await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
  await expect(importReview(page).locator('tbody tr')).toHaveCount(3);
  await importReview(page).getByRole('button', {name: 'Continue import'}).click();
  await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
  await PWUtils.clickAndToggleTreeNode(page, 'Details');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
  for (const [name, pattern] of [['Reference', '[abc'], ['Notes', '(test'], ['Code', 'a{2,1}'], ['Reference', '[abc']]) {
    await PWUtils.clickTreeNode(page, name);
    await expect(rows(page).getByRole('textbox')).toHaveValue(pattern);
    await expect(rows(page).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await expect(itemErrors(page)).toHaveText([message]);
  }
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(fixture.item);
  await rows(page).locator('.error-column .errors').hover();
  await expect(tooltip(page)).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('regex-error-tooltip.png')});
  for (const name of ['Reference', 'Notes', 'Code']) {
    await PWUtils.clickTreeNode(page, name);
    await rows(page).getByRole('textbox').fill('^[a-z]+$');
    await expect(rows(page).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
  }
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  await page.getByRole('button', {name: 'Preview', exact: true}).click();
  await expect(page.getByText('View/Validate Questionnaire JSON', {exact: true})).toBeVisible();
  await expect(warning(page)).not.toBeVisible();
  await expect(page.locator('lfb-preview-dlg .preview-restriction-warning')).toHaveCount(0);
});

test('should clear only the corrected restriction error and revalidate on type changes', async ({page}) => {
  await start(page, 'string');
  await rows(page).first().getByRole('textbox').fill('[abc');
  for (const [index, label, value] of [[1, 'Maximum length', '2'], [2, 'Minimum length', '5']] as const) {
    await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    await rows(page).nth(index).getByRole('combobox').selectOption({label});
    await rows(page).nth(index).getByRole('textbox').fill(value);
  }
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(3);
  await rows(page).nth(1).getByRole('textbox').fill('10abc');
  await expect(itemErrors(page)).toHaveCount(2);
  await expect(itemErrors(page).filter({hasText: 'Maximum length must be numeric.'})).toHaveCount(1);
  await expect(itemErrors(page).filter({hasText: message})).toHaveCount(1);
  await rows(page).nth(1).getByRole('textbox').fill('5');
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(1);
  await PWUtils.selectDataType(page, 'text');
  const regexRow = rows(page).filter({has: page.locator('option:checked', {hasText: 'Regex pattern'})});
  await expect(regexRow.getByRole('textbox')).toHaveValue('[abc');
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(1);
  await PWUtils.selectDataType(page, 'integer');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  await PWUtils.selectDataType(page, 'string');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
});
