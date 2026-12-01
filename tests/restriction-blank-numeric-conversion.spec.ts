import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const url = (operator: string) => `http://hl7.org/fhir/StructureDefinition/${operator}`;
const cases = ['decimal', 'integer'].flatMap(type => [
  {type, target: type === 'decimal' ? 'integer' : 'decimal', value: [], name: `${type} array`},
  {type, target: type === 'decimal' ? 'integer' : 'decimal', value: '', name: `${type} empty string`}
]);
const field = (type: string) => type === 'integer' ? 'valueInteger' : 'valueDecimal';

for (const version of ['R4', 'R5']) {
  test(`should preserve imported blank numeric values through type conversion and ${version} export and reimport`, async ({page}, testInfo) => {
    test.setTimeout(60000);
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const expected: any = {resourceType: 'Questionnaire', status: 'draft', title: 'Blank numeric conversion',
      item: cases.map((entry, index) => ({linkId: `q${index}`, text: entry.name, type: entry.type, extension: [
        // Exercise a bound without metadata alongside one with an ID and nested extensions.
        {url: url('minValue'), id: `minimum-${index}`, [field(entry.type)]: entry.value},
        {url: url('maxValue'), id: `maximum-${index}`, [field(entry.type)]: entry.value,
          [`_${field(entry.type)}`]: {id: `note-${index}`, extension: [{
            url: 'https://example.org/note', valueString: 'Keep this note'
          }]}}
      ]}))};
    await page.locator('input[type="file"]').setInputFiles({name: 'blank-numeric-conversion.json',
      mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(expected))});
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    const acceptImport = async () => {
      await expect(review.locator('tbody tr')).toHaveCount(8);
      await review.getByRole('button', {name: 'Continue import', exact: true}).click();
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
    };
    await acceptImport();
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const rows = page.locator('lfb-restrictions tbody tr');
    const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
    const expectBlankErrors = async (entry: typeof cases[number]) => {
      for (const label of ['Minimum value', 'Maximum value']) {
        const row = rowFor(label);
        await expect(row.getByRole('textbox')).toHaveValue('');
        await expect(row.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
        await expect(row.locator('[role="alert"]')).toHaveText(
          `${label} must be a JSON number, but the imported value is ${entry.value === '' ? 'text' : 'an object or list'}. Re-enter the value to correct it.`);
      }
    };
    const assertItems = async () => {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    };
    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, entry.name);
      await expectBlankErrors(entry);
      await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: entry.target});
      expected.item[index].type = entry.target;
      for (const extension of expected.item[index].extension) {
        const from = field(entry.type), to = field(entry.target);
        extension[to] = extension[from];
        delete extension[from];
        if (extension[`_${from}`]) {
          extension[`_${to}`] = extension[`_${from}`];
          delete extension[`_${from}`];
        }
      }
      await expectBlankErrors(entry);
      await assertItems();
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
      await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
      await rows.last().getByRole('textbox').fill('5');
      expected.item[index].maxLength = 5;
      await expectBlankErrors(entry);
      await assertItems();
    }

    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
    await expect(warning.locator('tbody tr')).toHaveCount(8);
    const downloading = page.waitForEvent('download');
    await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
    const output = testInfo.outputPath(`blank-conversion.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await acceptImport();
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, entry.name);
      await expectBlankErrors(entry);
      await rowFor('Minimum value').getByRole('textbox').fill('0');
      await rowFor('Maximum value').getByRole('textbox').fill('10');
      expected.item[index].extension[0][field(entry.target)] = 0;
      expected.item[index].extension[1][field(entry.target)] = 10;
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(0);
      await assertItems();
    }
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    const correctedDownloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    await expect(warning).toBeHidden();
    const correctedOutput = testInfo.outputPath(`corrected-conversion.${version}.json`);
    await (await correctedDownloading).saveAs(correctedOutput);
    expect(JSON.parse(await fs.readFile(correctedOutput, 'utf8')).item).toEqual(expected.item);

    for (const [index, entry] of cases.entries()) {
      await PWUtils.clickTreeNode(page, entry.name);
      await rowFor('Minimum value').getByRole('textbox').fill('');
      await rowFor('Maximum value').getByRole('textbox').fill('');
      delete expected.item[index].extension;
      await assertItems();
    }
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  });
}
