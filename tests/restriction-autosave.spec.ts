import {test, expect, Page} from '@playwright/test';
import fs from 'node:fs/promises';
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

test.describe('restoring drafts with competing restriction values', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    await expect.poll(() => savedForm(page)).not.toBeNull();
  });

  for (const step of ['fl-editor', 'item-editor']) {
    for (const explicitConstraint of [false, true]) {
      for (const action of ['Continue restoring', 'Cancel restoration', 'Escape']) {
        test(`should review saved competing values before ${step} with ${explicitConstraint ? 'explicit' : 'missing'} optionsOnly and ${action}`, async ({page}, testInfo) => {
          const extension = {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 1,
            _valueInteger: {id: 'keep-minimum'}, valueString: 'retain competing',
            _valueString: {id: 'competing-note', extension: [{url: 'https://example.org/note', valueString: 'Keep until reviewed'}]}};
          const unrelated = {url: 'https://example.org/unrelated', valueString: 'keep'};
          const item = {linkId: 'q', text: 'Saved competing values', type: 'integer', answerOption: [{valueInteger: 5}],
            ...(explicitConstraint ? {answerConstraint: 'optionsOnly'} : {}), extension: [extension, unrelated]};
          const questionnaire = {resourceType: 'Questionnaire', status: 'draft', title: 'My saved form',
            meta: {profile: ['http://hl7.org/fhir/5.0/StructureDefinition/Questionnaire']}, item: [item]};
          const original = JSON.stringify(questionnaire);
          await page.evaluate(({original, step}) => {
            localStorage.setItem('fhirQuestionnaire', original);
            localStorage.setItem('state', step);
          }, {original, step});
          await reloadHome(page);
          await page.getByRole('button', {name: 'Continue', exact: true}).click();
          const dialog = review(page);
          await expect(dialog.locator('tbody tr')).toHaveCount(1);
          await expect(dialog).toContainText('Your saved form contains restrictions with competing value fields.');
          await expect(dialog).toContainText('Multiple value fields. Keep valueInteger: 1; remove valueString: "retain competing".');
          await expect(page.locator('#starting_header')).toBeVisible();
          expect(await page.evaluate(() => localStorage.getItem('fhirQuestionnaire'))).toBe(original);
          if (action === 'Escape') await dialog.getByRole('button', {name: 'Cancel restoration', exact: true}).press('Escape');
          else await dialog.getByRole('button', {name: action, exact: true}).click();
          await expect(dialog).toHaveCount(0);
          if (action !== 'Continue restoring') {
            await expect(page.locator('#starting_header')).toBeVisible();
            await expect(page.locator('lfb-item-component')).toHaveCount(0);
            await expect(page.getByRole('dialog', {name: 'Unable to restore saved form', exact: true})).toHaveCount(0);
            expect(await page.evaluate(() => localStorage.getItem('fhirQuestionnaire'))).toBe(original);
            return;
          }
          const expected = [{url: extension.url, valueInteger: 1, _valueInteger: extension._valueInteger}, unrelated];
          await expect.poll(async () => (await savedForm(page))?.item[0].extension).toEqual(expected);
          if (step === 'fl-editor') {
            await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
            await PWUtils.clickMenuBarButton(page, 'Edit questions');
          }
          await expect(await PWUtils.getItemTextField(page)).toHaveValue(item.text);
          await expect(page.locator('lfb-restrictions')).not.toBeAttached();
          await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');
          await expect(minimum(page)).toHaveValue('1');
          const downloading = page.waitForEvent('download');
          await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R5 format');
          const output = testInfo.outputPath('restored.R5.json');
          await (await downloading).saveAs(output);
          const exported = JSON.parse(await fs.readFile(output, 'utf8')).item[0];
          expect(exported.extension).toEqual(expected);
          expect(exported.answerOption).toEqual(item.answerOption);
          // Once reviewed, restoring the saved result must not ask again.
          await expect.poll(async () => (await savedForm(page))?.item[0].answerConstraint).toBe('optionsOrType');
          await reloadHome(page);
          await page.getByRole('button', {name: 'Continue', exact: true}).click();
          await expect(await PWUtils.getItemTextField(page)).toHaveValue(item.text);
          await expect(dialog).toHaveCount(0);
          expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toEqual(expected);
        });
      }
    }
  }
});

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
