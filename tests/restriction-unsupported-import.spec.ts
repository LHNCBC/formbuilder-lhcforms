import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

test.describe('unsupported imported restrictions', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
  });

  test('should remove reviewed unsupported restrictions and preserve invalid supported values through Preview, editing, and export', async ({page}, testInfo) => {
    const fixture = await PWUtils.uploadFile(page, 'restriction-unsupported-attachment.json');
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    const rows = review.locator('tbody tr');
    await expect(rows).toHaveCount(4);
    await expect(rows.locator('th .small')).toHaveText(Array(4).fill('linkId: report'));
    await expect(rows.locator('td:first-of-type')).toHaveText([
      'Maximum size', 'Maximum length', 'Minimum length', 'Regex pattern'
    ]);
    await expect(rows.locator('td:last-child')).toHaveText([
      'Maximum size cannot be negative.',
      ...Array(3).fill('Not supported for attachment questions; will be removed.')
    ]);
    await expect(review).toContainText('Restrictions not supported for a question\'s data type will be removed when you continue importing.');
    await expect(review).toContainText('Invalid restriction values will be preserved for correction after importing.');
    // Both regex occurrences are unsupported; neither is promised as the value to keep.
    await expect(review).not.toContainText('Keep first value');
    await expect(review).not.toContainText('For each question with duplicate restrictions');
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

    const expected = structuredClone(fixture);
    const attachment = expected.item[0].item[0];
    delete attachment.maxLength;
    attachment.extension.splice(0, 3);
    const assertPreserved = async () => {
      for (const version of ['R4', 'R5']) {
        expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
      }
    };
    await assertPreserved();
    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    const warning = preview.locator('.preview-restriction-warning');
    await expect(warning).toContainText('1 restriction issue.');
    await warning.getByRole('button', {name: 'Show issues', exact: true}).click();
    await expect(warning.locator('tbody tr')).toHaveCount(1);
    await expect(warning).toContainText('Maximum size cannot be negative.');
    await preview.getByRole('button', {name: 'Close', exact: true}).click();

    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickAndToggleTreeNode(page, 'Clinical details');
    await PWUtils.clickTreeNode(page, 'Upload your report');
    await expect(page.locator('lfb-restrictions tbody tr')).toHaveCount(2);
    await expect(page.getByRole('textbox', {name: 'Maximum size value'})).toHaveValue('-1');
    await (await PWUtils.getItemTextField(page)).fill('Upload the report');
    attachment.text = 'Upload the report';
    await assertPreserved();

    for (const version of ['R4', 'R5']) {
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const exportReview = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
      await expect(exportReview.locator('tbody tr')).toHaveCount(1);
      await expect(exportReview).toContainText('Maximum size cannot be negative.');
      const download = page.waitForEvent('download');
      await exportReview.getByRole('button', {name: 'Export anyway'}).click();
      const output = testInfo.outputPath(`resolved.${version}.json`);
      await (await download).saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
    }
  });

  test('should cancel without replacing the current questionnaire', async ({page}) => {
    await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Keep this questionnaire');
    const before = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    await PWUtils.uploadFile(page, 'restriction-unsupported-attachment.json', true);
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expect(review.locator('tbody tr')).toHaveCount(4);
    await review.getByRole('button', {name: 'Cancel import', exact: true}).click();
    expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(before);
  });

  test('should explain removal without promising to preserve values in an unsupported-only import', async ({page}) => {
    const fixture = await PWUtils.readJSONFile('restriction-unsupported-attachment.json');
    const attachment = fixture.item[0].item[0];
    attachment.extension.splice(3, 1); // Remove the invalid, supported Maximum size.
    await page.locator('lfb-base-page input[type="file"]').setInputFiles({
      name: 'unsupported-only.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture))
    });
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expect(review.locator('tbody tr')).toHaveCount(3);
    await expect(review).toContainText('will be removed when you continue importing.');
    await expect(review).not.toContainText('Invalid restriction values');
    await expect(review).not.toContainText('Some values are not valid FHIR');
    await expect(review).not.toContainText('Keep first value');
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    const imported = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(imported.item[0].item[0].maxLength).toBeUndefined();
    expect(imported.item[0].item[0].extension).toEqual(attachment.extension.slice(3));
    await PWUtils.clickMenuBarButton(page, 'Preview');
    await expect(page.locator('lfb-preview-dlg .preview-restriction-warning')).toHaveCount(0);
  });
});
