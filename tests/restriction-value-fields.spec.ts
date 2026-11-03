import {test, expect, Page, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const fixtureName = 'restriction-wrong-value-fields.json';
const url = (operator: string) => `http://hl7.org/fhir/StructureDefinition/${operator}`;
const messages = [
  'Maximum size uses integer, but this restriction requires decimal.',
  'Minimum length uses decimal, but this restriction requires integer.',
  'Regex pattern uses code, but this restriction requires string.',
  'MIME type uses string, but this restriction requires code.'
];
const review = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});

test('should preserve a non-string MIME primitive through unrelated edits until explicitly corrected', async ({page}) => {
  const extension = {url: url('mimeType'), valueCode: false, id: 'original'};
  const questionnaire = {resourceType: 'Questionnaire', status: 'draft', item: [
    {linkId: 'attachment', text: 'Attachment', type: 'attachment', extension: [extension]}
  ]};
  await page.locator('lfb-base-page input[type="file"]').setInputFiles({name: 'mime-primitive.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))});
  await expect(review(page)).toContainText('Enter a valid MIME type');
  await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  const input = page.locator('lfb-restrictions input[list]');
  await expect(input).toHaveValue('false');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
  const added = page.locator('lfb-restrictions tbody tr').last();
  await added.getByRole('combobox').first().selectOption({label: 'Maximum size'});
  await added.getByRole('textbox', {name: 'Maximum size value'}).fill('2');
  for (const version of ['R4', 'R5']) {
    const item = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[0];
    expect(item.extension.find(candidate => candidate.url === url('mimeType'))).toEqual(extension);
  }
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
  await input.fill('application/pdf');
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  const item = (await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0];
  expect(item.extension.find(candidate => candidate.url === url('mimeType')))
    .toEqual({url: url('mimeType'), valueCode: 'application/pdf', id: 'original'});
});

async function expectIssues(host: Locator): Promise<void> {
  await expect(host.locator('tbody td:last-child')).toHaveText(messages);
}

async function importFixture(page: Page) {
  const fixture = await PWUtils.uploadFile(page, fixtureName);
  await expectIssues(review(page));
  await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  return fixture;
}

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const version of ['R4', 'R5']) {
  test(`should review and preserve unopened field mismatches through ${version} Preview, export, reimport, and tree validation`, async ({page}, testInfo) => {
    const fixture = await importFixture(page);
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
    const output = testInfo.outputPath(`field-mismatches.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expectIssues(review(page));
    await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    // Only the first editor is opened automatically. The other three must already have errors.
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);
  });
}

test('should preserve mismatches during unrelated edits and correct only explicitly edited restrictions', async ({page}) => {
  const expected = structuredClone(await importFixture(page));
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
  const restrictions = page.locator('lfb-restrictions');
  const rows = restrictions.locator('tbody tr');
  const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
  const assertPreserved = async () => {
    for (const version of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
  };
  for (const [index, text] of ['1', '2', '[abc', 'application/pdf'].entries()) {
    await PWUtils.clickTreeNode(page, expected.item[index].text);
    const input = index === 3 ? rows.first().locator('input[list]') : rows.first().getByRole('textbox');
    await expect(input).toHaveValue(text);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(rows.first().locator('[role="alert"]')).toHaveText(messages[index]);
    await (await PWUtils.getItemTextField(page)).fill(expected.item[index].text + ' edited');
    expected.item[index].text += ' edited';
    await restrictions.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    const added = rows.last();
    await added.getByRole('combobox').first().selectOption({label:
      index === 0 ? 'Mime type' : index === 3 ? 'Maximum size' : 'Maximum length'});
    if (index === 0) {
      await added.locator('input[list]').fill('application/pdf');
      expected.item[index].extension.push({url: url('mimeType'), valueCode: 'application/pdf'});
    } else if (index === 3) {
      await added.getByRole('textbox', {name: 'Maximum size value'}).fill('2');
      await added.getByRole('combobox', {name: 'Maximum size unit'}).selectOption({label: 'KB'});
      expected.item[index].extension.push({url: url('maxSize'), valueDecimal: 2048});
    } else {
      await added.getByRole('textbox').fill('4');
      expected.item[index].maxLength = 4;
    }
    await assertPreserved();
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
  }

  await PWUtils.clickTreeNode(page, expected.item[0].text);
  await page.getByRole('textbox', {name: 'Maximum size value'}).fill('2');
  expected.item[0].extension[0].valueDecimal = 2048;
  delete expected.item[0].extension[0].valueInteger;
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(3);
  await assertPreserved();

  await PWUtils.clickTreeNode(page, expected.item[1].text);
  await rowFor('Minimum length').getByRole('textbox').fill('3');
  expected.item[1].extension[0].valueInteger = 3;
  delete expected.item[1].extension[0].valueDecimal;
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(2);
  await assertPreserved();

  await PWUtils.clickTreeNode(page, expected.item[2].text);
  const patternRow = rowFor('Regex pattern');
  const pattern = patternRow.getByRole('textbox');
  await pattern.press('ControlOrMeta+A');
  await pattern.pressSequentially('[abc');
  expected.item[2].extension[0].valueString = '[abc';
  delete expected.item[2].extension[0].valueCode;
  await expect(patternRow.locator('[role="alert"]')).toHaveText('Regex pattern is invalid.');
  await assertPreserved();
  await pattern.fill('[a-z]+');
  expected.item[2].extension[0].valueString = '[a-z]+';
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);

  await PWUtils.clickTreeNode(page, expected.item[3].text);
  await rowFor('Mime type').locator('input[list]').fill('image/png');
  expected.item[3].extension[0].valueCode = 'image/png';
  delete expected.item[3].extension[0].valueString;
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  await expect(restrictions.locator('.error-column .errors')).toHaveCount(0);
  await assertPreserved();
});

test('should correct a mismatched maximum size when its unit is explicitly changed', async ({page}) => {
  const fixture = await importFixture(page);
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(4);
  await expect(page.getByRole('textbox', {name: 'Maximum size value'})).toHaveValue('1');
  await page.getByRole('combobox', {name: 'Maximum size unit'}).selectOption({label: 'Bytes'});
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(3);
  const expected = structuredClone(fixture);
  expected.item[0].extension[0].valueDecimal = 1;
  delete expected.item[0].extension[0].valueInteger;
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(expected.item);
});

test('should preserve padded text in a mismatched MIME field until that value is edited', async ({page}) => {
  const fixture = await PWUtils.readJSONFile(fixtureName);
  fixture.item[3].extension[0].valueString = ' application/pdf ';
  await page.locator('lfb-base-page input[type="file"]').setInputFiles({
    name: 'padded-mime.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture))
  });
  await expectIssues(review(page));
  await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await PWUtils.clickTreeNode(page, fixture.item[3].text);
  await expect(page.locator('lfb-restrictions input[list]')).toHaveValue(' application/pdf ');
  await (await PWUtils.getItemTextField(page)).fill('Renamed attachment');
  fixture.item[3].text = 'Renamed attachment';
  expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(fixture.item);
});
