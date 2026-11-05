import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const restrictionUrl = 'http://hl7.org/fhir/StructureDefinition/';
const review = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const savedForm = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('fhirQuestionnaire') || 'null'));
const unrelated = {url: 'http://example.org/metadata', valueString: 'keep'};

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const type of ['integer', 'string', 'text']) {
  for (const explicitConstraint of [false, true]) {
    test(`should deactivate and restore ${type} bounds with ${explicitConstraint ? 'explicit' : 'missing'} optionsOnly`, async ({page}, testInfo) => {
      test.setTimeout(60000);
      const numeric = type === 'integer';
      const item: any = {
        linkId: 'answer-list', text: 'Answer list with restrictions', type,
        answerOption: numeric ? [{valueInteger: 5}, {valueInteger: 10}] : [{valueString: 'a'}, {valueString: 'b'}],
        extension: [unrelated, {url: restrictionUrl + (numeric ? 'minValue' : 'minLength'), valueInteger: 20, id: 'minimum-metadata'}]
      };
      if (numeric) item.extension.push({url: restrictionUrl + 'maxValue', valueInteger: 10, id: 'maximum-metadata'});
      else item.maxLength = 10;
      if (explicitConstraint) item.answerConstraint = 'optionsOnly';
      const questionnaire = {
        resourceType: 'Questionnaire', status: 'draft', title: 'Inactive restrictions',
        item: [{linkId: 'other', text: 'Other question', type: 'string'}, item]
      };
      await page.locator('input[type="file"]').setInputFiles({
        name: 'answer-list-restrictions.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))
      });
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
      await expect(review(page)).not.toBeAttached();
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, item.text);
      const restrictions = page.locator('lfb-restrictions');
      const rows = restrictions.locator('tbody tr');
      const treeErrors = page.locator('tree-root fa-icon#error');
      await expect(restrictions).not.toBeAttached();
      await expect(treeErrors).toHaveCount(0);
      // Leaving the item and editing form attributes must retain the inactive draft values.
      await PWUtils.clickTreeNode(page, 'Other question');
      await PWUtils.clickMenuBarButton(page, 'Edit form attributes');
      await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Inactive restrictions retained');
      await expect.poll(async () => (await savedForm(page))?.item[1].extension).toEqual(item.extension);
      if (!numeric) expect((await savedForm(page)).item[1].maxLength).toBe(10);
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, item.text);
      for (const version of ['R4', 'R5']) {
        const inactive = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[1];
        expect(inactive.extension).toEqual([unrelated]);
        expect(inactive.maxLength).toBeUndefined();
        expect(inactive.answerOption).toEqual(item.answerOption);
      }

      await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');

      const minimumRow = rows.filter({has: page.locator('option:checked', {hasText: numeric ? 'Minimum value' : 'Minimum length'})});
      await expect(rows).toHaveCount(2);
      await expect(minimumRow.getByRole('textbox')).toHaveValue('20');
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(2);
      await expect(treeErrors).toHaveCount(1);
      await page.getByRole('button', {name: 'Preview', exact: true}).click();
      const preview = page.locator('lfb-preview-dlg');
      await expect(preview.locator('.preview-restriction-warning')).toContainText('2 restriction issues');
      await preview.getByRole('button', {name: 'Close', exact: true}).click();
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R5 format');
      const warning = page.getByRole('dialog', {name: 'Conflicting restrictions', exact: true});
      await expect(warning.locator('tbody tr')).toHaveCount(2);
      await warning.getByRole('button', {name: 'Cancel', exact: true}).click();

      await PWUtils.clickRadioButton(page, 'Answer constraint', 'Restrict to the list');

      await expect(restrictions).not.toBeAttached();
      await expect(treeErrors).toHaveCount(0);
      await page.getByRole('button', {name: 'Preview', exact: true}).click();
      await expect(preview).toBeVisible();
      await expect(preview.locator('.preview-restriction-warning')).not.toBeAttached();
      await preview.getByRole('button', {name: 'Close', exact: true}).click();
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R5 format');
      const output = testInfo.outputPath('inactive.R5.json');
      await (await downloading).saveAs(output);
      const exported = JSON.parse(await fs.readFile(output, 'utf8')).item[1];
      expect(exported.extension).toEqual([unrelated]);
      expect(exported.maxLength).toBeUndefined();
      await PWUtils.clickTreeNode(page, 'Other question');
      await PWUtils.clickTreeNode(page, item.text);
      await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow free text');
      await expect(minimumRow.getByRole('textbox')).toHaveValue('20');
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(2);
      const restored = (await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[1];
      expect(restored.extension).toEqual(item.extension);
      if (!numeric) expect(restored.maxLength).toBe(10);

      await minimumRow.getByRole('textbox').fill(numeric ? '0' : '1');
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(0);
      await expect(treeErrors).toHaveCount(0);
    });
  }
}

test('should retain inactive malformed primitives through autosave and restore their original errors', async ({page}) => {
  const item = {
    linkId: 'q', text: 'Retained primitive types', type: 'integer', answerOption: [{valueInteger: 5}], maxLength: 'bad',
    extension: [
      {url: restrictionUrl + 'minValue', valueDecimal: '10abc', id: 'wrong-field'},
      {url: restrictionUrl + 'maxValue', valueInteger: '10', id: 'wrong-primitive'}
    ]
  };
  await page.locator('input[type="file"]').setInputFiles({name: 'inactive-primitives.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({resourceType: 'Questionnaire', status: 'draft', title: 'Retained primitives', item: [item]}))});
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Retained primitives');
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await expect(page.locator('lfb-restrictions')).not.toBeAttached();
  await expect.poll(async () => (await savedForm(page))?.item[0].maxLength).toBe('bad');
  expect((await savedForm(page)).item[0].extension).toEqual(item.extension);

  await page.reload();
  await new MainPO(page).assertLFormsLoaded();
  await page.getByLabel('Would you like to start from where you left off before?').check();
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect(await PWUtils.getItemTextField(page)).toHaveValue(item.text);
  await expect(review(page)).not.toBeAttached();
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');
  const restrictions = page.locator('lfb-restrictions');
  await expect(restrictions.locator('tbody tr')).toHaveCount(3);
  await expect(restrictions.locator('[aria-invalid="true"]')).toHaveCount(3);
  await expect(restrictions).toContainText('Minimum value uses decimal, but this question requires integer.');
  await expect(restrictions).toContainText('Maximum value must be a JSON number');
  const active = (await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0];
  expect(active.maxLength).toBe('bad');
  expect(active.extension).toEqual(item.extension);
});

test('should retain a restriction entered before switching to a fixed answer list', async ({page}) => {
  await PWUtils.clickMenuBarButton(page, 'Create questions');
  await PWUtils.selectDataType(page, 'integer');
  const restrictions = page.locator('lfb-restrictions');
  await restrictions.locator('[for^="booleanControlled_Yes"]').click();
  await restrictions.getByRole('combobox').selectOption({label: 'Maximum value'});
  await restrictions.getByRole('textbox').fill('10');
  await PWUtils.clickRadioButton(page, 'Create answer list', 'Yes');
  await expect(restrictions).not.toBeAttached();
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toBeUndefined();
  await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');
  await expect(restrictions.getByRole('textbox')).toHaveValue('10');
  await PWUtils.clickRadioButton(page, 'Answer constraint', 'Restrict to the list');
  await expect(restrictions).not.toBeAttached();
  await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');
  await expect(restrictions.getByRole('textbox')).toHaveValue('10');
});
