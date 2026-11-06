import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

for (const original of [[], '']) {
  const kind = original === '' ? 'empty string' : 'array';
  const message = original === '' ? 'MIME type cannot be empty.' : 'Enter a valid MIME type, such as application/pdf or image/png.';
  for (const version of ['R4', 'R5']) {
    test(`should preserve an imported MIME ${kind} and export warning after adding Maximum size in ${version}`, async ({page}, testInfo) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
      const mimeUrl = 'http://hl7.org/fhir/StructureDefinition/mimeType';
      const expected: any = {resourceType: 'Questionnaire', status: 'draft', title: `MIME ${kind} preservation`, item: [{
        linkId: 'file', text: 'Upload file', type: 'attachment', extension: [
          {url: mimeUrl, id: 'mime-invalid', valueCode: original, _valueCode: {id: 'invalid-metadata'}},
          {url: mimeUrl, id: 'mime-neighbor', valueCode: 'application/pdf', _valueCode: {id: 'neighbor-metadata'}}
        ]
      }]};
      await page.locator('input[type="file"]').setInputFiles({name: `mime-${kind}.json`, mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(expected))});
      const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
      const acceptImport = async () => {
        await expect(review.locator('tbody tr')).toHaveCount(1);
        await expect(review).toContainText(message);
        await review.getByRole('button', {name: 'Continue import', exact: true}).click();
        await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(expected.title);
      };
      await acceptImport();
      const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
      const downloadInvalid = async (stage: string) => {
        await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
        await expect(warning.locator('tbody tr')).toHaveCount(1);
        await expect(warning).toContainText(message);
        const downloading = page.waitForEvent('download');
        await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
        const output = testInfo.outputPath(`mime-${kind}-${stage}.${version}.json`);
        await (await downloading).saveAs(output);
        expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected.item);
        return output;
      };
      // Export before opening any question must still warn and preserve the imported value.
      await downloadInvalid('unopened');
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, 'Upload file');
      const rows = page.locator('lfb-restrictions tbody tr');
      const mimeInputs = rows.locator('input[list]');
      await expect(mimeInputs.first()).toHaveValue('');
      await expect(mimeInputs.first()).toHaveAttribute('aria-invalid', 'true');
      await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
      await rows.last().getByRole('combobox').selectOption({label: 'Maximum size'});
      await rows.last().getByRole('textbox').fill('1');
      await expect(rows.last().getByRole('combobox', {name: 'Maximum size unit'}).locator('option:checked')).toHaveText('KB');
      expected.item[0].extension.push({url: 'http://hl7.org/fhir/StructureDefinition/maxSize', valueDecimal: 1024});
      await expect(mimeInputs.first()).toHaveAttribute('aria-invalid', 'true');
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);

      const output = await downloadInvalid('edited');

      const choosing = page.waitForEvent('filechooser');
      await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
      await (await choosing).setFiles(output);
      await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
      await acceptImport();
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      await PWUtils.clickTreeNode(page, 'Upload file');
      await expect(mimeInputs.first()).toHaveValue('');
      await expect(mimeInputs.first()).toHaveAttribute('aria-invalid', 'true');
      await expect(mimeInputs.nth(1)).toHaveValue('application/pdf');

      await mimeInputs.first().fill('image/png');
      expected.item[0].extension[0].valueCode = 'image/png';
      await expect(mimeInputs.first()).not.toHaveAttribute('aria-invalid', 'true');
      const correctedDownloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      await expect(warning).toBeHidden();
      // Verify the corrected value without changing its identity or its neighbor's metadata.
      const correctedOutput = testInfo.outputPath(`mime-corrected.${version}.json`);
      await (await correctedDownloading).saveAs(correctedOutput);
      expect(JSON.parse(await fs.readFile(correctedOutput, 'utf8')).item).toEqual(expected.item);

      // Deliberate textbox clearing removes the corrected occurrence and its metadata.
      await mimeInputs.first().fill('');
      expected.item[0].extension.shift();
      await expect(mimeInputs.first()).not.toHaveAttribute('aria-invalid', 'true');
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    });
  }
}

test('should preserve invalid empty regex and MIME containers after import review until corrected', async ({page}, testInfo) => {
  await page.goto('/');
  await new MainPO(page).loadFLPage();
  const fixture = await PWUtils.uploadFile(page, 'restriction-empty-containers.json');
  const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
  const acceptImport = async () => {
    await expect(review).toContainText('Invalid restriction values will be preserved for correction after importing.');
    await expect(review.locator('tbody tr')).toHaveCount(4);
    await review.getByRole('button', {name: 'Continue import', exact: true}).click();
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
  };
  await acceptImport();

  // Reproduce the original loss without opening any question editor.
  for (const version of ['R4', 'R5']) {
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const warning = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
    await expect(warning.locator('tbody tr')).toHaveCount(4);
    const downloading = page.waitForEvent('download');
    await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
    const output = testInfo.outputPath(`empty-containers.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);

    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await acceptImport();
  }

  // Opening and making unrelated edits must keep the original JSON types and errors.
  await PWUtils.clickMenuBarButton(page, 'Edit questions');
  const rows = page.locator('lfb-restrictions tbody tr');
  const expected = structuredClone(fixture);
  for (const [index, item] of expected.item.entries()) {
    await PWUtils.clickTreeNode(page, item.text);
    await (await PWUtils.getItemTextField(page)).fill(item.text + ' edited');
    item.text += ' edited';
    for (const version of ['R4', 'R5']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
    }
    if (index === 2) {
      await expect(rows.locator('input[list]')).toHaveCount(3);
      await expect(rows.nth(0).locator('input[list]')).toHaveAttribute('aria-invalid', 'true');
      await expect(rows.nth(2).locator('input[list]')).toHaveAttribute('aria-invalid', 'true');
    } else {
      await expect(rows.first().getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    }
  }

  for (const item of expected.item.slice(0, 2)) {
    await PWUtils.clickTreeNode(page, item.text);
    await rows.first().getByRole('textbox').fill('^[A-Z]+$');
    item.extension[0].valueString = '^[A-Z]+$';
  }
  await PWUtils.clickTreeNode(page, expected.item[2].text);
  for (const index of [0, 2]) {
    await rows.nth(index).locator('input[list]').fill('image/png');
    expected.item[2].extension[index].valueCode = 'image/png';
  }
  await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  for (const version of ['R4', 'R5']) {
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
  }
});
