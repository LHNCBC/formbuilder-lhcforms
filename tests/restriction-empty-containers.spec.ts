import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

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
