import {test, expect, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const fixtureName = 'restriction-numeric-primitives.json';
const message = (name: string) => `${name} must be a JSON number, but the imported value is text. Re-enter the value to correct it.`;
const labels = ['Maximum value', 'Minimum value', 'Maximum value', 'Minimum value', 'Maximum length', 'Minimum length', 'Maximum size'];

async function expectIssues(host: Locator) {
  await expect(host.locator('tbody td:last-child')).toHaveText(labels.map(message));
}

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const version of ['R4', 'R5']) {
  test(`should warn and preserve numeric JSON strings through ${version} import, Preview, download, and reimport`, async ({page}, testInfo) => {
    const fixture = await PWUtils.readJSONFile(fixtureName);
    fixture.meta = {profile: [`http://hl7.org/fhir/${version === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]};
    await page.locator('input[type="file"]').setInputFiles({name: fixtureName, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture))});
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expectIssues(review);
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    const warning = preview.locator('.preview-restriction-warning');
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
    const output = testInfo.outputPath(`numeric-primitives.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expectIssues(review);
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);
  });
}

test('should retain numeric string errors during unrelated edits and convert only explicitly corrected values', async ({page}) => {
  const fixture = await PWUtils.uploadFile(page, fixtureName);
  const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
  await expectIssues(review);
  await review.getByRole('button', {name: 'Continue import', exact: true}).click();
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  const expected = structuredClone(fixture);
  const rows = page.locator('lfb-restrictions tbody tr');
  const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
  const cases = [
    [{label: 'Minimum value', value: '0'}, {label: 'Maximum value', value: '10'}],
    [{label: 'Minimum value', value: '0.5'}, {label: 'Maximum value', value: '10.5'}],
    [{label: 'Maximum length', value: '20'}, {label: 'Minimum length', value: '2'}],
    [{label: 'Maximum size', value: '1'}]
  ];
  for (const [index, fields] of cases.entries()) {
    await PWUtils.clickTreeNode(page, fixture.item[index].text);
    for (const field of fields) {
      const row = rowFor(field.label);
      await expect(row.getByRole('textbox')).toHaveValue(field.value);
      await expect(row.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
      await expect(row.locator('[role="alert"]')).toHaveText(message(field.label));
    }
    await (await PWUtils.getItemTextField(page)).fill(fixture.item[index].text + ' edited');
    expected.item[index].text += ' edited';
    if (index < 2) {
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
      await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
      await rows.last().getByRole('textbox').fill('8');
      expected.item[index].maxLength = 8;
    }
    for (const version of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
  }

  for (const [index, fields] of cases.entries()) {
    await PWUtils.clickTreeNode(page, expected.item[index].text);
    for (const [fieldIndex, field] of fields.entries()) {
      const input = rowFor(field.label).getByRole('textbox');
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      // Replacing the text with the same value is an explicit correction of its JSON type.
      await input.press('ControlOrMeta+A');
      await input.pressSequentially(field.value);
      await expect(input).not.toHaveAttribute('aria-invalid', 'true');
      if (field.label === 'Maximum length') expected.item[index].maxLength = 20;
      else {
        const extension = expected.item[index].extension[index === 2 ? 0 : fieldIndex];
        const key = Object.keys(extension).find(candidate => candidate.startsWith('value'));
        extension[key] = Number(extension[key]);
      }
      for (const version of ['R4', 'R5']) {
        expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
      }
    }
  }
  await expect(page.locator('lfb-restrictions .error-column .errors')).toHaveCount(0);
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
});
