import {test, expect, Locator, Page} from '@playwright/test';
import {MainPO} from './po/main-po';
import {PWUtils} from './pw-utils';

const RENDERING_XHTML_URL = 'http://hl7.org/fhir/StructureDefinition/rendering-xhtml';
// A 1x1 pixel PNG image.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

/**
 * Get the Contained resources table of the form-level editor.
 *
 * @param page - Browser page displaying the form-level editor with advanced fields expanded.
 * @returns Table locator.
 */
function getContainedTable(page: Page): Locator {
  return PWUtils.getTableByFieldLabel(page.locator('lfb-form-fields'), 'Contained resources');
}

/**
 * Choose an in-memory file with the "Upload a binary" choice of the Add menu.
 *
 * @param page - Browser page displaying the form-level editor with advanced fields expanded.
 * @param name - File name.
 * @param mimeType - MIME type reported for the file.
 * @param buffer - File content.
 */
async function chooseBinaryFile(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', {name: 'Add contained resource'}).click();
  await page.getByRole('button', {name: 'Upload a binary (images, audio, video etc.) from a local file...', exact: true}).click();
  await (await chooserPromise).setFiles({name, mimeType, buffer});
}

/**
 * Add an in-memory file as a contained Binary with the Add menu, accepting it in the review
 * dialog with its default id or the given id.
 *
 * @param page - Browser page displaying the form-level editor with advanced fields expanded.
 * @param name - File name.
 * @param mimeType - MIME type reported for the file.
 * @param buffer - File content.
 * @param id - Id to enter in the review dialog; the default id is kept when omitted.
 */
async function addBinaryFile(page: Page, name: string, mimeType: string, buffer: Buffer, id?: string): Promise<void> {
  await chooseBinaryFile(page, name, mimeType, buffer);
  const reviewDialog = page.getByRole('dialog', {name: 'Contained Resource'});
  if(id !== undefined) {
    await reviewDialog.getByRole('textbox', {name: 'Id'}).fill(id);
  }
  await reviewDialog.getByRole('button', {name: 'Add', exact: true}).click();
  await expect(reviewDialog).toHaveCount(0);
}

/**
 * Get the vertical center of an element.
 *
 * @param locator - Element locator.
 * @returns Center y coordinate in pixels.
 */
async function centerY(locator: Locator): Promise<number> {
  const box = (await locator.boundingBox())!;
  return box.y + box.height / 2;
}

/**
 * Import an in-memory Questionnaire with the Import menu, and show the advanced form-level fields
 * unless asked not to, e.g. because the import shows a warning.
 *
 * @param page - Browser page displaying the form-level editor.
 * @param questionnaire - Questionnaire to import.
 * @param showAdvancedFields - Whether to show the advanced form-level fields after the import.
 */
async function importQuestionnaire(page: Page, questionnaire: object, showAdvancedFields = true): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
  await (await chooserPromise).setFiles({
    name: 'questionnaire.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(questionnaire))
  });
  if(showAdvancedFields) {
    await PWUtils.clickButton(page, null, 'Advanced fields');
  }
}

