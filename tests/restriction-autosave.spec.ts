import {test, expect, Page} from '@playwright/test';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const savedForm = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('fhirQuestionnaire') || 'null'));
const review = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
const minimum = (page: Page) => page.locator('lfb-restrictions tbody tr').first().getByRole('textbox');

async function reloadHome(page: Page): Promise<void> {
  await page.reload();
  await new MainPO(page).assertLFormsLoaded();
  await page.getByLabel('Would you like to start from where you left off before?').check();
}

test.describe('resuming autosaved restriction errors', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadILPage();
    await (await PWUtils.getItemTextField(page)).fill('My work');
    await PWUtils.selectDataType(page, 'integer');
    const restrictions = page.locator('lfb-restrictions');
    await restrictions.locator('[for^="booleanControlled_Yes"]').click();
    await restrictions.getByRole('combobox').selectOption({label: 'Minimum value'});
    await minimum(page).fill('10abc');
    await expect.poll(async () => (await savedForm(page))?.item?.[0]?.extension?.[0]?.valueInteger).toBe('10abc');
  });

  for (const step of ['item-editor', 'fl-editor']) {
    test(`should resume ${step} without import review and keep autosaving invalid text`, async ({page}) => {
      if(step === 'fl-editor') await PWUtils.clickMenuBarButton(page, 'Edit form attributes');
      await expect.poll(() => page.evaluate(() => localStorage.getItem('state'))).toBe(step);
      const original = await savedForm(page);

      await reloadHome(page);
      await page.getByRole('button', {name: 'Continue', exact: true}).click();
      if(step === 'fl-editor') {
        await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(original.title);
        await PWUtils.clickMenuBarButton(page, 'Edit questions');
      }
      await expect(await PWUtils.getItemTextField(page)).toHaveValue('My work');
      await expect(review(page)).toHaveCount(0);
      await expect(minimum(page)).toHaveValue('10abc');
      await expect(minimum(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
      const external = await page.evaluate(saved => window['fbUtil'].convertToQuestionnaireJSON(saved), original);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(external.item);

      await PWUtils.clickMenuBarButton(page, 'Preview');
      const preview = page.locator('lfb-preview-dlg');
      await expect(preview.locator('.preview-restriction-warning')).toContainText('1 restriction issue.');
      await preview.getByRole('button', {name: 'Close', exact: true}).click();
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R4 format');
      const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
      await expect(warning).toContainText('Minimum value must be numeric.');
      await warning.getByRole('button', {name: 'Cancel', exact: true}).click();

      await (await PWUtils.getItemTextField(page)).fill('My resumed work');
      await expect.poll(async () => (await savedForm(page))?.item?.[0]?.text).toBe('My resumed work');
      expect((await savedForm(page)).item[0].extension).toEqual(original.item[0].extension);
      await reloadHome(page);
      await page.getByRole('button', {name: 'Continue', exact: true}).click();
      await expect(await PWUtils.getItemTextField(page)).toHaveValue('My resumed work');
      await expect(review(page)).toHaveCount(0);
      await expect(minimum(page)).toHaveValue('10abc');
      await expect(minimum(page)).toHaveAttribute('aria-invalid', 'true');
    });
  }

  test('should keep the starting screen and saved copy when restoration fails, and allow retrying', async ({page}) => {
    await reloadHome(page);
    const original = await page.evaluate(() => localStorage.getItem('fhirQuestionnaire'));
    // Simulate a failed conversion while keeping the actual saved data available for retry.
    await page.evaluate(() => {
      window['basePageComponent'].formService.convertToR5 = () => {throw new Error('Unable to convert saved questionnaire');};
    });
    await page.getByRole('button', {name: 'Continue', exact: true}).click();
    const failure = page.getByRole('dialog', {name: 'Unable to restore saved form', exact: true});
    await expect(failure).toContainText('The saved copy has not been changed. Please try again.');
    await expect(page.locator('#starting_header')).toBeVisible();
    await expect(page.locator('lfb-item-component')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('fhirQuestionnaire'))).toBe(original);

    await reloadHome(page);
    await page.getByRole('button', {name: 'Continue', exact: true}).click();
    await expect(await PWUtils.getItemTextField(page)).toHaveValue('My work');
    await expect(review(page)).toHaveCount(0);
    await expect(minimum(page)).toHaveValue('10abc');
  });
});
