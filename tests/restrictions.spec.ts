import {test, expect, Page} from '@playwright/test';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const numericOptions = ['Maximum value', 'Minimum value', 'Maximum length', 'Minimum length'];
const stringOptions = ['Maximum length', 'Minimum length', 'Regex pattern'];

async function addRestriction(page: Page, index: number, label: string, value: string): Promise<void> {
  const restrictions = page.locator('lfb-restrictions');
  if (index > 0) {
    await restrictions.getByRole('button', {name: 'Add new restriction'}).click();
  }
  const row = restrictions.locator('tbody tr').nth(index);
  await row.getByRole('combobox').selectOption({label});
  await row.getByRole('textbox').fill(value);
}

async function expectDecimalExport(page: Page): Promise<void> {
  for (const version of ['R4', 'R5']) {
    const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
    const item = questionnaire.item[0];
    expect(item.type).toBe('decimal');
    expect(item.maxLength).toBe(8);
    for (const extension of [
      {url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueDecimal: 10.5},
      {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueDecimal: -1.25},
      {url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: 1}
    ]) {
      expect(item.extension.filter((candidate) => candidate.url === extension.url)).toEqual([extension]);
    }
  }
}

test.describe('restriction availability', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadILPage();
    await expect(await PWUtils.getItemTextField(page)).toHaveValue('Item 0');
    await expect(page.locator('.spinner-border')).not.toBeVisible();
  });

  for (const {type, options} of [
    {type: 'string', options: stringOptions},
    {type: 'text', options: stringOptions},
    {type: 'integer', options: numericOptions},
    {type: 'decimal', options: numericOptions},
    {type: 'attachment', options: ['Maximum size', 'Mime type']}
  ]) {
    test(`should offer the supported restrictions for a new ${type} item`, async ({page}) => {
      await PWUtils.selectDataType(page, type);
      const restrictions = page.locator('lfb-restrictions');
      const enableRestrictions = restrictions.locator('[for^="booleanControlled_Yes"]');
      await expect(enableRestrictions).toBeVisible();
      await enableRestrictions.click();
      await expect(restrictions.getByRole('combobox').locator('option')).toHaveText(options);
    });
  }

  test('should export all four restrictions for a new decimal item in R4 and R5', async ({page}) => {
    await PWUtils.selectDataType(page, 'decimal');
    await page.locator('lfb-restrictions [for^="booleanControlled_Yes"]').click();
    await addRestriction(page, 0, 'Maximum value', '10.5');
    await addRestriction(page, 1, 'Minimum value', '-1.25');
    await addRestriction(page, 2, 'Maximum length', '8');
    await addRestriction(page, 3, 'Minimum length', '1');
    await expectDecimalExport(page);
  });

  test('should keep restrictions available when switching an integer item to decimal', async ({page}) => {
    await PWUtils.selectDataType(page, 'integer');
    const restrictions = page.locator('lfb-restrictions');
    await restrictions.locator('[for^="booleanControlled_Yes"]').click();
    await addRestriction(page, 0, 'Maximum value', '10');
    await addRestriction(page, 1, 'Minimum value', '-1');
    await addRestriction(page, 2, 'Maximum length', '8');
    await addRestriction(page, 3, 'Minimum length', '1');

    await PWUtils.selectDataType(page, 'decimal');
    await expect(restrictions.locator('[for^="booleanControlled_Yes"]')).toBeVisible();
    await expect(restrictions.locator('tbody tr')).toHaveCount(4);
    for (const {label, previous, value} of [
      {label: 'Maximum value', previous: '10', value: '10.5'},
      {label: 'Minimum value', previous: '-1', value: '-1.25'}
    ]) {
      const row = restrictions.locator('tbody tr').filter({
        has: page.locator('option:checked', {hasText: label})
      });
      await expect(row.getByRole('textbox')).toHaveValue(previous);
      await row.getByRole('textbox').fill(value);
    }
    await expectDecimalExport(page);
  });
});
