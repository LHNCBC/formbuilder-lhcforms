import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

for (const kind of ['valid', 'invalid', 'metadata-only']) {
  const actions = kind === 'metadata-only' ? ['disable', 'attachment'] : ['clear', 'remove', 'change operator', 'disable', 'attachment'];
  for (const action of actions) {
    test(`should remove ${kind} maxLength metadata after ${action}`, async ({page}, testInfo) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
      const item: any = {linkId: 'length', text: 'Remove Maximum length', type: 'string',
        _maxLength: {id: 'length-note', extension: [{url: 'https://example.org/length-note', valueString: 'Remove with restriction'}]}};
      if (kind !== 'metadata-only') item.maxLength = kind === 'valid' ? 5 : 'bad';
      const questionnaire = {resourceType: 'Questionnaire', status: 'draft', title: 'Remove length metadata', item: [item]};
      await page.locator('input[type="file"]').setInputFiles({name: 'remove-length-metadata.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(questionnaire))});
      if (kind === 'invalid') {
        await page.getByRole('dialog', {name: 'Review restriction issues', exact: true})
          .getByRole('button', {name: 'Continue import', exact: true}).click();
      }
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      const restrictions = page.locator('lfb-restrictions');
      const rows = restrictions.locator('tbody tr');
      if (action === 'clear') await rows.first().getByRole('textbox').fill('');
      else if (action === 'remove') {
        await rows.first().getByRole('button', {name: 'Remove this row', exact: true}).click();
        await PWUtils.clickDialogButton(page, {title: 'Confirm deletion'}, 'Delete');
      } else if (action === 'change operator') {
        await rows.first().getByRole('combobox').selectOption({label: 'Minimum length'});
      } else if (action === 'disable') {
        // Metadata alone does not enable the table. Enable it before explicitly disabling all restrictions.
        if (kind === 'metadata-only') await restrictions.locator('[for^="booleanControlled_Yes"]').click();
        await restrictions.locator('[for^="booleanControlled_No"]').click();
      } else {
        await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'attachment'});
        item.type = 'attachment';
      }
      delete item.maxLength;
      delete item._maxLength;
      for (const version of ['R4', 'R5']) {
        const downloading = page.waitForEvent('download');
        await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
        const output = testInfo.outputPath(`removed.${version}.json`);
        await (await downloading).saveAs(output);
        expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(questionnaire.item);
      }
    });
  }
}

