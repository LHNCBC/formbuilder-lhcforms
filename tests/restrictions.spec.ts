import {test, expect, Page} from '@playwright/test';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const numericOptions = ['Maximum value', 'Minimum value', 'Maximum length', 'Minimum length'];
const stringOptions = ['Maximum length', 'Minimum length', 'Regex pattern'];

/**
 * Select an operator and enter a restriction value, adding a row when the target index is greater than zero.
 * @param page - Playwright page with the question editor open and restrictions enabled.
 * @param index - Zero-based index of the restriction row to populate.
 * @param label - Display label of the restriction operator to select.
 * @param value - Text to enter in the restriction's value input.
 */
async function addRestriction(page: Page, index: number, label: string, value: string): Promise<void> {
  const restrictions = page.locator('lfb-restrictions');
  if (index > 0) {
    await restrictions.getByRole('button', {name: 'Add new restriction'}).click();
  }
  const row = restrictions.locator('tbody tr').nth(index);
  await row.getByRole('combobox').selectOption({label});
  await row.getByRole('textbox').fill(value);
}

/**
 * Seed live restriction rows directly to test duplicates that normal questionnaire loading consolidates.
 * @param page - Playwright page exposing the Angular application test hook with an active restrictions component.
 * @param rows - Restriction operator keys and value strings to assign to the component's form property.
 */
async function seedRestrictionRows(page: Page, rows: {operator: string; value: string}[]): Promise<void> {
  await page.evaluate(rows => {
    const appRef = window['appRef'];
    // The existing test hook exposes ApplicationRef in both development and production-style builds.
    // Locate the restrictions component in its Angular view arrays to exercise the defensive case.
    const pending = [appRef.components[0].hostView['_lView']];
    const visited = new Set<any>();
    while (pending.length) {
      const view = pending.pop();
      if (!Array.isArray(view) || visited.has(view)) continue;
      visited.add(view);
      for (const candidate of view) {
        if (Array.isArray(candidate)) pending.push(candidate);
        else if (candidate?.formProperty?.schema?.widget?.id === 'restrictions' &&
          typeof candidate.updateRelevantExtensions === 'function') {
          candidate.formProperty.setValue(rows, false);
          candidate.cdr.markForCheck();
          appRef.tick();
          return;
        }
      }
    }
    throw new Error('Restrictions component was not found in the active Angular views.');
  }, rows);
}

