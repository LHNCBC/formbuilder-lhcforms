import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const url = (operator: string) => `http://hl7.org/fhir/StructureDefinition/${operator}`;
const cases = [
  {type: 'integer', operator: 'maxValue', label: 'Maximum value', from: 'valueString', to: 'valueInteger',
    correction: '6', stored: 6, added: 'Maximum length', addedValue: '5', message: 'Maximum value uses string, but this question requires integer.'},
  {type: 'attachment', operator: 'mimeType', label: 'Mime type', from: 'valueString', to: 'valueCode',
    correction: 'image/png', stored: 'image/png', added: 'Maximum size', addedValue: '1', message: 'MIME type uses string, but this restriction requires code.'},
  {type: 'decimal', operator: 'minValue', label: 'Minimum value', from: 'valueUri', to: 'valueDecimal',
    correction: '0.5', stored: 0.5, added: 'Maximum length', addedValue: '8', message: 'Minimum value uses uri, but this question requires decimal.'},
  {type: 'string', operator: 'minLength', label: 'Minimum length', from: 'valueDate', to: 'valueInteger',
    correction: '1', stored: 1, added: 'Regex pattern', addedValue: '[A-Za-z]+', message: 'Minimum length uses date, but this restriction requires integer.'},
  {type: 'string', operator: 'regex', label: 'Regex pattern', from: 'valueMarkdown', to: 'valueString',
    correction: '^[A-Z]+$', stored: '^[A-Z]+$', added: 'Maximum length', addedValue: '10', message: 'Regex pattern uses markdown, but this restriction requires string.'}
];

for (const version of ['R4', 'R5']) {
  test(`should retain unexpected empty text fields and their errors through ${version} editing and reimport`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const expected: any = {resourceType: 'Questionnaire', status: 'draft', title: 'Unexpected empty text fields',
      item: cases.map((entry, index) => ({linkId: `q${index}`, text: `Question ${index}`, type: entry.type, extension: [{
        url: url(entry.operator), id: `original-${index}`, [entry.from]: '',
        // Keep the two original reproductions free of companion metadata.
        ...(index > 1 ? {[`_${entry.from}`]: {id: `metadata-${index}`, extension: [{
          url: 'https://example.org/note', valueString: 'Preserve this note'
        }]}} : {})
      }]}))};
    expected.item[1].extension.push({url: url('mimeType'), valueCode: 'application/pdf', id: 'neighbor',
      _valueCode: {id: 'neighbor-metadata'}});
    await page.locator('input[type="file"]').setInputFiles({name: 'empty-text-fields.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(expected))});
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    const acceptImport = async () => {
      await expect(review.locator('tbody td:last-child')).toHaveText(cases.map(entry => entry.message));
      await review.getByRole('button', {name: 'Continue import', exact: true}).click();
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    };
    const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
    const download = async (stage: string, invalid: boolean) => {
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      if (invalid) {
        await expect(warning.locator('tbody td:last-child')).toHaveText(cases.map(entry => entry.message));
        await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
      } else {
        await expect(warning).toBeHidden();
      }
      const output = testInfo.outputPath(`${stage}.${version}.json`);
      await (await downloading).saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
      return output;
    };
    await acceptImport();
    await download('unopened', true);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const rows = page.locator('lfb-restrictions tbody tr');
    const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, expected.item[index].text);
      const row = rowFor(entry.label).first();
      await expect(row.locator('input')).toHaveValue('');
      await expect(row.locator('input')).toHaveAttribute('aria-invalid', 'true');
      await expect(row.locator('[role="alert"]')).toHaveText(entry.message);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
      await rows.last().getByRole('combobox').selectOption({label: entry.added});
      await rows.last().getByRole('textbox').fill(entry.addedValue);
      if (entry.added === 'Maximum length') expected.item[index].maxLength = Number(entry.addedValue);
      else expected.item[index].extension.push(entry.added === 'Maximum size'
        ? {url: url('maxSize'), valueDecimal: 1024} : {url: url('regex'), valueString: entry.addedValue});
      await expect(row.locator('input')).toHaveAttribute('aria-invalid', 'true');
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
    const output = await download('edited', true);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await acceptImport();
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, expected.item[index].text);
      const input = rowFor(entry.label).first().locator('input');
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await input.fill(entry.correction);
      const extension = expected.item[index].extension[0];
      const metadata = extension[`_${entry.from}`];
      delete extension[entry.from];
      delete extension[`_${entry.from}`];
      extension[entry.to] = entry.stored;
      if (metadata) extension[`_${entry.to}`] = metadata;
      await expect(input).not.toHaveAttribute('aria-invalid', 'true');
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    await download('corrected', false);
    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, expected.item[index].text);
      await rowFor(entry.label).first().locator('input').fill('');
      expected.item[index].extension.shift();
      if (!expected.item[index].extension.length) delete expected.item[index].extension;
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  });
}