test.describe('Contained Binary resources', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    const mainPO = new MainPO(page);
    await mainPO.loadFLPage();
  });

  test.describe('added from local files', () => {
    test.beforeEach(async ({page}) => {
      await PWUtils.clickButton(page, null, 'Advanced fields');
    });

    test('lists the Add menu choices in order', async ({page}) => {
      await page.getByRole('button', {name: 'Add contained resource'}).click();
      await expect(page.locator('.array-add-menu .dropdown-menu.show').getByRole('button')).toHaveText([
        'Create ValueSet Resource...',
        'Upload a binary (images, audio, video etc.) from a local file...',
        'Upload any FHIR Resource from a local file...',
        'Import any FHIR Resource from a FHIR server...'
      ]);
    });

    test('adds image, audio, video and other files, and summarizes them in the table', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await addBinaryFile(page, 'intro sound.mp3', 'audio/mpeg', Buffer.alloc(2048, 1));
      await addBinaryFile(page, 'clip.mp4', 'video/mp4', Buffer.alloc(1536, 2));
      await addBinaryFile(page, 'data.bin', '', Buffer.from([1, 2, 3]));

      const table = getContainedTable(page);
      await expect(table.locator('tbody > tr')).toHaveCount(5);
      const expectedRows = [
        ['logo', `${PNG_BYTES.length} B, image/png`],
        ['logo-2', `${PNG_BYTES.length} B, image/png`],
        ['intro-sound', '2 KB, audio/mpeg'],
        ['clip', '1.5 KB, video/mp4'],
        ['data', '3 B, application/octet-stream']
      ];
      for(const [index, [id, display]] of expectedRows.entries()) {
        await expect(PWUtils.getTableCell(table, index + 1, 1)).toHaveText('Binary');
        await expect(PWUtils.getTableCell(table, index + 1, 2)).toHaveText(id);
        await expect(PWUtils.getTableCell(table, index + 1, 3)).toHaveText(display);
        await expect(PWUtils.getTableCell(table, index + 1, 4)).toHaveText('R5');
      }

      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained[0]).toEqual({
        resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64
      });
      expect(questionnaire.contained[4]).toEqual({
        resourceType: 'Binary', id: 'data', contentType: 'application/octet-stream', data: 'AQID'
      });
    });

    test('shows a read-only view with a preview and a download link', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await addBinaryFile(page, 'intro.mp3', 'audio/mpeg', Buffer.from([1, 2, 3]));
      await addBinaryFile(page, 'clip.mp4', 'video/mp4', Buffer.from([1, 2, 3]));
      await addBinaryFile(page, 'document.pdf', 'application/pdf', Buffer.from([1, 2, 3]));
      const table = getContainedTable(page);
      const editButtons = table.getByRole('button', {name: 'Edit contained binary resource'});
      await expect(editButtons).toHaveCount(4);
      await expect(table.getByRole('columnheader', {name: 'Title/Information'})).toBeVisible();
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});

      await editButtons.nth(0).click();
      await expect(resourceDialog.getByRole('heading', {name: 'Binary', exact: true})).toBeVisible();
      await expect(resourceDialog.locator('.binary-id')).toHaveText('logo');
      await expect(resourceDialog.locator('.binary-content-type')).toHaveText('image/png');
      await expect(resourceDialog.locator('.binary-size')).toHaveText(`${PNG_BYTES.length} B`);
      await expect(resourceDialog.locator('img.binary-preview'))
        .toHaveAttribute('src', `data:image/png;base64,${PNG_BASE64}`);
      await expect.poll(() => resourceDialog.locator('img.binary-preview')
        .evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
      // The inline id starts where the value text starts, inside its column's padding.
      const valueLeft = (await resourceDialog.locator('.binary-id').boundingBox())!.x;
      expect((await resourceDialog.locator('img.binary-preview').boundingBox())!.x).toBeCloseTo(valueLeft, 0);
      expect((await resourceDialog.locator('.binary-replace').boundingBox())!.x).toBeCloseTo(valueLeft, 0);
      // The Id label, value and Edit Id button are centered on one line.
      const editIdButton = resourceDialog.getByRole('button', {name: 'Edit Id'});
      const idCenter = await centerY(resourceDialog.locator('.binary-id'));
      expect(Math.abs(await centerY(editIdButton) - idCenter)).toBeLessThanOrEqual(1);
      expect(Math.abs(await centerY(resourceDialog.locator('dt').first()) - idCenter)).toBeLessThanOrEqual(1);
      // The button has a visible border without hovering.
      expect(await editIdButton.evaluate((button) => getComputedStyle(button).borderTopStyle)).toBe('solid');
      const download = resourceDialog.getByRole('link', {name: 'Download', exact: true});
      await expect(download).toHaveAttribute('href', `data:application/octet-stream;base64,${PNG_BASE64}`);
      await expect(download).toHaveAttribute('download', 'logo.png');
      await expect(resourceDialog.locator('.binary-replace, .binary-download, .binary-resource-download'))
        .toHaveText(['Replace', 'Download', 'Download as FHIR Binary Resource']);
      await expect(resourceDialog.getByRole('button', {name: 'Replace', exact: true}))
        .toHaveAccessibleDescription('Replace the file with another file, keeping the same Id.');
      await expect(download).toHaveAccessibleDescription('Download the file in its original format.');
      await expect(resourceDialog.getByRole('button', {name: 'Download as FHIR Binary Resource', exact: true}))
        .toHaveAccessibleDescription('Download this Binary Resource as a FHIR JSON file.');
      await download.hover();
      await expect(page.locator('.mat-mdc-tooltip')).toHaveText('Download the file in its original format.');
      await expect(resourceDialog.locator('.binary-intro')).toHaveCount(0);
      // The first row has a gap below the title bar.
      const titleBottom = await resourceDialog.locator('[mat-dialog-title]').evaluate((el) => el.getBoundingClientRect().bottom);
      const firstRowTop = await resourceDialog.locator('dt').first().evaluate((el) => el.getBoundingClientRect().top);
      expect(firstRowTop - titleBottom).toBeGreaterThanOrEqual(16);
      await expect(resourceDialog).not.toContainText(PNG_BASE64);
      await expect(resourceDialog.locator('input, textarea')).toHaveCount(0);
      await expect(resourceDialog.getByRole('button', {name: 'Save and close'})).toHaveCount(0);
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();
      await expect(resourceDialog).toHaveCount(0);

      await editButtons.nth(1).click();
      await expect(resourceDialog.locator('audio.binary-preview')).toHaveAttribute('src', 'data:audio/mpeg;base64,AQID');
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();

      await editButtons.nth(2).click();
      await expect(resourceDialog.locator('video.binary-preview')).toHaveAttribute('src', 'data:video/mp4;base64,AQID');
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();

      await editButtons.nth(3).click();
      await expect(resourceDialog.locator('.binary-preview')).toHaveCount(0);
      await expect(resourceDialog.locator('.binary-no-preview'))
        .toHaveText('No preview is available for this content type.');
      await expect(resourceDialog.getByRole('link', {name: 'Download', exact: true})).toHaveAttribute('download', 'document.pdf');
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();

      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained[0].data).toBe(PNG_BASE64);
    });

    test('deletes an unreferenced Binary', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      const table = getContainedTable(page);
      await expect(table.locator('tbody > tr')).toHaveCount(1);

      await table.locator('tbody > tr').first().getByRole('button', {name: 'Remove this row'}).click();
      const deleteConfirmation = page.getByRole('dialog', {name: 'Confirm deletion'});
      await deleteConfirmation.getByRole('button', {name: 'Delete'}).click();

      await expect(table.locator('tbody > tr')).toHaveCount(0);
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained).toBeUndefined();
    });

    test('rejects a file larger than 10 MB', async ({page}) => {
      await chooseBinaryFile(page, 'large.mp4', 'video/mp4', Buffer.alloc(10 * 1024 * 1024 + 1));

      const errorDialog = page.getByRole('dialog', {name: 'Unable to add binary file'});
      await expect(errorDialog).toContainText(
        'The file "large.mp4" is larger than 10 MB, the largest size that can be added as a contained resource.'
      );
      await errorDialog.getByRole('button', {name: 'Close'}).last().click();
      await expect(getContainedTable(page).locator('tbody > tr')).toHaveCount(0);
    });

    test('autosaves and restores a form larger than 5 MB', async ({page}) => {
      test.slow();
      // Three 2 MB files exceed the 5 MB quota of localStorage.
      for(const [index, name] of ['first.mp4', 'second.mp4', 'third.mp4'].entries()) {
        await addBinaryFile(page, name, 'video/mp4', Buffer.alloc(2 * 1024 * 1024, index + 1));
      }
      await expect.poll(async () =>
        (await PWUtils.getAutoSavedItem(page, 'fhirQuestionnaire'))?.contained?.length).toBe(3);
      const saved = await PWUtils.getAutoSavedItem(page, 'fhirQuestionnaire');
      expect(JSON.stringify(saved).length).toBeGreaterThan(5 * 1024 * 1024);
      await expect(page.getByRole('dialog', {name: 'Form not saved automatically'})).toHaveCount(0);

      await page.reload();
      await new MainPO(page).assertLFormsLoaded();
      await page.getByLabel('Would you like to start from where you left off before?').click();
      await page.getByRole('button', {name: 'Continue'}).click();

      await expect.poll(async () => (await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5')).contained
        ?.map((resource: any) => [resource.id, resource.data?.length]))
        .toEqual(saved.contained.map((resource: any) => [resource.id, resource.data.length]));
    });

    test('edits the id after a warning', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await addBinaryFile(page, 'icon.png', 'image/png', PNG_BYTES);
      const table = getContainedTable(page);
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
      await table.getByRole('button', {name: 'Edit contained binary resource'}).first().click();

      await resourceDialog.getByRole('button', {name: 'Edit Id'}).click();
      const warning = page.getByRole('dialog', {name: 'Edit Id'});
      await expect(warning).toContainText('These references are not updated when the Id changes.');
      await warning.getByRole('button', {name: 'Edit Id'}).click();

      const idInput = resourceDialog.getByRole('textbox', {name: 'Id'});
      await expect(idInput).toHaveValue('logo');
      const save = resourceDialog.getByRole('button', {name: 'Save and close'});
      await expect(idInput).toHaveClass(/\bpx-1\b/);
      await idInput.clear();
      await expect(save).toBeDisabled();
      await idInput.fill('icon');
      await expect(resourceDialog.locator('.binary-id-error')).toHaveText('Id must be unique.');
      await idInput.press('Tab');
      await expect(idInput).toHaveCSS('outline-style', 'solid');
      await expect(idInput).toHaveCSS('outline-color', 'rgb(255, 0, 0)');
      await expect(save).toBeDisabled();
      await idInput.fill('company-logo');
      await expect(resourceDialog.locator('.binary-id-error')).toHaveCount(0);
      await expect(save).toBeEnabled();
      await expect(resourceDialog.getByRole('link', {name: 'Download', exact: true})).toHaveAttribute('download', 'company-logo.png');
      await save.click();

      await expect(resourceDialog).toHaveCount(0);
      await expect(PWUtils.getTableCell(table, 1, 2)).toHaveText('company-logo');
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained[0]).toEqual({
        resourceType: 'Binary', id: 'company-logo', contentType: 'image/png', data: PNG_BASE64
      });
    });

    test('assigns the id when a file is added, and adds nothing when canceled', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await chooseBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      const reviewDialog = page.getByRole('dialog', {name: 'Contained Resource'});
      await expect(reviewDialog.locator('.binary-intro')).toHaveCount(0);
      const idInput = reviewDialog.getByRole('textbox', {name: 'Id'});
      await expect(idInput).toHaveValue('logo-2');
      await expect(reviewDialog.locator('img.binary-preview')).toBeVisible();
      await expect(reviewDialog.locator('.binary-replace, .binary-download, .binary-resource-download'))
        .toHaveText(['Download as FHIR Binary Resource']);
      await idInput.fill('logo');
      await expect(reviewDialog.locator('.binary-id-error')).toHaveText('Id must be unique.');
      const add = reviewDialog.getByRole('button', {name: 'Add', exact: true});
      await expect(add).toBeDisabled();
      await idInput.fill('company-logo');
      await expect(add).toBeEnabled();
      await add.click();
      await expect(reviewDialog).toHaveCount(0);

      await chooseBinaryFile(page, 'other.png', 'image/png', PNG_BYTES);
      await reviewDialog.getByRole('button', {name: 'Cancel', exact: true}).click();
      await expect(reviewDialog).toHaveCount(0);

      const table = getContainedTable(page);
      await expect(table.locator('tbody > tr')).toHaveCount(2);
      await expect(PWUtils.getTableCell(table, 2, 2)).toHaveText('company-logo');
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained.map((resource) => resource.id)).toEqual(['logo', 'company-logo']);
    });

    test('replaces the file in place, keeping the id', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      const table = getContainedTable(page);
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
      await table.getByRole('button', {name: 'Edit contained binary resource'}).click();

      const chooserPromise = page.waitForEvent('filechooser');
      await resourceDialog.getByRole('button', {name: 'Replace', exact: true}).click();
      await (await chooserPromise).setFiles({name: 'intro.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from([1, 2, 3])});
      await expect(resourceDialog.locator('audio.binary-preview')).toHaveAttribute('src', 'data:audio/mpeg;base64,AQID');
      await expect(resourceDialog.locator('.binary-id')).toHaveText('logo');
      await expect(resourceDialog.locator('.binary-content-type')).toHaveText('audio/mpeg');
      await resourceDialog.getByRole('button', {name: 'Save and close'}).click();

      await expect(resourceDialog).toHaveCount(0);
      await expect(PWUtils.getTableCell(table, 1, 2)).toHaveText('logo');
      await expect(PWUtils.getTableCell(table, 1, 3)).toHaveText('3 B, audio/mpeg');
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained).toEqual([
        {resourceType: 'Binary', id: 'logo', contentType: 'audio/mpeg', data: 'AQID'}
      ]);
    });

    test('downloads the Binary as a FHIR Binary Resource', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
      await getContainedTable(page).getByRole('button', {name: 'Edit contained binary resource'}).click();

      const downloadPromise = page.waitForEvent('download');
      await resourceDialog.getByRole('button', {name: 'Download as FHIR Binary Resource', exact: true}).click();
      const download = await downloadPromise;

      expect(download.suggestedFilename()).toBe('logo.json');
      const stream = await download.createReadStream();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk as Buffer);
      }
      expect(JSON.parse(Buffer.concat(chunks).toString('utf8'))).toEqual({
        resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64
      });
    });

    test('keeps the table within the page margin and shows no Status column', async ({page}) => {
      const longName = 'Sample-Presentation-With-A-Very-Long-File-Name-For-Layout-Test';
      const longType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      await addBinaryFile(page, `${longName}.pptx`, longType, Buffer.from([1, 2, 3]));
      await addBinaryFile(page, `${longName}.pptx`, longType, Buffer.from([1, 2, 3]));
      await addBinaryFile(page, `${longName}.pptx`, longType, Buffer.from([1, 2, 3]));

      const table = getContainedTable(page);
      await expect(table.locator('thead th').filter({hasText: 'Status'})).toHaveCount(0);
      await expect(PWUtils.getTableCell(table, 1, 3)).toHaveText(`3 B, ${longType}`);
      const tableBox = (await table.boundingBox())!;
      const usageContextBox = (await PWUtils.getTableByFieldLabel(page.locator('lfb-form-fields'), 'Usage Context').boundingBox())!;
      expect(tableBox.x + tableBox.width).toBeLessThanOrEqual(usageContextBox.x + usageContextBox.width + 1);
      for(const row of await table.locator('tbody > tr').all()) {
        const rowBox = (await row.boundingBox())!;
        expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(tableBox.x + tableBox.width + 1);
      }
    });

    test('exports Binary.content in STU3 and Binary.data in R4', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);

      const stu3 = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'STU3');
      expect(stu3.contained).toEqual([
        {resourceType: 'Binary', id: 'logo', contentType: 'image/png', content: PNG_BASE64}
      ]);
      const r4 = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
      expect(r4.contained).toEqual([
        {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64}
      ]);
    });
  });

  test('removes the prior absence marker when a missing payload is replaced', async ({page}) => {
    const note = {url: 'urn:example:note', valueString: 'Retained'};
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire', status: 'draft',
      contained: [{
        resourceType: 'Binary', id: 'masked-file', contentType: 'text/plain',
        _data: {extension: [
          {url: 'http://hl7.org/fhir/StructureDefinition/data-absent-reason', valueCode: 'masked'},
          note
        ]}
      }]
    });
    const dialog = page.getByRole('dialog', {name: 'Contained Resource'});
    await getContainedTable(page).getByRole('button', {name: 'Edit contained binary resource'}).click();
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', {name: 'Replace', exact: true}).click();
    await (await chooser).setFiles({name: 'document.txt', mimeType: 'text/plain', buffer: Buffer.from('present')});
    await dialog.getByRole('button', {name: 'Save and close'}).click();
    await expect(dialog).toHaveCount(0);

    const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(questionnaire.contained).toEqual([{
      resourceType: 'Binary', id: 'masked-file', contentType: 'text/plain',
      data: 'cHJlc2VudA==', _data: {extension: [note]}
    }]);
  });

  test('imports an STU3 Binary.content as Binary.data', async ({page}) => {
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      meta: {profile: ['http://hl7.org/fhir/3.0/StructureDefinition/Questionnaire']},
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'logo', contentType: 'image/png', content: PNG_BASE64}],
      item: [{linkId: 'q1', type: 'display', text: 'Logo'}]
    });

    const table = getContainedTable(page);
    await expect(table.locator('tbody > tr')).toHaveCount(1);
    await expect(PWUtils.getTableCell(table, 1, 3)).toHaveText(`${PNG_BYTES.length} B, image/png`);
    const r5 = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(r5.contained).toEqual([
      {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64}
    ]);
  });

  test('previews a media type with parameters', async ({page}) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="1"/>';
    const svgBase64 = Buffer.from(svg).toString('base64');
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'logo', contentType: 'image/svg+xml; charset=utf-8', data: svgBase64}]
    });
    const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
    await getContainedTable(page).getByRole('button', {name: 'Edit contained binary resource'}).click();

    await expect(resourceDialog.locator('.binary-content-type')).toHaveText('image/svg+xml; charset=utf-8');
    await expect(resourceDialog.locator('img.binary-preview'))
      .toHaveAttribute('src', `data:image/svg+xml;base64,${svgBase64}`);
    await expect.poll(() => resourceDialog.locator('img.binary-preview')
      .evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
    await expect(resourceDialog.locator('.binary-no-preview')).toHaveCount(0);
  });

  test('warns about different content and data values until the file is replaced', async ({page}) => {
    const conflicting = {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64, content: 'AQID'};
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire']},
      status: 'draft',
      contained: [conflicting]
    }, false);
    const importWarning = page.getByRole('dialog', {name: 'Conflicting Binary content'});
    await expect(importWarning).toContainText('Binary #logo');
    await expect(importWarning).toContainText('which is not valid FHIR');
    await importWarning.getByRole('button', {name: 'Close'}).last().click();
    await expect(importWarning).toHaveCount(0);
    await PWUtils.clickButton(page, null, 'Advanced fields');
    for(const version of ['R5', 'R4', 'STU3']) {
      expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, version)).contained, version).toEqual([conflicting]);
    }

    await PWUtils.clickMenuBarDropdownItem(page, 'Export', 'Export to file in FHIR R4 format');
    const exportWarning = page.getByRole('dialog', {name: 'Contained resource compatibility'});
    await expect(exportWarning).toContainText('Binary #logo');
    await exportWarning.getByRole('button', {name: 'Cancel'}).click();
    await expect(exportWarning).toHaveCount(0);

    const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
    await getContainedTable(page).getByRole('button', {name: 'Edit contained binary resource'}).click();
    await expect(resourceDialog.locator('.binary-conflict-warning')).toContainText('The preview uses data.');
    await expect(resourceDialog.locator('img.binary-preview'))
      .toHaveAttribute('src', `data:image/png;base64,${PNG_BASE64}`);
    const chooserPromise = page.waitForEvent('filechooser');
    await resourceDialog.getByRole('button', {name: 'Replace', exact: true}).click();
    // Use bytes other than the old content ('AQID'), so that a leftover content field would not
    // be dropped as a duplicate of the new data.
    await (await chooserPromise).setFiles({name: 'intro.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from([4, 5, 6])});
    await expect(resourceDialog.locator('.binary-conflict-warning')).toHaveCount(0);
    await resourceDialog.getByRole('button', {name: 'Save and close'}).click();
    await expect(resourceDialog).toHaveCount(0);

    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'STU3')).contained).toEqual([
      {resourceType: 'Binary', id: 'logo', contentType: 'audio/mpeg', content: 'BAUG'}
    ]);
    expect((await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4')).contained).toEqual([
      {resourceType: 'Binary', id: 'logo', contentType: 'audio/mpeg', data: 'BAUG'}
    ]);
    // A warning dialog would block the download and fail this wait.
    const exportItem = await PWUtils.getMenuBarDropDownItem(page, 'Export', 'Export to file in FHIR R4 format');
    await Promise.all([page.waitForEvent('download'), exportItem.click()]);
    await expect(exportWarning).toHaveCount(0);
  });

  test('warns when a single Binary with different content and data values is uploaded', async ({page}) => {
    await PWUtils.clickButton(page, null, 'Advanced fields');
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', {name: 'Add contained resource'}).click();
    await page.getByRole('button', {name: 'Upload any FHIR Resource from a local file...', exact: true}).click();
    await (await chooserPromise).setFiles({
      name: 'logo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(
        {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64, content: 'AQID'}))
    });

    const confirmation = page.getByRole('dialog', {name: 'Normalize contained resource'});
    await expect(confirmation).toContainText('Binary #logo');
    await expect(confirmation).toContainText('which is not valid FHIR');
    await expect(confirmation).toContainText('The source file will not be changed.');
  });

  test('asks for confirmation before leaving until the autosave is written', async ({page}) => {
    await expect.poll(() => PWUtils.getAutoSavedItem(page, 'fhirQuestionnaire')).not.toBeNull();
    await PWUtils.holdAutosaveWrites(page);
    await new MainPO(page).titleLocator.fill('Latest title');
    await expect.poll(() => PWUtils.hasPendingAutosaveWrites(page)).toBe(true);

    const dialogPromise = page.waitForEvent('dialog');
    await page.close({runBeforeUnload: true});
    const dialog = await dialogPromise;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    expect(page.isClosed()).toBe(false);

    await PWUtils.releaseAutosaveWrites(page);
    await expect.poll(() => PWUtils.hasPendingAutosaveWrites(page)).toBe(false);
    expect((await PWUtils.getAutoSavedItem(page, 'fhirQuestionnaire')).title).toBe('Latest title');
    const laterDialogs: string[] = [];
    page.on('dialog', (laterDialog) => {
      laterDialogs.push(laterDialog.type());
      laterDialog.accept();
    });
    await Promise.all([page.waitForEvent('close'), page.close({runBeforeUnload: true})]);
    expect(laterDialogs).toEqual([]);
  });

  test('blocks deleting a Binary used as an image in an item text', async ({page}) => {
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64}],
      item: [{
        linkId: 'q1',
        type: 'display',
        text: 'Logo',
        _text: {extension: [{url: RENDERING_XHTML_URL, valueString: '<p>Logo: <img src="#logo" alt="Logo"/></p>'}]}
      }]
    });

    const table = getContainedTable(page);
    const row = table.locator('tbody > tr').first();
    await row.getByRole('button', {name: 'Remove this row'}).click();

    const inUseDialog = page.getByRole('dialog', {name: 'Contained resource is in use'});
    await expect(inUseDialog).toContainText(
      `The contained resource #logo is referenced at Questionnaire.item.where(linkId='q1')._text` +
      `.extension('${RENDERING_XHTML_URL}').valueString and cannot be deleted.`
    );
    await inUseDialog.getByRole('button', {name: 'Close', exact: true}).last().click();
    await expect(table.locator('tbody > tr')).toHaveCount(1);
  });

  test('blocks changing the id of a Binary used as an image in an item text', async ({page}) => {
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64}],
      item: [{
        linkId: 'q1',
        type: 'display',
        text: 'Logo',
        _text: {extension: [{url: RENDERING_XHTML_URL, valueString: '<img src="#logo"/>'}]}
      }]
    });
    const table = getContainedTable(page);
    const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
    await table.getByRole('button', {name: 'Edit contained binary resource'}).click();
    await resourceDialog.getByRole('button', {name: 'Edit Id'}).click();
    await page.getByRole('dialog', {name: 'Edit Id'}).getByRole('button', {name: 'Edit Id'}).click();
    await resourceDialog.getByRole('textbox', {name: 'Id'}).fill('company-logo');
    await resourceDialog.getByRole('button', {name: 'Save and close'}).click();

    const errorDialog = page.getByRole('dialog', {name: 'Fix errors'});
    await expect(errorDialog).toContainText(
      `Id cannot be changed because #logo is referenced by Questionnaire.item.where(linkId='q1')._text` +
      `.extension('${RENDERING_XHTML_URL}').valueString. Remove the reference first.`
    );
    await errorDialog.getByRole('button', {name: 'OK'}).click();
    await expect(resourceDialog).toHaveCount(1);

    await resourceDialog.getByRole('button', {name: 'Discard changes'}).click();
    await page.getByRole('dialog', {name: 'Confirm'}).getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(resourceDialog).toHaveCount(0);
    await expect(PWUtils.getTableCell(table, 1, 2)).toHaveText('logo');
  });

  test('blocks changing the id of a Binary that references itself', async ({page}) => {
    const sourceUrl = 'http://example.org/source';
    await importQuestionnaire(page, {
      resourceType: 'Questionnaire',
      status: 'draft',
      contained: [{
        resourceType: 'Binary',
        id: 'logo',
        contentType: 'image/png',
        data: PNG_BASE64,
        _data: {extension: [{url: sourceUrl, valueReference: {reference: '#logo'}}]}
      }]
    });
    const table = getContainedTable(page);
    const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
    await table.getByRole('button', {name: 'Edit contained binary resource'}).click();
    await resourceDialog.getByRole('button', {name: 'Edit Id'}).click();
    await page.getByRole('dialog', {name: 'Edit Id'}).getByRole('button', {name: 'Edit Id'}).click();
    await resourceDialog.getByRole('textbox', {name: 'Id'}).fill('renamed');
    await resourceDialog.getByRole('button', {name: 'Save and close'}).click();

    const errorDialog = page.getByRole('dialog', {name: 'Fix errors'});
    await expect(errorDialog).toContainText(
      `Id cannot be changed because #logo is referenced by Questionnaire.contained.where(id='logo')` +
      `._data.extension('${sourceUrl}').valueReference.reference. Remove the reference first.`
    );
    await errorDialog.getByRole('button', {name: 'OK'}).click();
    await resourceDialog.getByRole('button', {name: 'Discard changes'}).click();
    await page.getByRole('dialog', {name: 'Confirm'}).getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(resourceDialog).toHaveCount(0);
    await expect(PWUtils.getTableCell(table, 1, 2)).toHaveText('logo');
  });
});
