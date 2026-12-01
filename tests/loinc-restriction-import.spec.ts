import {test, expect, Page} from '@playwright/test';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const review = (page: Page) => page.getByRole('dialog', {name: 'Review restriction issues', exact: true});

async function selectLoincForm(page: Page): Promise<void> {
  await page.getByLabel('Start with existing form', {exact: true}).check();
  await page.locator('input[type="radio"][value="loinc"]').check();
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await page.locator('#loincSearch').fill('A2');
  await page.locator('ngb-typeahead-window button').first().click();
  await expect(review(page)).toContainText('Minimum value must be less than or equal to maximum value.');
}

test.describe('LOINC restriction import review', () => {
  test.beforeEach(async ({page}) => {
    await page.route('**/api/loinc_items/v3/search?**', route => route.fulfill({
      json: [1, ['A2-manual-test'], null, [['A2-manual-test', 'A2 LOINC cancellation test']]]
    }));
    await page.route('**/loinc_form_definitions?**', route => route.fulfill({
      contentType: 'application/json', path: 'tests/fixtures/loinc-restriction-conflict.json'
    }));
    await page.goto('/');
    await new MainPO(page).loadHomePage();
  });

  test('should stay on the starting screen and preserve saved work when restriction review is canceled', async ({page}) => {
    const saved = {resourceType: 'Questionnaire', status: 'draft', title: 'Keep saved work', item: [
      {linkId: 'previous', text: 'Previous question', type: 'string'}
    ]};
    // loadHomePage() deletes the autosave database; reload, so that the app creates it again.
    await page.reload();
    await new MainPO(page).assertLFormsLoaded();
    await PWUtils.setAutoSavedItems(page, {fhirQuestionnaire: saved, state: 'item-editor'});
    // Reload, so that the app loads the saved work.
    await page.reload();
    await new MainPO(page).assertLFormsLoaded();
    await expect(page.getByLabel('Would you like to start from where you left off before?')).toBeVisible();

    await selectLoincForm(page);
    await expect(page.locator('#starting_header')).toBeVisible();
    await expect(page.getByRole('navigation', {name: 'Menu bar'})).toHaveCount(0);
    await review(page).getByRole('button', {name: 'Cancel import', exact: true}).click();

    await expect(review(page)).toHaveCount(0);
    await expect(page.locator('#starting_header')).toBeVisible();
    await expect(page.locator('lfb-form-fields, lfb-item-component')).toHaveCount(0);
    expect(await PWUtils.getAutoSavedItem(page, 'fhirQuestionnaire')).toEqual(saved);
    expect(await PWUtils.getAutoSavedItem(page, 'state')).toBe('item-editor');
  });

  test('should open the form editor only after continuing restriction review and retain both bounds', async ({page}) => {
    await selectLoincForm(page);
    await expect(page.locator('#starting_header')).toBeVisible();
    await expect(page.getByRole('navigation', {name: 'Menu bar'})).toHaveCount(0);
    await review(page).getByRole('button', {name: 'Continue import', exact: true}).click();

    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('A2 LOINC cancellation test');
    await expect(page.locator('#starting_header')).toHaveCount(0);
    for (const version of ['R4', 'R5']) {
      const item = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[0];
      expect(item.linkId).toBe('score');
      expect(item.type).toBe('integer');
      expect(item.extension).toEqual(expect.arrayContaining([
        {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 20},
        {url: 'http://hl7.org/fhir/StructureDefinition/maxValue', valueInteger: 10}
      ]));
    }
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickTreeNode(page, 'Score');
    await expect(page.locator('lfb-restrictions .error-column .errors')).toHaveCount(2);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(1);
  });
});
