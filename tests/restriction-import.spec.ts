import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

test.describe('imported restriction duplicates', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
  });

  test('should warn and keep the first restrictions before Preview, export, or opening the item editor', async ({page}, testInfo) => {
    // A default, untouched form does not show the replacement confirmation.
    await PWUtils.uploadFile(page, 'restriction-import-conflicts.json');
    const review = page.getByRole('dialog', {name: 'Review imported restrictions'});
    const continueImport = review.getByRole('button', {name: 'Continue import', exact: true});
    const rows = review.locator('tbody tr');
    await expect(rows).toHaveCount(5);
    await expect(review.getByRole('columnheader')).toHaveText(['Question', 'Restriction', 'Value to keep']);
    await expect(review.getByRole('radio')).toHaveCount(0);
    await expect(review).toContainText('keep the first occurrence of each restriction in the imported file and remove the remaining occurrences');
    await expect(continueImport).toBeEnabled();
    for (const [index, {question, linkId, restriction, value}] of [
      {question: 'Upload your report', linkId: 'report', restriction: 'Maximum size', value: '5 MB'},
      {question: 'Score', linkId: 'score', restriction: 'Maximum value', value: '10'},
      {question: 'Score', linkId: 'score', restriction: 'Minimum value', value: '-5'},
      {question: 'Score', linkId: 'score', restriction: 'Minimum length', value: '1'},
      {question: 'Reference', linkId: 'reference', restriction: 'Regex pattern', value: '[a-z]+'}
    ].entries()) {
      await expect(rows.nth(index).getByRole('rowheader')).toContainText(question);
      await expect(rows.nth(index).getByRole('rowheader')).toContainText(`linkId: ${linkId}`);
      await expect(rows.nth(index).getByRole('cell')).toHaveText([restriction, value]);
    }
    await expect(review).not.toContainText('10 MB');
    await review.screenshot({path: testInfo.outputPath('restriction-import-review.png'), animations: 'disabled'});
    await continueImport.click();
    await expect(review).not.toBeVisible();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Imported restriction conflicts');

    const fixture = await PWUtils.readJSONFile('restriction-import-conflicts.json');
    const [attachment, score, reference] = fixture.item[1].item;
    const expectedAttachment = {...attachment, extension: [
      attachment.extension[0], ...attachment.extension.slice(2)
    ]};
    const expectedScore = {...score, extension: [score.extension[0], score.extension[2], score.extension[4]]};
    const expectedReference = {...reference, extension: [reference.extension[0]]};

    // These checks deliberately happen before visiting ANY imported question.
    for (const version of ['R4', 'R5']) {
      const preview = await PWUtils.getQuestionnaireJSON(page, version);
      expect(preview.item[0]).toEqual(fixture.item[0]);
      expect(preview.item[1].item).toEqual([expectedAttachment, expectedScore, expectedReference]);

      const downloadPromise = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const download = await downloadPromise;
      const output = testInfo.outputPath(`resolved.${version}.json`);
      await download.saveAs(output);
      const exported = JSON.parse(await fs.readFile(output, 'utf8'));
      expect(exported.item).toEqual(preview.item);
    }

    await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
    await PWUtils.clickAndToggleTreeNode(page, 'Clinical details');
    await PWUtils.clickTreeNode(page, 'Upload your report');
    await expect(page.getByRole('spinbutton', {name: 'Maximum size value'})).toHaveValue('5');
    await expect(page.getByRole('combobox', {name: 'Maximum size unit'}).locator('option:checked')).toHaveText('MB');
    const mimeTypes = page.locator('lfb-restrictions input[type="text"]');
    await expect(mimeTypes).toHaveCount(3);
    await expect(mimeTypes.nth(0)).toHaveValue('application/pdf');
    await expect(mimeTypes.nth(1)).toHaveValue('application/pdf');
    await expect(mimeTypes.nth(2)).toHaveValue('image/png');
  });

  test('should add minimum length directly to an imported item that already has maximum length', async ({page}) => {
    await PWUtils.uploadFile(page, 'restriction-import-conflicts.json');
    await page.getByRole('dialog', {name: 'Review imported restrictions'})
      .getByRole('button', {name: 'Continue import', exact: true}).click();
    await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
    await PWUtils.clickTreeNode(page, 'Patient name');

    const restrictions = page.locator('lfb-restrictions');
    const rows = restrictions.locator('tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0).getByRole('combobox').locator('option:checked')).toHaveText('Maximum length');
    await expect(rows.nth(0).getByRole('textbox')).toHaveValue('40');
    await restrictions.getByRole('button', {name: 'Add new restriction'}).click();
    await expect(rows.nth(1).getByRole('combobox').locator('option')).toHaveText(['Minimum length', 'Regex pattern']);
    await rows.nth(1).getByRole('combobox').selectOption({label: 'Minimum length'});
    await expect(rows.nth(1).getByRole('combobox').locator('option:checked')).toHaveText('Minimum length');
    await rows.nth(1).getByRole('combobox').selectOption({label: 'Minimum length'});
    await expect(rows.nth(1).getByRole('combobox').locator('option:checked')).toHaveText('Minimum length');
    await expect(page.getByText('That restriction is already selected.', {exact: true})).not.toBeVisible();
    await rows.nth(1).getByRole('textbox').fill('2');

    await expect(rows.nth(0).getByRole('combobox').locator('option')).toHaveText(['Maximum length', 'Regex pattern']);
    await expect(rows.nth(1).getByRole('combobox').locator('option')).toHaveText(['Minimum length', 'Regex pattern']);
    await expect(rows.nth(1).getByRole('textbox')).toHaveValue('2');
    for (const version of ['R4', 'R5']) {
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
      expect(questionnaire.item[0].maxLength).toBe(40);
      expect(questionnaire.item[0].extension).toEqual([
        {url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: 2}
      ]);
    }
  });

  for (const action of ['Cancel import', 'Escape']) {
    test(`should preserve the existing questionnaire after ${action}`, async ({page}) => {
      await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Keep my current form');
      const before = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      await PWUtils.uploadFile(page, 'restriction-import-conflicts.json', true);
      const review = page.getByRole('dialog', {name: 'Review imported restrictions'});
      await expect(review).toBeVisible();
      if (action === 'Escape') {
        await page.keyboard.press('Escape');
      } else {
        await review.getByRole('button', {name: action}).click();
      }
      await expect(review).not.toBeVisible();
      expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(before);
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Keep my current form');

      // Importing the same file again must show the warning again.
      await PWUtils.uploadFile(page, 'restriction-import-conflicts.json', true);
      await expect(review.locator('tbody tr')).toHaveCount(5);
      await expect(review.getByRole('button', {name: 'Continue import', exact: true})).toBeEnabled();
      await review.getByRole('button', {name: 'Cancel import'}).click();
    });
  }
});