test('should preserve metadata-only maxLength through unrelated restriction edits and supported type changes', async ({page}) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  const metadata = {id: 'keep-length-note', extension: [{url: 'https://example.org/length-note', valueString: 'Keep this note'}]};
  const item = {linkId: 'length', text: 'Metadata only', type: 'string', _maxLength: metadata,
    extension: [{url: 'http://hl7.org/fhir/StructureDefinition/regex', valueString: '[A-Z]+'}]};
  await page.locator('input[type="file"]').setInputFiles({name: 'metadata-only-length.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({resourceType: 'Questionnaire', status: 'draft', title: 'Keep metadata', item: [item]}))});
  await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue('Keep metadata');
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  const restrictions = page.locator('lfb-restrictions');
  await restrictions.getByRole('button', {name: 'Add new restriction', exact: true}).click();
  const added = restrictions.locator('tbody tr').last();
  await added.getByRole('combobox').selectOption({label: 'Minimum length'});
  await added.getByRole('textbox').fill('2');
  await page.getByRole('combobox', {name: /^Data type/}).selectOption({label: 'text'});
  for (const version of ['R4', 'R5']) {
    const exported = (await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item[0];
    expect(exported._maxLength).toEqual(metadata);
    expect(exported.maxLength).toBeUndefined();
    expect(exported.extension).toEqual([item.extension[0], {url: 'http://hl7.org/fhir/StructureDefinition/minLength', valueInteger: 2}]);
  }
});

for (const version of ['R4', 'R5']) {
  for (const kind of ['valid', 'invalid', 'metadata-only']) {
    test(`should preserve ${kind} maxLength metadata through ${version} question editing and reimport`, async ({page}, testInfo) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
      const item: any = {
        linkId: 'length', text: 'Length metadata', type: 'string',
        _maxLength: {id: 'length-note', extension: [{
          url: 'https://example.org/length-note', valueString: 'Keep this note',
          _valueString: {id: 'nested-note'}
        }]}
      };
      if (kind !== 'metadata-only') item.maxLength = kind === 'valid' ? 5 : 'bad';
      const questionnaire = {resourceType: 'Questionnaire', status: 'draft', title: 'Maximum length metadata', item: [
        item, {linkId: 'other', text: 'Other question', type: 'string'}
      ]};
      const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
      const acceptImport = async () => {
        if (kind === 'invalid') {
          await expect(review.locator('tbody tr')).toHaveCount(1);
          await review.getByRole('button', {name: 'Continue import', exact: true}).click();
        } else {
          await expect(review).toHaveCount(0);
        }
        await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
      };
      const downloadItems = async (stage: string) => {
        const downloading = page.waitForEvent('download');
        await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
        if (kind === 'invalid') {
          const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
          await expect(warning.locator('tbody tr')).toHaveCount(1);
          await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
        }
        const path = testInfo.outputPath(`${stage}.${version}.json`);
        await (await downloading).saveAs(path);
        expect(JSON.parse(await fs.readFile(path, 'utf8')).item).toEqual(questionnaire.item);
        return path;
      };
      await page.locator('input[type="file"]').setInputFiles({name: 'max-length-metadata.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(questionnaire))});
      await acceptImport();
      await downloadItems('unopened');
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, item.text);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(questionnaire.item);
      await (await PWUtils.getItemTextField(page)).fill('Length metadata edited');
      item.text = 'Length metadata edited';
      await PWUtils.clickTreeNode(page, 'Other question');
      await PWUtils.clickTreeNode(page, item.text);
      const output = await downloadItems('edited');
      const choosing = page.waitForEvent('filechooser');
      await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
      await (await choosing).setFiles(output);
      await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
      await acceptImport();
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, item.text);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(questionnaire.item);
      if (kind !== 'metadata-only') {
        await page.locator('lfb-restrictions tbody tr').getByRole('textbox').fill('8');
        item.maxLength = 8;
        expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(questionnaire.item);
      }
    });
  }
}

for (const version of ['R4', 'R5']) {
  test(`should preserve primitive metadata when opening questions and through ${version} editing, export, and reimport`, async ({page}, testInfo) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const fixture = await PWUtils.uploadFile(page, 'restriction-primitive-metadata.json');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);

    const downloadItems = async (name: string) => {
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const path = testInfo.outputPath(`${name}.${version}.json`);
      await (await downloading).saveAs(path);
      return {path, items: JSON.parse(await fs.readFile(path, 'utf8')).item};
    };
    expect((await downloadItems('before-opening')).items).toEqual(fixture.item);

    // Merely opening each question must preserve all metadata, including nested companions.
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const item of fixture.item) {
      await PWUtils.clickTreeNode(page, item.text);
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);
    }
    expect((await downloadItems('after-opening')).items).toEqual(fixture.item);

    const expected = structuredClone(fixture.item);
    const rows = page.locator('lfb-restrictions tbody tr');
    await PWUtils.clickTreeNode(page, 'Reference');
    await (await PWUtils.getItemTextField(page)).fill('Reference edited');
    expected[0].text = 'Reference edited';
    await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
    await rows.last().getByRole('textbox').fill('20');
    expected[0].maxLength = 20;
    const pattern = rows.filter({has: page.locator('option:checked', {hasText: 'Regex pattern'})}).getByRole('textbox');
    await pattern.fill('^[a-z]+$');
    expected[0].extension[0].valueString = '^[a-z]+$';

    await PWUtils.clickTreeNode(page, 'Score');
    await rows.filter({has: page.locator('option:checked', {hasText: 'Maximum value'})}).getByRole('textbox').fill('12');
    expected[1].extension[1].valueInteger = 12;
    await PWUtils.clickTreeNode(page, 'Decimal score');
    await rows.first().getByRole('textbox').fill('2.5');
    expected[2].extension[0].valueDecimal = 2.5;

    await PWUtils.clickTreeNode(page, 'Report');
    const mimeRows = rows.filter({has: page.locator('input[list]')});
    await mimeRows.first().locator('input[list]').fill('');
    expected[3].extension.splice(1, 1);
    await mimeRows.last().locator('input[list]').fill('image/jpeg');
    expected[3].extension[1].valueCode = 'image/jpeg';
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);

    const exported = await downloadItems('after-editing');
    expect(exported.items).toEqual(expected);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(exported.path);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    for (const item of expected) {
      await PWUtils.clickTreeNode(page, item.text);
    }
    expect((await downloadItems('after-reimport')).items).toEqual(expected);
  });
}
