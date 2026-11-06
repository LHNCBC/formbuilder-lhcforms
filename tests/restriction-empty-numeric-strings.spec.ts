import {test, expect, Locator} from '@playwright/test';
import fs from 'node:fs/promises';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const labels = ['Maximum value', 'Minimum value', 'Maximum value', 'Minimum value', 'Maximum length', 'Minimum length', 'Maximum size'];

for (const kind of ['strings', 'arrays']) {
  test.describe(`Imported empty numeric ${kind}`, () => {
    const fixtureName = `restriction-empty-numeric-${kind}.json`;
    const message = (name: string) => `${name} must be a JSON number, but the imported value is ${kind === 'arrays' ? 'an object or list' : 'text'}. Re-enter the value to correct it.`;
    async function expectIssues(host: Locator) {
      await expect(host.locator('tbody td:last-child')).toHaveText(labels.map(name => kind === 'arrays' ? `${name} cannot be empty.` : message(name)));
    }

    test.beforeEach(async ({page}) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
    });

    for (const version of ['R4', 'R5']) {
      test(`should review and preserve empty numeric ${kind} through ${version} import, Preview, export, and reimport`, async ({page}, testInfo) => {
        const fixture = await PWUtils.readJSONFile(fixtureName);
        fixture.meta = {profile: [`http://hl7.org/fhir/${version === 'R4' ? '4.0' : '5.0'}/StructureDefinition/Questionnaire`]};
        await page.locator('input[type="file"]').setInputFiles({name: fixtureName,
          mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture))});
        const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
        await expectIssues(review);
        await expect(review).toContainText('Invalid restriction values will be preserved for correction after importing.');
        await review.getByRole('button', {name: 'Continue import', exact: true}).click();
        await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);

        await PWUtils.clickMenuBarButton(page, 'Preview');
        const preview = page.locator('lfb-preview-dlg');
        const warning = preview.locator('.preview-restriction-warning');
        await warning.getByRole('button', {name: 'Show issues', exact: true}).click();
        await expectIssues(warning);
        await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
        await preview.getByRole('tab', {name: `${version} Version`, exact: true}).click();
        await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
        expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(fixture.item);
        await preview.getByRole('button', {name: 'Close', exact: true}).click();

        await PWUtils.clickMenuBarDropdownItem(page, 'Export', `Export to file in FHIR ${version} format`);
        const exportReview = page.getByRole('dialog', {name: 'Invalid restrictions', exact: true});
        await expectIssues(exportReview);
        const downloading = page.waitForEvent('download');
        await exportReview.getByRole('button', {name: 'Export anyway', exact: true}).click();
        const output = testInfo.outputPath(`empty-numeric-${kind}.${version}.json`);
        await (await downloading).saveAs(output);
        expect(JSON.parse(await fs.readFile(output, 'utf8')).item).toEqual(fixture.item);

        const choosing = page.waitForEvent('filechooser');
        await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
        await (await choosing).setFiles(output);
        await PWUtils.clickDialogButton(page, {title: 'Replace existing form?'}, 'Continue');
        await expectIssues(review);
        await review.getByRole('button', {name: 'Continue import', exact: true}).click();
        await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(fixture.title);
        expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(fixture.item);
      });
    }

    test('should retain imported blank errors during unrelated edits and allow correction and deliberate clearing', async ({page}) => {
      test.setTimeout(60000);
      const expected = await PWUtils.uploadFile(page, fixtureName);
      const review = page.getByRole('dialog', {name: 'Review restriction issues', exact: true});
      await expectIssues(review);
      await review.getByRole('button', {name: 'Continue import', exact: true}).click();
      await PWUtils.clickMenuBarButton(page, 'Edit questions');
      const rows = page.locator('lfb-restrictions tbody tr');
      const rowFor = (label: string) => rows.filter({has: page.locator('option:checked', {hasText: label})});
      const cases = [
        [{label: 'Minimum value', value: '0'}, {label: 'Maximum value', value: '10'}],
        [{label: 'Minimum value', value: '0.5'}, {label: 'Maximum value', value: '10.5'}],
        [{label: 'Maximum length', value: '20'}, {label: 'Minimum length', value: '2'}],
        [{label: 'Maximum size', value: '1'}]
      ];
      const assertItems = async () => {
        for (const version of ['R4', 'R5']) {
          expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).item).toEqual(expected.item);
        }
      };

      for (const [index, item] of expected.item.entries()) {
        await PWUtils.clickTreeNode(page, item.text);
        for (const field of cases[index]) {
          const row = rowFor(field.label);
          await expect(row.getByRole('textbox')).toHaveValue('');
          await expect(row.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
          await expect(row.locator('[role="alert"]')).toHaveText(message(field.label));
        }
        await (await PWUtils.getItemTextField(page)).fill(item.text + ' edited');
        item.text += ' edited';
        if (index < 2) {
          await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
          await rows.last().getByRole('combobox').selectOption({label: 'Maximum length'});
          await rows.last().getByRole('textbox').fill('8');
          item.maxLength = 8;
        }
        if (index === 2) {
          // Adding a regex must not interpret the blank Maximum length display as removal.
          await page.getByRole('button', {name: 'Add new restriction', exact: true}).click();
          await rows.last().getByRole('combobox').selectOption({label: 'Regex pattern'});
          await rows.last().getByRole('textbox').fill('[A-Za-z]+');
          item.extension.push({url: 'http://hl7.org/fhir/StructureDefinition/regex', valueString: '[A-Za-z]+'});
        }
        await assertItems();
      }

      // Reload each question after unrelated edits: the imported type marker must survive.
      for (const [index, fields] of cases.entries()) {
        await PWUtils.clickTreeNode(page, expected.item[index].text);
        for (const field of fields) {
          await expect(rowFor(field.label).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
          await expect(rowFor(field.label).locator('[role="alert"]')).toHaveText(message(field.label));
        }
      }

      for (const [index, fields] of cases.entries()) {
        await PWUtils.clickTreeNode(page, expected.item[index].text);
        for (const [fieldIndex, field] of fields.entries()) {
          const input = rowFor(field.label).getByRole('textbox');
          await input.fill(field.value);
          await expect(input).not.toHaveAttribute('aria-invalid', 'true');
          if (field.label === 'Maximum length') expected.item[index].maxLength = 20;
          else {
            const extension = expected.item[index].extension[index === 2 ? 0 : fieldIndex];
            const key = Object.keys(extension).find(key => key.startsWith('value'));
            extension[key] = index === 3 ? 1024 : Number(field.value);
          }
          await assertItems();
        }
      }
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);

      // Clearing a textbox after entering a value removes the restriction, rather than importing another invalid string.
      for (const [index, fields] of cases.entries()) {
        await PWUtils.clickTreeNode(page, expected.item[index].text);
        for (const field of fields) {
          const row = rowFor(field.label);
          await row.getByRole('textbox').fill('');
          await expect(row.locator('[aria-invalid="true"]')).toHaveCount(0);
          if (field.label === 'Maximum length') delete expected.item[index].maxLength;
          else {
            const operator = {'Minimum value': 'minValue', 'Maximum value': 'maxValue', 'Minimum length': 'minLength', 'Maximum size': 'maxSize'}[field.label];
            expected.item[index].extension = expected.item[index].extension.filter(extension => !extension.url.endsWith('/' + operator));
            if (!expected.item[index].extension.length) delete expected.item[index].extension;
          }
          await assertItems();
        }
      }
      await expect(page.locator('tree-root fa-icon#error')).toHaveCount(0);
    });
  });
}
