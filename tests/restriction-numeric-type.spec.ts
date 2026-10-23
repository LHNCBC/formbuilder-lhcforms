import {test, expect, Page, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const fixtureName = 'restriction-numeric-type-mismatch.json';
const review = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const messages = [
  'Maximum value uses integer, but this question requires decimal.',
  'Minimum value uses integer, but this question requires decimal.',
  'Maximum value uses decimal, but this question requires integer.',
  'Minimum value uses decimal, but this question requires integer.'
];

async function expectIssues(host: Locator): Promise<void> {
  await expect(host.locator('tbody td:last-child')).toHaveText(messages);
}

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const version of ['R4', 'R5']) {
  test(`should review and preserve unvisited numeric field mismatches in ${version} Preview, download, and reimport`, async ({page}, testInfo) => {
    const fixture = await PWUtils.uploadFile(page, fixtureName);
    await expectIssues(review(page));
    await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    const warning = preview.locator('.preview-restriction-warning');
    await expect(warning).toContainText('4 restriction issues.');
    await warning.getByRole('button', {name: 'Show issues', exact: true}).click();
    await expectIssues(warning);
    await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
    await preview.getByRole('tab', {name: `${version} Version`, exact: true}).click();
    await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
    expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(fixture.item);
    await preview.getByRole('button', {name: 'Close', exact: true}).click();

    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const exportReview = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
    await expectIssues(exportReview);
    const downloading = page.waitForEvent('download');
    await exportReview.getByRole('button', {name: 'Export anyway', exact: true}).click();
    const output = testInfo.outputPath(`numeric-field-mismatch.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expectIssues(review(page));
    await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);
  });
}

test('should retain mismatched fields during unrelated edits and correct only explicitly edited bounds', async ({page}) => {
  const fixture = await PWUtils.uploadFile(page, fixtureName);
  await expectIssues(review(page));
  await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  const expected = structuredClone(fixture);
  const rows = page.locator('lfb-restrictions tbody tr');
  const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
  const minimum = rowFor('Minimum value').getByRole('textbox');
  const maximum = rowFor('Maximum value').getByRole('textbox');

  for (const [index, values] of [['0', '10'], ['0.5', '10.5']].entries()) {
    await PWUtils.clickTreeNode(page, fixture.item[index].text);
    await expect(minimum).toHaveValue(values[0]);
    await expect(maximum).toHaveValue(values[1]);
    await expect(minimum).toHaveAttribute('aria-invalid', 'true');
    await expect(maximum).toHaveAttribute('aria-invalid', 'true');
    await expect(rowFor('Minimum value').locator('[role="alert"]')).toHaveText(messages[index * 2 + 1]);
    await expect(rowFor('Maximum value').locator('[role="alert"]')).toHaveText(messages[index * 2]);
    await (await PWUtils.getItemTextField(page)).fill(fixture.item[index].text + ' edited');
    expected.item[index].text += ' edited';
    await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
    await rows.last().getByRole('textbox').fill('4');
    expected.item[index].maxLength = 4;
    for (const version of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
  }

  // Changing to another item and back must not convert either item's original value[x] fields.
  await PWUtils.clickTreeNode(page, expected.item[0].text);
  await expect(minimum).toHaveValue('0');
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(expected.item);
  await minimum.fill('1');
  expected.item[0].extension[0].valueDecimal = 1;
  delete expected.item[0].extension[0].valueInteger;
  await expect(minimum).not.toHaveAttribute('aria-invalid', 'true');
  await expect(maximum).toHaveAttribute('aria-invalid', 'true');
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(expected.item);
  // Replacing the selected text with the same number is also an explicit correction.
  await maximum.press('ControlOrMeta+A');
  await maximum.pressSequentially('10');
  expected.item[0].extension[1].valueDecimal = 10;
  delete expected.item[0].extension[1].valueInteger;
  await expect(maximum).not.toHaveAttribute('aria-invalid', 'true');

  await PWUtils.clickTreeNode(page, expected.item[1].text);
  await expect(minimum).toHaveValue('0.5');
  await expect(maximum).toHaveValue('10.5');
  await minimum.fill('1');
  await maximum.fill('10');
  for (const [index, value] of [1, 10].entries()) {
    expected.item[1].extension[index].valueInteger = value;
    delete expected.item[1].extension[index].valueDecimal;
  }
  await expect(page.locator('lfb-restrictions .error-column .errors')).toHaveCount(0);
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  for (const version of ['R4', 'R5']) {
    expect((await PWUtils.getQuestionnaireJSON(page, version)).item).toEqual(expected.item);
  }
});
