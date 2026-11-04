import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

for (const version of ['R4', 'R5']) {
  test(`should retain valid whitespace regex patterns through edits, Preview, ${version} download, and reimport`, async ({page}, testInfo) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const fixture = await PWUtils.uploadFile(page, 'restriction-regex-whitespace.json');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);

    // Preview before opening an item must preserve unvisited patterns without a warning.
    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    await expect(preview.locator('.preview-restriction-warning')).toHaveCount(0);
    await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
    await preview.getByRole('tab', {name: `${version} Version`, exact: true}).click();
    await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
    expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(fixture.item);
    await preview.getByRole('button', {name: 'Close', exact: true}).click();

    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const rows = page.locator('lfb-restrictions tbody tr');
    const patternRow = rows.filter({has: page.locator('option:checked', {hasText: 'Regex pattern'})});
    const input = patternRow.getByRole('textbox');
    await expect(input).toHaveValue(' ');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await (await PWUtils.getItemTextField(page)).fill('Space pattern edited');
    const expected = structuredClone(fixture.item);
    expected[0].text = 'Space pattern edited';
    await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
    await rows.last().getByRole('textbox').fill('4');
    expected[0].maxLength = 4;
    await expect(input).toHaveValue(' ');
    await PWUtils.clickTreeNode(page, 'Tab pattern');
    await expect(input).toHaveValue('\t');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);

    const downloading = page.waitForEvent('download');
    await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
    const output = testInfo.outputPath(`regex-whitespace.${version}.json`);
    await (await downloading).saveAs(output);
    expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected);
    const choosing = page.waitForEvent('filechooser');
    await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
    await (await choosing).setFiles(output);
    await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
    await expect(page.locator('lfb-restriction-import-dlg')).toHaveCount(0);
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await PWUtils.clickTreeNode(page, 'Space pattern edited');
    await expect(input).toHaveValue(' ');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);

    // An actual empty string still removes the restriction when the author clears it.
    await input.fill('');
    delete expected[0].extension;
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);
    await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
  });
}
