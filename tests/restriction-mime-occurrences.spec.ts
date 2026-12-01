import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

for (const action of ['clear', 'remove']) {
  test(`should preserve surviving MIME metadata after ${action} and through R4/R5 downloads`, async ({page}, testInfo) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const fixture = await PWUtils.uploadFile(page, 'restriction-mime-occurrences.json');
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    const restrictions = page.locator('lfb-restrictions');
    const mimeRows = restrictions.locator('tbody tr').filter({has: page.locator('input[list]')});
    await expect(mimeRows).toHaveCount(2);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).item).toEqual(fixture.item);
    if (action === 'clear') {
      await mimeRows.first().locator('input[list]').fill('');
    } else {
      await mimeRows.first().getByRole('button', {name: 'Remove this row', exact: true}).click();
      await PWUtils.clickDialogButton(page, {title: 'Confirm deletion'}, 'Delete');
    }
    const expected = structuredClone(fixture.item);
    expected[0].extension.splice(1, 1);
    const assertPreserved = async () => {
      for (const version of ['R4', 'R5']) {
        expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected);
      }
    };
    await assertPreserved();
    await mimeRows.last().locator('input[list]').fill('image/jpeg');
    expected[0].extension[1].valueCode = 'image/jpeg';
    await assertPreserved();

    if (action === 'clear') {
      // Reusing the cleared row must keep its own metadata rather than take PNG's metadata.
      await mimeRows.first().locator('input[list]').fill('application/pdf');
      expected[0].extension.splice(1, 0, fixture.item[0].extension[1]);
      await assertPreserved();
      await mimeRows.first().locator('input[list]').fill('');
      expected[0].extension.splice(1, 1);
      await assertPreserved();
    }
    await restrictions.getByRole('button', {name: 'Add new restriction', exact: true}).click();
    const added = restrictions.locator('tbody tr').last();
    await added.getByRole('combobox').first().selectOption({label: 'Mime type'});
    await added.locator('input[list]').fill('text/plain');
    expected[0].extension.push({url: 'http://hl7.org/fhir/StructureDefinition/mimeType', valueCode: 'text/plain'});
    await assertPreserved();
    await added.locator('input[list]').fill('text/csv');
    expected[0].extension[2].valueCode = 'text/csv';
    await assertPreserved();

    for (const version of ['R4', 'R5']) {
      const downloading = page.waitForEvent('download');
      await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
      const output = testInfo.outputPath(`mime-occurrences.${version}.json`);
      await (await downloading).saveAs(output);
      expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(expected);
    }
    // Reopening the editor must reconstruct associations from the surviving extensions.
    await PWUtils.clickMenuBarButton(page, 'Edit form attributes');
    await PWUtils.clickMenuBarButton(page, 'Edit questions');
    await assertPreserved();
  });
}
