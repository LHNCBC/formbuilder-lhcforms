import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
});

for (const explicitConstraint of [false, true]) {
  for (const action of ['Continue import', 'Cancel import', 'Escape']) {
    test(`should review inactive competing values with ${explicitConstraint ? 'explicit' : 'missing'} optionsOnly before ${action}`, async ({page}, testInfo) => {
      await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Keep current form');
      const original = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      const extension = {url: 'http://hl7.org/fhir/StructureDefinition/minValue', valueInteger: 1,
        _valueInteger: {id: 'keep-minimum'}, valueString: 'retain competing',
        _valueString: {id: 'competing-note', extension: [{url: 'http://example.org/note', valueString: 'Keep until reviewed'}]}};
      const unrelated = {url: 'http://example.org/unrelated', valueString: 'keep'};
      const item = {linkId: 'q', text: 'Inactive competing values', type: 'integer', answerOption: [{valueInteger: 5}],
        ...(explicitConstraint ? {answerConstraint: 'optionsOnly'} : {}), extension: [extension, unrelated]};
      const questionnaire = {resourceType: 'Questionnaire', status: 'draft', title: 'Inactive choices', item: [item]};
      await page.locator('input[type="file"]').setInputFiles({name: 'inactive-choices.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(questionnaire))});
      await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
      const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
      await expect(review.locator('tbody tr')).toHaveCount(1);
      await expect(review).toContainText('Multiple value fields. Keep valueInteger: 1; remove valueString: "retain competing".');
      await expect(review).toContainText('Extra value fields will be removed when you continue importing.');
      await expect(review).not.toContainText('Invalid restriction values will be preserved');
      if (action === 'Escape') await review.getByRole('button', {name: 'Cancel import', exact: true}).press('Escape');
      else await review.getByRole('button', {name: action, exact: true}).click();
      await expect(review).toHaveCount(0);
      if (action !== 'Continue import') {
        expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(original);
        return;
      }
      const expected = [{url: extension.url, valueInteger: 1, _valueInteger: extension._valueInteger}, unrelated];
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
      const draftExtensions = () => page.evaluate(() =>
        JSON.parse(localStorage.getItem('fhirQuestionnaire') || 'null')?.item?.[0]?.extension);
      await expect.poll(draftExtensions).toEqual(expected);
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, item.text);
      await expect(page.locator('lfb-restrictions')).not.toBeAttached();
      await expect.poll(draftExtensions).toEqual(expected);
      await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow off list');
      await expect(page.locator('lfb-restrictions tbody tr').getByRole('textbox')).toHaveValue('1');
      await expect(review).toHaveCount(0);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item[0].extension).toEqual(expected);
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R5 format');
      const output = testInfo.outputPath('reactivated.R5.json');
      await (await downloading).saveAs(output);
      const exported = JSON.parse(await fs.readFile(output, 'utf8')).item[0];
      expect(exported.extension).toEqual(expected);
      expect(exported.answerOption).toEqual(item.answerOption);
    });
  }
}

test('should review competing values and normalize them on import before any question is opened', async ({page}, testInfo) => {
  const fixture = await PWUtils.uploadFile(page, 'restriction-multiple-value-fields.json');
  const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
  await expect(review.locator('tbody tr')).toHaveCount(6);
  await expect(review).toContainText('Extra value fields will be removed when you continue importing.');
  await expect(review).not.toContainText('Invalid restriction values will be preserved');
  const rows = review.locator('tbody tr');
  for (const [index, text] of [
    'Multiple value fields. Keep valueInteger: 10; remove valueDecimal: 20.',
    'Multiple value fields. Keep valueDecimal: 2.1; remove valueInteger: 10.',
    'Multiple value fields. Keep valueString: "[A-Z]+"; remove valueCode: "[a-z]+".',
    'Multiple value fields. Keep valueDecimal: 1024; remove valueInteger: 2048.',
    'Multiple value fields. Keep valueCode: "application/pdf"; remove valueString: "image/png".',
    'Multiple value fields. Keep valueCode: "image/png"; remove valueString: "application/pdf".'
  ].entries()) {
    await expect(rows.nth(index).locator('td').last()).toHaveText(text);
  }
  await review.getByRole('button', {name: 'Continue import', exact: true}).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

  const expected = structuredClone(fixture);
  delete expected.item[0].extension[0].valueDecimal;
  delete expected.item[1].extension[0].valueInteger;
  delete expected.item[2].extension[0].valueCode;
  delete expected.item[3].extension[0].valueInteger;
  delete expected.item[3].extension[1].valueString;
  delete expected.item[3].extension[3].valueString;

  // Normalization must already be complete before opening a question.
  for (const version of ['R4', 'R5']) {
    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const output = testInfo.outputPath(`normalized.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await expect(review).toHaveCount(0);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
  }

  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  await PWUtils.clickTreeNode(page, 'Score');
  const restrictionRows = page.locator('lfb-restrictions tbody tr');
  await expect(restrictionRows.first().getByRole('textbox')).toHaveValue('10');
  await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
  await restrictionRows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
  await restrictionRows.last().getByRole('textbox').fill('3');
  expected.item[0].maxLength = 3;
  for (const version of ['R4', 'R5']) {
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
  }
});

for (const action of ['Cancel import', 'Escape']) {
  test(`should leave the current form unchanged after ${action} during multiple-value review`, async ({page}) => {
    await page.locator('lfb-form-fields').getByLabel('Title', {exact: true}).fill('Keep current form');
    const original = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    await PWUtils.uploadFile(page, 'restriction-multiple-value-fields.json', true);
    const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
    await expect(review.locator('tbody tr')).toHaveCount(6);
    if (action === 'Escape') await page.keyboard.press('Escape');
    else await review.getByRole('button', {name: action, exact: true}).click();
    await expect(review).toHaveCount(0);
    expect(await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).toEqual(original);
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Keep current form');
  });
}
