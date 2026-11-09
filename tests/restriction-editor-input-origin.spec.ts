import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const editorInput = '__$numericInput';
const row = (page: Page) => page.locator('lfb-restrictions tbody tr').first();
const savedForm = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('fhirQuestionnaire') || 'null'));

async function createIntegerBound(page: Page, text: string) {
  await page.goto('/');
  await new MainPO(page).loadILPage();
  await (await PWUtils.getItemTextField(page)).fill('Score');
  await PWUtils.selectDataType(page, 'integer');
  await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
  await row(page).getByRole('combobox').selectOption({label: 'Maximum value'});
  await row(page).getByRole('textbox').fill(text);
  await expect(row(page).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
}

async function expectDecimalBound(page: Page, text: string) {
  await PWUtils.selectDataType(page, 'decimal');
  await expect(row(page).getByRole('textbox')).not.toHaveAttribute('aria-invalid', 'true');
  const output = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
  expect(output.item[0].extension).toEqual([{
    url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueDecimal: Number(text)
  }]);
  expect(JSON.stringify(output)).not.toContain(editorInput);
}

for (const version of ['R4', 'R5']) {
  for (const text of ['2.1', '1e3', '2147483648']) {
    test(`should convert editor-entered ${text} after reopening and export numeric ${version} JSON`, async ({page}, testInfo) => {
      await createIntegerBound(page, text);
      await PWUtils.clickMenuBarButton(page, 'Edit form attributes');
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, 'Score');
      await expect(row(page).getByRole('textbox')).toHaveValue(text);
      await expect(row(page).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
      await expectDecimalBound(page, text);

      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      await expect(page.locator('lfb-restriction-conflict-dlg')).toHaveCount(0);
      const path = testInfo.outputPath(`editor-input.${version}.json`);
      await (await downloading).saveAs(path);
      const output = JSON.parse(await fs.readFile(path, 'utf8'));
      expect(output.item[0].extension[0].valueDecimal).toBe(Number(text));
      expect(JSON.stringify(output)).not.toContain(editorInput);
    });
  }
}

test('should retain editor input origin through autosave restoration and clear it after correction', async ({page}) => {
  await createIntegerBound(page, '2.1');
  await expect.poll(async () => (await savedForm(page))?.item?.[0]?.extension?.[0]?.[editorInput]).toBe('2.1');
  await page.reload();
  await new MainPO(page).assertLFormsLoaded();
  await page.getByLabel('Would you like to start from where you left off before?').check();
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await expect(await PWUtils.getItemTextField(page)).toHaveValue('Score');
  await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);
  await expect(row(page).getByRole('textbox')).toHaveValue('2.1');
  await expect(row(page).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  await expectDecimalBound(page, '2.1');
  await expect.poll(async () => (await savedForm(page))?.item?.[0]?.extension?.[0]?.valueDecimal).toBe(2.1);
  expect((await savedForm(page)).item[0].extension[0][editorInput]).toBeUndefined();
});