/**
 * Assert that the first question exports as decimal with the expected value and length restrictions in R4 and R5.
 * @param page - Playwright page containing the questionnaire configured with the expected decimal restrictions.
 */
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

  test('should hide used restrictions and restore them when rows are removed', async ({page}) => {
    const restrictions = page.locator('lfb-restrictions');
    const rows = restrictions.locator('tbody tr');
    const add = restrictions.getByRole('button', {name: 'Add new restriction'});
    await restrictions.locator('[for^="booleanControlled_Yes"]').click();
    await addRestriction(page, 0, 'Maximum length', '40');
    await addRestriction(page, 1, 'Minimum length', '2');
    await add.click();
    await expect(rows.nth(2).getByRole('combobox').locator('option')).toHaveText(['Regex pattern']);
    await rows.nth(2).getByRole('combobox').selectOption({label: 'Regex pattern'});
    await rows.nth(2).getByRole('textbox').fill('[a-z]+');
    await expect(add).toBeDisabled();
    for (const [index, label] of stringOptions.entries()) {
      await expect(rows.nth(index).getByRole('combobox').locator('option')).toHaveText([label]);
      await expect(rows.nth(index).getByRole('combobox').locator('option:checked')).toHaveText(label);
    }

    await rows.nth(1).getByRole('button', {name: 'Remove this row', exact: true}).click();
    await page.getByRole('dialog', {name: 'Confirm deletion'}).getByRole('button', {name: 'Delete', exact: true}).click();
    await expect(rows).toHaveCount(2);
    await expect(add).toBeEnabled();
    await expect(rows.nth(0).getByRole('combobox').locator('option')).toHaveText(['Maximum length', 'Minimum length']);
    await expect(rows.nth(1).getByRole('combobox').locator('option')).toHaveText(['Minimum length', 'Regex pattern']);
    await add.click();
    await expect(rows.nth(2).getByRole('combobox').locator('option')).toHaveText(['Minimum length']);
    await rows.nth(2).getByRole('combobox').selectOption({label: 'Minimum length'});
    await rows.nth(2).getByRole('textbox').fill('3');
    await expect(add).toBeDisabled();
    const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
    expect(questionnaire.item[0].maxLength).toBe(40);
    expect(questionnaire.item[0].extension).toEqual(expect.arrayContaining([
      {url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: 3},
      {url: 'http://hl7.org/fhir/StructureDefinition/regex', valueString: '[a-z]+'}
    ]));
  });

  for (const type of ['string', 'integer', 'decimal']) {
    test(`should retain duplicate ${type} selections and flag both rows until corrected`, async ({page}) => {
      await PWUtils.selectDataType(page, type);
      const restrictions = page.locator('lfb-restrictions');
      await restrictions.locator('[for^="booleanControlled_Yes"]').click();
      await addRestriction(page, 0, 'Maximum length', '40');
      await seedRestrictionRows(page, [
        {operator: 'maxLength', value: '40'}, {operator: 'maxLength', value: '7'}
      ]);
      const rows = restrictions.locator('tbody tr');
      const message = 'Maximum length can only be defined once. Remove the duplicate restriction.';
      await expect(rows).toHaveCount(2);
      for (const row of await rows.all()) {
        await expect(row.getByRole('combobox').locator('option:checked')).toHaveText('Maximum length');
        await expect(row.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
        await expect(row.locator('[role="alert"]')).toHaveText(message);
      }
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
      await rows.nth(1).getByRole('textbox').fill('5');
      await expect(rows.nth(0).getByRole('textbox')).toHaveValue('40');
      await expect(rows.nth(1).getByRole('textbox')).toHaveValue('5');
      await expect(rows.locator('.error-column .errors')).toHaveCount(2);
      // Removing the duplicate applies the surviving value and clears its field/tree errors.
      const removeFirst = type === 'decimal';
      const survivingValue = removeFirst ? '5' : '40';
      await rows.nth(removeFirst ? 0 : 1).getByRole('button', {name: 'Remove this row', exact: true}).click();
      await page.getByRole('dialog', {name: 'Confirm deletion'}).getByRole('button', {name: 'Delete', exact: true}).click();
      await expect(rows).toHaveCount(1);
      await expect(rows.first().getByRole('combobox').locator('option:checked')).toHaveText('Maximum length');
      await expect(rows.first().getByRole('textbox')).toHaveValue(survivingValue);
      await expect(rows.locator('[aria-invalid="true"]')).toHaveCount(0);
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].maxLength).toBe(Number(survivingValue));
    });
  }

  test('should clear a duplicate error when its operator changes and keep new rows unselected', async ({page}) => {
    const restrictions = page.locator('lfb-restrictions');
    await restrictions.locator('[for^="booleanControlled_Yes"]').click();
    await seedRestrictionRows(page, [
      {operator: 'maxLength', value: '40'}, {operator: 'maxLength', value: '7'}
    ]);
    const rows = restrictions.locator('tbody tr');
    await expect(rows.locator('.error-column .errors')).toHaveCount(2);
    await rows.nth(1).getByRole('combobox').selectOption({label: 'Minimum length'});
    await rows.nth(1).getByRole('textbox').fill('2');
    await expect(rows.locator('.error-column .errors')).toHaveCount(0);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    await restrictions.getByRole('button', {name: 'Add new restriction'}).click();
    await expect(rows.nth(2).getByRole('combobox').locator('option')).toHaveText(['Regex pattern']);
    await expect(rows.nth(2).getByRole('combobox').locator('option:checked')).toHaveCount(0);
    await expect(rows.nth(2).getByRole('textbox')).toBeDisabled();
  });

  test('should keep repeatable MIME selections valid and reject unsupported selections on a type change', async ({page}) => {
    await PWUtils.selectDataType(page, 'attachment');
    const restrictions = page.locator('lfb-restrictions');
    await restrictions.locator('[for^="booleanControlled_Yes"]').click();
    await seedRestrictionRows(page, [
      {operator: 'mimeType', value: 'application/pdf'}, {operator: 'mimeType', value: 'application/pdf'}
    ]);
    const rows = restrictions.locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.locator('option:checked')).toHaveText(['Mime type', 'Mime type']);
    await expect(rows.locator('.error-column .errors')).toHaveCount(0);
    await PWUtils.selectDataType(page, 'string');
    await expect(restrictions.getByRole('combobox').locator('option')).not.toContainText(['Mime type']);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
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
