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
 * Add an in-memory file as a contained Binary with the Add menu.
 *
 * @param page - Browser page displaying the form-level editor with advanced fields expanded.
 * @param name - File name.
 * @param mimeType - MIME type reported for the file.
 * @param buffer - File content.
 */
async function addBinaryFile(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', {name: 'Add contained resource'}).click();
  await page.getByRole('button', {name: 'Upload a binary (images, audio, video etc.) from a local file...', exact: true}).click();
  await (await chooserPromise).setFiles({name, mimeType, buffer});
}

/**
 * Import an in-memory Questionnaire with the Import menu, and show the advanced form-level fields.
 *
 * @param page - Browser page displaying the form-level editor.
 * @param questionnaire - Questionnaire to import.
 */
async function importQuestionnaire(page: Page, questionnaire: object): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await PWUtils.clickMenuBarDropdownItem(page, 'Import', 'Import from file...');
  await (await chooserPromise).setFiles({
    name: 'questionnaire.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(questionnaire))
  });
  await PWUtils.clickButton(page, null, 'Advanced fields');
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
        ['logo', `image/png, ${PNG_BYTES.length} B`],
        ['logo-2', `image/png, ${PNG_BYTES.length} B`],
        ['intro-sound', 'audio/mpeg, 2 KB'],
        ['clip', 'video/mp4, 1.5 KB'],
        ['data', 'application/octet-stream, 3 B']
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
      const viewButtons = table.getByRole('button', {name: 'View contained binary resource'});
      await expect(viewButtons).toHaveCount(4);
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});

      await viewButtons.nth(0).click();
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
      expect((await resourceDialog.locator('.binary-download').boundingBox())!.x).toBeCloseTo(valueLeft, 0);
      const download = resourceDialog.getByRole('link', {name: 'Download'});
      await expect(download).toHaveAttribute('href', `data:application/octet-stream;base64,${PNG_BASE64}`);
      await expect(download).toHaveAttribute('download', 'logo');
      await expect(resourceDialog).not.toContainText(PNG_BASE64);
      await expect(resourceDialog.locator('input, textarea')).toHaveCount(0);
      await expect(resourceDialog.getByRole('button', {name: 'Save and close'})).toHaveCount(0);
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();
      await expect(resourceDialog).toHaveCount(0);

      await viewButtons.nth(1).click();
      await expect(resourceDialog.locator('audio.binary-preview')).toHaveAttribute('src', 'data:audio/mpeg;base64,AQID');
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();

      await viewButtons.nth(2).click();
      await expect(resourceDialog.locator('video.binary-preview')).toHaveAttribute('src', 'data:video/mp4;base64,AQID');
      await resourceDialog.getByRole('button', {name: 'Close', exact: true}).last().click();

      await viewButtons.nth(3).click();
      await expect(resourceDialog.locator('.binary-preview')).toHaveCount(0);
      await expect(resourceDialog.locator('.binary-no-preview'))
        .toHaveText('No preview is available for this content type.');
      await expect(resourceDialog.getByRole('link', {name: 'Download'})).toHaveAttribute('download', 'document');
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

    test('rejects a file larger than 2 MB', async ({page}) => {
      await addBinaryFile(page, 'large.mp4', 'video/mp4', Buffer.alloc(2 * 1024 * 1024 + 1));

      const errorDialog = page.getByRole('dialog', {name: 'Unable to add binary file'});
      await expect(errorDialog).toContainText(
        'The file "large.mp4" is 2 MB. Files larger than 2 MB cannot be added as contained resources.'
      );
      await errorDialog.getByRole('button', {name: 'Close'}).last().click();
      await expect(getContainedTable(page).locator('tbody > tr')).toHaveCount(0);
    });

    test('edits the id after a warning', async ({page}) => {
      await addBinaryFile(page, 'logo.png', 'image/png', PNG_BYTES);
      await addBinaryFile(page, 'icon.png', 'image/png', PNG_BYTES);
      const table = getContainedTable(page);
      const resourceDialog = page.getByRole('dialog', {name: 'Contained Resource'});
      await table.getByRole('button', {name: 'View contained binary resource'}).first().click();

      await resourceDialog.getByRole('button', {name: 'Edit Id'}).click();
      const warning = page.getByRole('dialog', {name: 'Edit Id'});
      await expect(warning).toContainText('These references are not updated when the Id changes.');
      await warning.getByRole('button', {name: 'Edit Id'}).click();

      const idInput = resourceDialog.getByRole('textbox', {name: 'Id'});
      await expect(idInput).toHaveValue('logo');
      await idInput.fill('icon');
      await expect(resourceDialog.locator('.binary-id-error')).toHaveText('Id must be unique.');
      await idInput.fill('company-logo');
      await expect(resourceDialog.locator('.binary-id-error')).toHaveCount(0);
      await expect(resourceDialog.getByRole('link', {name: 'Download'})).toHaveAttribute('download', 'company-logo');
      await resourceDialog.getByRole('button', {name: 'Save and close'}).click();

      await expect(resourceDialog).toHaveCount(0);
      await expect(PWUtils.getTableCell(table, 1, 2)).toHaveText('company-logo');
      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.contained[0]).toEqual({
        resourceType: 'Binary', id: 'company-logo', contentType: 'image/png', data: PNG_BASE64
      });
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
    await expect(PWUtils.getTableCell(table, 1, 3)).toHaveText(`image/png, ${PNG_BYTES.length} B`);
    const r5 = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(r5.contained).toEqual([
      {resourceType: 'Binary', id: 'logo', contentType: 'image/png', data: PNG_BASE64}
    ]);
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
    await table.getByRole('button', {name: 'View contained binary resource'}).click();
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
});
