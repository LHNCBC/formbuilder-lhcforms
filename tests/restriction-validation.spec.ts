import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const importReview = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const warning = (page: Page) => page.getByRole('dialog', {name: 'Conflicting restrictions', exact: true});
const rows = (page: Page) => page.locator('lfb-restrictions tbody tr');
const tooltip = (page: Page) => page.locator('.mat-mdc-tooltip-show .mat-mdc-tooltip-surface');
const itemErrorMessages = (page: Page) => page.locator('mat-sidenav-content > div.mt-1 > ul > li.text-danger > ul > li');

async function add(page: Page, index: number, label: string, value: string) {
  if (index) await page.locator('lfb-restrictions').getByRole('button', {name: 'Add new restriction'}).click();
  await rows(page).nth(index).getByRole('combobox').selectOption({label});
  await rows(page).nth(index).getByRole('textbox').fill(value);
}

test.describe('restriction pair validation', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadILPage();
    await expect(page.locator('.spinner-border')).not.toBeVisible();
  });

  for (const type of ['integer', 'decimal']) {
    for (const minimumFirst of [true, false]) {
      test(`should validate mixed value/length restrictions for ${type} with ${minimumFirst ? 'value' : 'length'} entered first`, async ({page}) => {
        await PWUtils.selectDataType(page, type);
        await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
        const entries = [{label: 'Minimum value', value: '100'}, {label: 'Maximum length', value: '2'}];
        if (!minimumFirst) entries.reverse();
        await add(page, 0, entries[0].label, entries[0].value);
        await add(page, 1, entries[1].label, entries[1].value);
        const message = 'Minimum value 100 cannot be entered within Maximum length 2.';
        await expect(itemErrorMessages(page)).toHaveText([message, message]);
        await expect(rows(page).locator('[aria-invalid="true"]')).toHaveCount(2);
        await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
        await rows(page).nth(0).locator('.error-column .errors').hover();
        await expect(tooltip(page)).toHaveText(message);
        await rows(page).nth(minimumFirst ? 1 : 0).getByRole('textbox').fill('3');
        await expect(itemErrorMessages(page)).toHaveCount(0);
        await expect(rows(page).locator('[aria-invalid="true"]')).toHaveCount(0);
        await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);

        // Switching to maxValue/minLength must not turn a valid <=10 answer into a conflict.
        await rows(page).nth(minimumFirst ? 0 : 1).getByRole('combobox').selectOption({label: 'Maximum value'});
        await rows(page).nth(minimumFirst ? 0 : 1).getByRole('textbox').fill('10');
        await rows(page).nth(minimumFirst ? 1 : 0).getByRole('combobox').selectOption({label: 'Minimum length'});
        await expect(itemErrorMessages(page)).toHaveCount(0);
        await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
      });
    }
  }

  for (const type of ['string', 'text', 'integer', 'decimal']) {
    for (const kind of type === 'integer' || type === 'decimal' ? ['value', 'length'] : ['length']) {
      for (const minimumFirst of [true, false]) {
        test(`should validate ${type} ${kind} with ${minimumFirst ? 'minimum' : 'maximum'} entered first`, async ({page}, testInfo) => {
          await PWUtils.selectDataType(page, type);
          await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
          const minimum = type === 'decimal' && kind === 'value' ? '-1.25' : '5';
          const maximum = type === 'decimal' && kind === 'value' ? '-2.5' : '2';
          const entries = [
            {label: `Minimum ${kind}`, value: minimum, message: `Minimum ${kind} must be less than or equal to maximum ${kind}.`},
            {label: `Maximum ${kind}`, value: maximum, message: `Maximum ${kind} must be greater than or equal to minimum ${kind}.`}
          ];
          const summaryMessages = entries.map(entry => entry.message);
          if (!minimumFirst) entries.reverse();
          await add(page, 0, entries[0].label, entries[0].value);
          await expect(rows(page).nth(0).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
          await add(page, 1, entries[1].label, entries[1].value);
          await expect(itemErrorMessages(page)).toHaveText(summaryMessages);
          const inputs = page.locator('lfb-restrictions input[type="text"]');
          for (const [index, input] of (await inputs.all()).entries()) {
            const message = entries[index].message;
            await expect(input).toHaveAttribute('aria-invalid', 'true');
            await expect(input).toHaveClass(/\binvalid\b/);
            const errorId = await input.getAttribute('aria-describedby');
            await expect(page.locator(`[id="${errorId}"]`)).toHaveText(message);
            const errorIcon = rows(page).nth(index).locator('td').last().locator('.errors');
            await expect(errorIcon).toBeVisible();
            await expect(errorIcon.locator('small')).toHaveClass(/visually-hidden/);
            await expect(rows(page).nth(index).locator('lfb-restrictions-value .invalid-feedback')).toHaveCount(0);
            await errorIcon.hover();
            await expect(tooltip(page)).toBeVisible();
            await expect(tooltip(page)).toHaveText(message);
            await input.hover();
            await expect(tooltip(page)).not.toBeVisible();
          }
          await rows(page).nth(1).getByRole('combobox').focus();
          await page.keyboard.press('Shift+Tab');
          await expect(rows(page).nth(0).locator('.error-column .errors')).toBeFocused();
          await expect(tooltip(page)).toBeVisible();
          await expect(tooltip(page)).toHaveText(entries[0].message);
          if (type === 'string' && minimumFirst) {
            await page.screenshot({path: testInfo.outputPath('restriction-row-tooltip.png')});
          }
          await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
          const minInput = inputs.nth(minimumFirst ? 0 : 1);
          const maxInput = inputs.nth(minimumFirst ? 1 : 0);
          await maxInput.fill(minimum);
          await expect(itemErrorMessages(page)).toHaveCount(0);
          for (const input of await inputs.all()) await expect(input).not.toHaveAttribute('aria-invalid', 'true');
          await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
          await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
          await maxInput.fill(maximum);
          await expect(minInput).toHaveAttribute('aria-invalid', 'true');
          await rows(page).nth(minimumFirst ? 1 : 0).getByRole('button', {name: 'Remove this row', exact: true}).click();
          const deletion = page.getByRole('dialog', {name: 'Confirm deletion'});
          if (await deletion.isVisible()) await deletion.getByRole('button', {name: 'Delete', exact: true}).click();
          await expect(rows(page)).toHaveCount(1);
          await expect(rows(page).getByRole('textbox')).toHaveValue(minimum);
          await expect(rows(page).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
          await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
          await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
        });
      }
    }
  }

  test('should revalidate when switching numeric and string data types', async ({page}) => {
    await PWUtils.selectDataType(page, 'integer');
    await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
    await add(page, 0, 'Minimum value', '5');
    await add(page, 1, 'Maximum value', '2');
    await expect(rows(page).nth(0).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await PWUtils.selectDataType(page, 'decimal');
    await expect(rows(page).nth(0).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(2);
    await PWUtils.selectDataType(page, 'string');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    await expect(page.locator('lfb-restrictions [aria-invalid="true"]')).toHaveCount(0);
  });

  test('should preserve unrelated item errors when a restriction conflict is corrected', async ({page}) => {
    await PWUtils.expandAdvancedFields(page);
    const linkId = page.locator('lfb-editable-link-id input');
    await linkId.fill('bad  id');
    await linkId.press('Tab');
    await expect(linkId).toHaveClass(/invalid/);
    await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
    await add(page, 0, 'Maximum length', '2');
    await add(page, 1, 'Minimum length', '5');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(2);
    await rows(page).nth(0).getByRole('textbox').fill('5');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(0);
    await expect(page.locator('lfb-restrictions [aria-invalid="true"]')).toHaveCount(0);
    await expect(linkId).toHaveClass(/invalid/);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
  });

  test('should clear only the corrected pair and clear remaining conflicts when restrictions are disabled', async ({page}) => {
    await PWUtils.selectDataType(page, 'integer');
    await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
    await add(page, 0, 'Minimum value', '5');
    await add(page, 1, 'Maximum value', '2');
    await add(page, 2, 'Minimum length', '5');
    await add(page, 3, 'Maximum length', '2');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(4);
    await expect(itemErrorMessages(page)).toHaveCount(4);
    await rows(page).nth(1).getByRole('textbox').fill('5');
    await expect(rows(page).locator('.error-column .errors')).toHaveCount(2);
    await expect(itemErrorMessages(page)).toHaveText([
      'Minimum length must be less than or equal to maximum length.',
      'Maximum length must be greater than or equal to minimum length.'
    ]);
    for (const index of [0, 1]) await expect(rows(page).nth(index).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
    for (const index of [2, 3]) await expect(rows(page).nth(index).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
    await page.locator('lfb-restrictions [for^="booleanControlled_No"]').click();
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  });
});

test.describe('questionnaire restriction conflicts', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
  });

  test('should review unvisited value/length conflicts and preserve them in Preview and R4/R5 exports', async ({page}, testInfo) => {
    const questionnaire = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'details', text: 'Details', type: 'group', item: ['integer', 'decimal'].map(type => ({
        linkId: type, text: type, type, maxLength: 2, extension: [
          {url: 'http://hl7.org/fhir/StructureDefinition/minValue',
            [type === 'integer' ? 'valueInteger' : 'valueDecimal']: 100, id: 'preserve-bound'}
        ]
      }))}
    ]};
    await page.locator('input[type="file"]').setInputFiles({name: 'value-length.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(questionnaire))});
    await expect(importReview(page).locator('tbody tr')).toHaveCount(4);
    await expect(importReview(page)).toContainText('Minimum value 100 cannot be entered within Maximum length 2.');
    await importReview(page).getByRole('button', {name: 'Continue import'}).click();
    await page.getByRole('button', {name: 'Preview', exact: true}).click();
    await page.locator('lfb-preview-dlg .preview-restriction-warning').getByRole('button', {name: 'Show issues', exact: true}).click();
    await expect(page.locator('lfb-preview-dlg .preview-restriction-warning tbody tr')).toHaveCount(4);
    await page.locator('mat-dialog-actions').getByRole('button', {name: 'Close', exact: true}).click();
    for (const version of ['R4', 'R5']) {
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      await expect(warning(page)).toContainText('restrictions that cannot be satisfied together');
      await expect(warning(page).locator('tbody tr')).toHaveCount(4);
      const downloadPromise = page.waitForEvent('download');
      await warning(page).getByRole('button', {name: 'Export anyway'}).click();
      const download = await downloadPromise;
      const output = testInfo.outputPath(`value-length.${version}.json`);
      await download.saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(questionnaire.item);
    }
    await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
    await PWUtils.clickAndToggleTreeNode(page, 'Details');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(3);
    await PWUtils.clickTreeNode(page, 'integer');
    await expect(rows(page).locator('[aria-invalid="true"]')).toHaveCount(2);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(questionnaire.item);
  });

  test('should warn before opening any item and retain both values in Preview and R4/R5 downloads', async ({page}, testInfo) => {
    const fixture = await PWUtils.readJSONFile('restriction-pair-conflicts.json');
    await PWUtils.uploadFile(page, 'restriction-pair-conflicts.json');
    await expect(importReview(page).locator('tbody tr')).toHaveCount(6);
    await expect(importReview(page)).toContainText('linkId: score');
    await expect(importReview(page)).toContainText('linkId: name');
    await expect(importReview(page)).toContainText('linkId: ratio');
    await importReview(page).getByRole('button', {name: 'Continue import'}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

    await page.getByRole('button', {name: 'Preview', exact: true}).click();
    await expect(warning(page)).not.toBeVisible();
    await page.locator('lfb-preview-dlg .preview-restriction-warning').getByRole('button', {name: 'Show issues', exact: true}).click();
    await expect(page.locator('lfb-preview-dlg .preview-restriction-warning tbody tr')).toHaveCount(6);
    await page.getByText('View/Validate Questionnaire JSON', {exact: true}).first().click();
    for (const version of ['R4', 'R5']) {
      await page.getByText(version + ' Version', {exact: true}).click();
      await page.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
      const preview = JSON.parse(await PWUtils.getClipboardContent(page));
      expect(preview.item).toEqual(fixture.item);
    }
    await page.locator('mat-dialog-actions').getByRole('button', {name: 'Close', exact: true}).click();
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R5 format');
    await warning(page).getByRole('button', {name: 'Cancel', exact: true}).click();
    for (const version of ['R4', 'R5']) {
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      await expect(warning(page).locator('tbody tr')).toHaveCount(6);
      const downloadPromise = page.waitForEvent('download');
      await warning(page).getByRole('button', {name: 'Export anyway'}).click();
      const download = await downloadPromise;
      const output = testInfo.outputPath(`conflicting.${version}.json`);
      await download.saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);
    }

    await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
    // Unvisited nested items and their ancestor must already carry tree errors.
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
    await PWUtils.clickAndToggleTreeNode(page, 'Details');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
    await PWUtils.clickTreeNode(page, 'Score');
    await expect(itemErrorMessages(page)).toHaveText([
      'Minimum value must be less than or equal to maximum value.',
      'Maximum value must be greater than or equal to minimum value.'
    ]);
    for (const input of await page.locator('lfb-restrictions input[type="text"]').all()) {
      await expect(input).toHaveAttribute('aria-invalid', 'true');
    }
    await rows(page).nth(0).getByRole('textbox').fill('10');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(3);
    await expect(page.locator('lfb-restrictions [aria-invalid="true"]')).toHaveCount(0);
    await PWUtils.clickTreeNode(page, 'Patient name');
    await rows(page).nth(0).getByRole('textbox').fill('5');
    await PWUtils.clickTreeNode(page, 'Ratio');
    await rows(page).nth(1).getByRole('textbox').fill('-1.25');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    await page.getByRole('button', {name: 'Preview', exact: true}).click();
    await expect(page.getByText('View/Validate Questionnaire JSON', {exact: true})).toBeVisible();
    await expect(warning(page)).not.toBeVisible();
    await expect(page.locator('lfb-preview-dlg .preview-restriction-warning')).toHaveCount(0);
  });

  test('should preserve the current questionnaire when conflict import is canceled', async ({page}) => {
    await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Current questionnaire');
    const before = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    await PWUtils.uploadFile(page, 'restriction-pair-conflicts.json', true);
    await importReview(page).getByRole('button', {name: 'Cancel import', exact: true}).click();
    expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(before);
  });

  test('should keep an imported zero maximum length visible and mark its conflicting minimum', async ({page}) => {
    const questionnaire = {resourceType: 'Questionnaire', status: 'draft', item: [
      {linkId: 'zero', text: 'Zero maximum', type: 'string', maxLength: 0, extension: [
        {url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: 1}
      ]}
    ]};
    await page.locator('input[type="file"]').setInputFiles({name: 'zero-maximum.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))});
    await importReview(page).getByRole('button', {name: 'Continue import'}).click();
    await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0).getByRole('textbox')).toHaveValue('0');
    await expect(rows(page).nth(1).getByRole('textbox')).toHaveValue('1');
    for (const input of await page.locator('lfb-restrictions input[type="text"]').all()) await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].maxLength).toBe(0);
  });

  test('should check conflicting pairs after the first duplicate values are retained', async ({page}) => {
    const questionnaire = await PWUtils.readJSONFile('restriction-pair-conflicts.json');
    questionnaire.item[1].item[0].extension.push({url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: 30});
    await page.locator('input[type="file"]').setInputFiles({name: 'duplicate-and-conflicting.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))});
    const review = importReview(page);
    await expect(review.locator('tbody tr')).toHaveCount(6);
    const maximum = review.locator('tbody tr').filter({hasText: 'linkId: score'})
      .filter({has: page.getByRole('cell', {name: 'Maximum value', exact: true})});
    await expect(maximum).toContainText('Defined 2 times. Keep first value: 10.');
    await expect(maximum).toContainText('Maximum value must be greater than or equal to minimum value.');
    await review.getByRole('button', {name: 'Continue import'}).click();
    await expect(page.locator('lfb-restriction-conflict-dlg')).toHaveCount(0);
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
    const score = (await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[1].item[0];
    expect(score.extension).toEqual(questionnaire.item[1].item[0].extension.slice(0, 2));
  });
});
