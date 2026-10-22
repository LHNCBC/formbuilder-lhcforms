import {test, expect, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

test.describe('imported restriction duplicates', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
  });

  test('should review all mixed issues together and retain invalid first values after one confirmation', async ({page}, testInfo) => {
    const fixture = await PWUtils.uploadFile(page, 'restriction-mixed-issues.json');
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    const rows = review.locator('tbody tr');
    await expect(rows).toHaveCount(7);
    await expect(review.getByRole('columnheader')).toHaveText(['Question', 'Restriction', 'Issue']);
    const fileRow = rows.filter({hasText: 'linkId: file'});
    await expect(fileRow).toContainText('Defined 2 times. Keep first value: -1 MB.');
    await expect(fileRow).toContainText('Maximum size cannot be negative.');
    const maximum = rows.filter({hasText: 'linkId: score'}).filter({hasText: 'Defined 2 times'});
    await expect(maximum).toContainText('Maximum value must be greater than or equal to minimum value.');
    const pattern = rows.filter({hasText: 'linkId: reference'});
    await expect(pattern).toContainText('Defined 2 times. Keep first value: [abc.');
    await expect(pattern).toContainText('Regex pattern is invalid.');
    await expect(rows.filter({hasText: 'linkId: name'})).toContainText('Maximum length must be numeric.');
    await expect(rows.filter({hasText: 'linkId: limits'})).toHaveCount(2);
    await review.screenshot({path: testInfo.outputPath('mixed-restriction-review.png'), animations: 'disabled'});
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await expect(page.locator('lfb-restriction-import-dlg, lfb-restriction-conflict-dlg')).toHaveCount(0);

    const expected = structuredClone(fixture);
    expected.item[1].item[0].extension.splice(1, 1);
    expected.item[1].item[1].extension.pop();
    expected.item[1].item[3].extension.pop();
    const expectValidationRows = async (host: Locator) => {
      await expect(host.getByRole('columnheader')).toHaveText(['Question', 'Restriction', 'Issue']);
      await expect(host.locator('tbody tr')).toHaveCount(7);
      await expect(host.locator('tbody th .small')).toHaveText([
        'linkId: file', 'linkId: score', 'linkId: score', 'linkId: name',
        'linkId: reference', 'linkId: limits', 'linkId: limits'
      ]);
      await expect(host.locator('tbody td:first-of-type')).toHaveText([
        'Maximum size', 'Maximum value', 'Minimum value', 'Maximum length',
        'Regex pattern', 'Maximum length', 'Minimum length'
      ]);
      await expect(host.locator('tbody td:last-child')).toHaveText([
        'Maximum size cannot be negative.',
        'Maximum value must be greater than or equal to minimum value.',
        'Minimum value must be less than or equal to maximum value.',
        'Maximum length must be numeric.',
        'Regex pattern is invalid.',
        'Maximum length must be greater than or equal to minimum length.',
        'Minimum length must be less than or equal to maximum length.'
      ]);
      await expect(host).not.toContainText('Defined 2 times');
    };
    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    const warning = preview.locator('.preview-restriction-warning');
    await expect(warning).toContainText('7 restriction issues.');
    await warning.getByRole('button', {name: 'Show issues', exact: true}).click();
    await expectValidationRows(warning);
    await page.screenshot({path: testInfo.outputPath('mixed-restriction-preview.png')});
    await preview.getByRole('button', {name: 'Close', exact: true}).click();
    for (const version of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const exportReview = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
      await expectValidationRows(exportReview);
      const download = page.waitForEvent('download');
      if (version === 'R4') await exportReview.screenshot({path: testInfo.outputPath('mixed-restriction-export.png'), animations: 'disabled'});
      await exportReview.getByRole('button', {name: 'Export anyway'}).click();
      const output = testInfo.outputPath(`mixed.${version}.json`);
      await (await download).saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
    }
  });

  test('should preserve the current questionnaire when the mixed review is canceled', async ({page}) => {
    await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Keep current questionnaire');
    const before = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    await PWUtils.uploadFile(page, 'restriction-mixed-issues.json', true);
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expect(review.locator('tbody tr')).toHaveCount(7);
    await review.getByRole('button', {name: 'Cancel import', exact: true}).click();
    await expect(review).toHaveCount(0);
    expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(before);
  });

  test('should warn and keep the first restrictions before Preview, export, or opening the item editor', async ({page}, testInfo) => {
    // A default, untouched form does not show the replacement confirmation.
    await PWUtils.uploadFile(page, 'restriction-import-conflicts.json');
    const review = page.getByRole('dialog', {name: 'Review restriction issues'});
    const continueImport = review.getByRole('button', {name: 'Continue import', exact: true});
    const rows = review.locator('tbody tr');
    await expect(rows).toHaveCount(5);
    await expect(review.getByRole('columnheader')).toHaveText(['Question', 'Restriction', 'Issue']);
    await expect(review.getByRole('radio')).toHaveCount(0);
    await expect(review).toContainText('For each question with duplicate restrictions, the first occurrence of each duplicated restriction will be retained. Additional occurrences will be removed.');
    await expect(review).not.toContainText('Invalid restriction values');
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
      await expect(rows.nth(index).getByRole('cell')).toHaveText([restriction, `Defined 2 times. Keep first value: ${value}.`]);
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
    await expect(page.getByRole('textbox', {name: 'Maximum size value'})).toHaveValue('5');
    await expect(page.getByRole('combobox', {name: 'Maximum size unit'}).locator('option:checked')).toHaveText('MB');
    const mimeTypes = page.locator('lfb-restrictions input[list]');
    await expect(mimeTypes).toHaveCount(3);
    await expect(mimeTypes.nth(0)).toHaveValue('application/pdf');
    await expect(mimeTypes.nth(1)).toHaveValue('application/pdf');
    await expect(mimeTypes.nth(2)).toHaveValue('image/png');
  });

  test('should add minimum length directly to an imported item that already has maximum length', async ({page}) => {
    await PWUtils.uploadFile(page, 'restriction-import-conflicts.json');
    await page.getByRole('dialog', {name: 'Review restriction issues'})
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
      const review = page.getByRole('dialog', {name: 'Review restriction issues'});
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
