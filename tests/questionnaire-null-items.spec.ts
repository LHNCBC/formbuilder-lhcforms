import {test, expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

for (const sourceVersion of ['R4', 'R5']) {
  for (const nested of [false, true]) {
    test(`should import ${sourceVersion} ${nested ? 'nested' : 'root'} null item properties and omit them from Preview and exports`, async ({page}, testInfo) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
      const fixtureName = `questionnaire-null-${nested ? 'nested' : 'root'}-item.json`;
      const source = await PWUtils.readJSONFile(fixtureName);
      source.meta = {profile: [`http://hl7.org/fhir/${sourceVersion === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]};
      const expectedItems = nested ? source.item.map(({item, ...question}) => question) : undefined;
      await page.locator('input[type="file"]').setInputFiles({
        name: fixtureName, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(source))
      });
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(source.title);
      await expect(page.locator('ngb-modal-window')).not.toBeAttached();

      await PWUtils.clickMenuBarButton(page, 'Preview');
      const preview = page.locator('lfb-preview-dlg');
      await expect(preview).toBeVisible();
      await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
      await preview.getByRole('tab', {name: 'R5 Version', exact: true}).click();
      await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
      const previewQuestionnaire = JSON.parse(await PWUtils.getClipboardContent(page));
      expect(previewQuestionnaire.item).toEqual(expectedItems);
      await preview.getByRole('button', {name: 'Close', exact: true}).click();

      for (const version of ['R4', 'R5']) {
        const downloading = page.waitForEvent('download');
        await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
        const output = testInfo.outputPath(`cleaned.${version}.json`);
        await (await downloading).saveAs(output);
        const exported = JSON.parse(await fs.readFile(output, 'utf8'));
        expect(exported.title).toBe(source.title);
        expect(exported.item).toEqual(expectedItems);
      }
    });
  }
}
