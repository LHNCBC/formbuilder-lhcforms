import {Page, test, expect} from '@playwright/test';
import {MainPO} from "./po/main-po";
import {PWUtils} from "./pw-utils";
import {
  EXTENSION_URL_CHOICE_ORIENTATION,
  EXTENSION_URL_COLUMN_COUNT,
  EXTENSION_URL_COLUMN_COUNT_LEGACY,
  EXTENSION_URL_MAX_SIZE,
  EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MIME_TYPE,
  EXTENSION_URL_MIN_LENGTH,
  EXTENSION_URL_MIN_VALUE,
  EXTENSION_URL_QUESTIONNAIRE_UNIT,
  EXTENSION_URL_ENTRY_FORMAT,
  EXTENSION_URL_REGEX,
  EXTENSION_URL_RENDERING_STYLE
} from '../src/app/lib/constants/constants';

const EXTENSION_URL_REPLACES = 'http://hl7.org/fhir/StructureDefinition/replaces';
const RESTRICTION_EXTENSION_URLS = [
  EXTENSION_URL_MIN_LENGTH,
  EXTENSION_URL_REGEX,
  EXTENSION_URL_MIN_VALUE,
  EXTENSION_URL_MAX_VALUE,
  EXTENSION_URL_MAX_SIZE,
  EXTENSION_URL_MIME_TYPE
];
const CHOICE_LAYOUT_EXTENSION_FIELDS = [
  {url: EXTENSION_URL_CHOICE_ORIENTATION, fieldName: 'Choice orientation'},
  {url: EXTENSION_URL_COLUMN_COUNT, fieldName: 'Column count'},
  {url: EXTENSION_URL_COLUMN_COUNT_LEGACY, fieldName: 'Column count'}
];


/**
 * Create a basic form-level extension through the extension editor.
 * @param page - Playwright page containing Form Builder.
 */
async function assertCreateExtension(page: Page) {
  const addBtn = page.getByRole('button', {name: 'Add new extension'}).first();
  await expect(addBtn).toBeVisible();
  await addBtn.click();
  const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
  await expect(formLoc).toBeVisible();
  await formLoc.getByLabel('Url', {exact: true}).fill('http://example.org');
  await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use a value type', formLoc)).toBeChecked();
  await expect(PWUtils.getRadioButton(page, 'Value Type Category', 'Primitive type', formLoc)).toBeChecked();
  await expect(formLoc.getByRole('combobox', {name: 'Primitive Type'})).toHaveValue(/valueString/);
  await formLoc.getByText('Value string').fill('Test extension value');
  await page.getByRole('button', {name: 'Save and close'}).first().click();
}

/**
 * Add and save a primitive-valued form-level extension.
 * @param page - Playwright page containing Form Builder.
 * @param url - Extension URL to enter.
 * @param valueType - FHIR value[x] property to select.
 * @param value - Primitive value to enter.
 */
async function addPrimitiveExtension(page: Page, url: string, valueType: string, value: string) {
  await page.getByRole('button', {name: 'Add new extension'}).first().click();
  const dialog = page.locator('lfb-extension-dlg').last();
  const formLoc = dialog.locator('lfb-extension-obj sf-form');
  await expect(formLoc).toBeVisible();
  await formLoc.getByLabel('Url', {exact: true}).fill(url);
  const primitiveTypeLabel = valueType.replace(/^value/, '').replace(/^./, (character) => character.toLowerCase());
  await formLoc.getByRole('combobox', {name: 'Primitive Type'}).selectOption({label: primitiveTypeLabel});
  await formLoc.locator(`input[id^="${valueType}"]`).fill(value);
  await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeEnabled();
  await dialog.getByRole('button', {name: 'Save and close'}).click();
  await expect(dialog).not.toBeVisible();
}


test.describe('extension.component', async () => {
  let mainPO: MainPO;

  test.beforeEach(async ({page}) => {
    await page.goto('/');
    mainPO = new MainPO(page);
    await mainPO.loadFLPage();
  })

  test('Form level page - should create an extension and see it in the JSON', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await assertCreateExtension(page);
    const q = await PWUtils.getQuestionnaireJSON(page, 'R5');
    expect(q.extension).toEqual([{
      url: 'http://example.org',
      valueString: 'Test extension value'
    }]);
  });

  test('Form level page - should reject a second extension when the maximum cardinality is one', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, EXTENSION_URL_RENDERING_STYLE, 'valueString', 'First style');

    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const dialog = page.locator('lfb-extension-dlg').last();
    const formLoc = dialog.locator('lfb-extension-obj sf-form');
    const urlInput = formLoc.getByLabel('Url', {exact: true});
    await urlInput.fill(EXTENSION_URL_RENDERING_STYLE);
    await formLoc.locator('input[id^="valueString"]').fill('Second style');

    const urlWidget = urlInput.locator('xpath=ancestor::lfb-extension-url');
    await expect(urlInput).toHaveClass(/\binvalid\b/);
    await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    await expect(urlWidget.locator('fa-icon.duplicate-extension-url-error-icon')).toBeVisible();
    await expect(urlWidget).toContainText(
      'An extension with this URL already exists here and does not allow multiple occurrences.'
    );
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([{
      url: EXTENSION_URL_RENDERING_STYLE,
      valueString: 'First style'
    }]);
  });

  test('Form level page - should reject a managed extension URL with surrounding whitespace', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const dialog = page.locator('lfb-extension-dlg').last();
    const urlInput = dialog.getByLabel('Url', {exact: true});

    await urlInput.fill(`  ${EXTENSION_URL_ENTRY_FORMAT}  `);

    await expect(dialog).toContainText(
      'This extension cannot be added here. Use the dedicated “Entry format” field on a questionnaire item instead.'
    );
    await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
  });

  test('Form level page - should allow a known repeatable extension in a valid context', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, EXTENSION_URL_REPLACES, 'valueCanonical', 'http://example.org/Questionnaire/first');
    await addPrimitiveExtension(page, EXTENSION_URL_REPLACES, 'valueCanonical', 'http://example.org/Questionnaire/second');

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([
      {url: EXTENSION_URL_REPLACES, valueCanonical: 'http://example.org/Questionnaire/first'},
      {url: EXTENSION_URL_REPLACES, valueCanonical: 'http://example.org/Questionnaire/second'}
    ]);
  });

  test('Form level page - should preserve relative child extension URLs without definition requests', async ({page}) => {
    const definitionRequests: string[] = [];
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      definitionRequests.push(route.request().url());
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {resourceType: 'Bundle', type: 'searchset', total: 0}
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Add new extension'}).first().click();

    const parentDialog = page.locator('lfb-extension-dlg').first();
    const parentForm = parentDialog.locator('lfb-extension-obj sf-form');
    await parentForm.getByLabel('Url', {exact: true})
      .fill('http://example.org/StructureDefinition/complex-extension');
    await PWUtils.clickRadioButton(page, 'Value or extension?', 'Use an extension', parentForm);

    const childRows = parentForm.locator('lfb-extension table tbody tr');
    let expectedChildCount = 0;
    for (const [url, value] of [
      ['option', 'First option'],
      ['option', 'Second option'],
      ['expression', 'item.answer.exists()']
    ]) {
      await parentForm.getByRole('button', {name: 'Add new extension'}).click();
      const childDialog = page.locator('lfb-extension-dlg').last();
      const childForm = childDialog.locator('lfb-extension-obj sf-form');
      await childForm.getByLabel('Url', {exact: true}).fill(url);
      await childForm.locator('input[id^="valueString"]').fill(value);
      await expect(childDialog.getByRole('button', {name: 'Save and close'})).toBeEnabled();
      await childDialog.getByRole('button', {name: 'Save and close'}).click();
      await expect(page.locator('lfb-extension-dlg')).toHaveCount(1);
      await expect(childRows).toHaveCount(++expectedChildCount);
    }

    await expect(parentDialog.getByRole('button', {name: 'Save and close'})).toBeEnabled();
    await parentDialog.getByRole('button', {name: 'Save and close'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);
    await expect(page.locator('lfb-extension table tbody tr')).toHaveCount(1);

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([{
      url: 'http://example.org/StructureDefinition/complex-extension',
      extension: [
        {url: 'option', valueString: 'First option'},
        {url: 'option', valueString: 'Second option'},
        {url: 'expression', valueString: 'item.answer.exists()'}
      ]
    }]);
    expect(definitionRequests).toEqual([]);
  });

  test('Form level page - should search a URN definition and reject a duplicate with maximum one', async ({page}) => {
    const extensionUrl = 'urn:oid:2.16.840.1.113883.3.9999.10';
    const definitionSearches: string[] = [];
    const directUrnRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith('urn:')) {
        directUrnRequests.push(request.url());
      }
    });
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      definitionSearches.push(route.request().url());
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {
          resourceType: 'Bundle',
          type: 'searchset',
          total: 1,
          entry: [{
            resource: {
              resourceType: 'StructureDefinition',
              url: extensionUrl,
              snapshot: {element: [{path: 'Extension', max: '1'}]}
            }
          }]
        }
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'First value');

    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const dialog = page.locator('lfb-extension-dlg').last();
    const formLoc = dialog.locator('lfb-extension-obj sf-form');
    const urlInput = formLoc.getByLabel('Url', {exact: true});
    await urlInput.fill(extensionUrl);
    await formLoc.locator('input[id^="valueString"]').fill('Second value');

    await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
    expect(definitionSearches).toHaveLength(1);
    expect(new URL(definitionSearches[0]).searchParams.get('url')).toBe(extensionUrl);
    expect(directUrnRequests).toEqual([]);

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([{url: extensionUrl, valueString: 'First value'}]);
  });

  test('Form level page - should escape a comma in a URN lookup and reject a duplicate', async ({page}) => {
    const extensionUrl = 'urn:example:extension,one';
    const searchValues: string[] = [];
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      const searchValue = new URL(route.request().url()).searchParams.get('url');
      searchValues.push(searchValue);
      // An unescaped comma searches for two alternatives and misses this definition.
      const matches = searchValue === 'urn:example:extension\\,one';
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {
          resourceType: 'Bundle',
          type: 'searchset',
          total: matches ? 1 : 0,
          entry: matches ? [{
            resource: {
              resourceType: 'StructureDefinition',
              url: extensionUrl,
              snapshot: {element: [{path: 'Extension', max: '1'}]}
            }
          }] : []
        }
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'First value');

    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const dialog = page.locator('lfb-extension-dlg').last();
    const formLoc = dialog.locator('lfb-extension-obj sf-form');
    const urlInput = formLoc.getByLabel('Url', {exact: true});
    await urlInput.fill(extensionUrl);
    await formLoc.locator('input[id^="valueString"]').fill('Second value');

    await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
    expect(searchValues).toEqual(['urn:example:extension\\,one']);
    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([{url: extensionUrl, valueString: 'First value'}]);
  });

  test('Form level page - should allow duplicate URN extensions with an unbounded maximum', async ({page}) => {
    const extensionUrl = 'urn:uuid:312fc5d6-3e29-4c3f-9f82-52d6f905ff68';
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {
          resourceType: 'Bundle',
          type: 'searchset',
          total: 1,
          entry: [{
            resource: {
              resourceType: 'StructureDefinition',
              url: extensionUrl,
              differential: {element: [{path: 'Extension', max: '*'}]}
            }
          }]
        }
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'First value');
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'Second value');

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([
      {url: extensionUrl, valueString: 'First value'},
      {url: extensionUrl, valueString: 'Second value'}
    ]);
  });

  test('Form level page - should silently allow an unresolved duplicate extension', async ({page}) => {
    const extensionUrl = 'http://example.org/StructureDefinition/unresolved-extension';
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {resourceType: 'Bundle', type: 'searchset', total: 0}
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'First value');

    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const dialog = page.locator('lfb-extension-dlg').last();
    const formLoc = dialog.locator('lfb-extension-obj sf-form');
    const urlInput = formLoc.getByLabel('Url', {exact: true});
    await urlInput.fill(extensionUrl);
    await formLoc.locator('input[id^="valueString"]').fill('Second value');

    await expect(urlInput).not.toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.locator('.alert-warning')).toHaveCount(0);
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeEnabled();
    await dialog.getByRole('button', {name: 'Save and close'}).click();
    await expect(dialog).not.toBeVisible();

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
    expect(q.extension).toEqual([
      {url: extensionUrl, valueString: 'First value'},
      {url: extensionUrl, valueString: 'Second value'}
    ]);
  });

  test('Form level page - should select among extension definitions with conflicting maxima', async ({page}) => {
    const extensionUrl = 'http://example.org/StructureDefinition/conflicting-extension';
    await page.route('https://lforms-fhir.nlm.nih.gov/baseR5/StructureDefinition**', async (route) => {
      await route.fulfill({
        contentType: 'application/fhir+json',
        json: {
          resourceType: 'Bundle',
          type: 'searchset',
          total: 2,
          entry: [{
            resource: {
              resourceType: 'StructureDefinition',
              id: 'conflicting-extension-r4',
              url: extensionUrl,
              version: '1.0.0',
              fhirVersion: '4.0.1',
              snapshot: {element: [{path: 'Extension', max: '1'}]}
            }
          }, {
            resource: {
              resourceType: 'StructureDefinition',
              id: 'conflicting-extension-r5',
              url: extensionUrl,
              version: '2.0.0',
              fhirVersion: '5.0.0',
              snapshot: {element: [{path: 'Extension', max: '*'}]}
            }
          }]
        }
      });
    });
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await addPrimitiveExtension(page, extensionUrl, 'valueString', 'First value');

    await page.getByRole('button', {name: 'Add new extension'}).first().click();
    const extensionDialog = page.locator('lfb-extension-dlg').last();
    const urlInput = extensionDialog.getByLabel('Url', {exact: true});
    await urlInput.fill(extensionUrl);

    const selectionDialog = page.getByRole('dialog', {name: 'Select extension definition'});
    await expect(selectionDialog).toBeVisible();
    await expect(selectionDialog.getByRole('button', {name: 'Close'})).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(selectionDialog).toBeVisible();
    const definitionRows = selectionDialog.getByRole('row');
    await expect(definitionRows).toHaveCount(4);
    const r4Cells = definitionRows.nth(1).getByRole('cell');
    await expect(r4Cells.nth(1)).toHaveText('conflicting-extension-r4');
    await expect(r4Cells.nth(2)).toHaveText('1.0.0');
    await expect(r4Cells.nth(3)).toHaveText('4.0.1');
    await expect(r4Cells.nth(4)).toHaveText('1');
    const r5Cells = definitionRows.nth(2).getByRole('cell');
    await expect(r5Cells.nth(1)).toHaveText('conflicting-extension-r5');
    await expect(r5Cells.nth(2)).toHaveText('2.0.0');
    await expect(r5Cells.nth(3)).toHaveText('5.0.0');
    await expect(r5Cells.nth(4)).toHaveText('*');
    const applySelectionButton = selectionDialog.getByRole('button', {
      name: 'Apply selection'
    });
    const r4Definition = selectionDialog.getByRole('radio', {
      name: 'Select conflicting-extension-r4'
    });
    const allowUnverified = selectionDialog.getByRole('radio', {
      name: 'Allow without verifying cardinality'
    });
    await expect(applySelectionButton).toBeDisabled();
    await r4Definition.check();
    await expect(applySelectionButton).toBeEnabled();
    await allowUnverified.check();
    await expect(r4Definition).not.toBeChecked();
    await r4Definition.check();
    await expect(allowUnverified).not.toBeChecked();
    await applySelectionButton.click();

    await expect(selectionDialog).not.toBeVisible();
    await expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    await expect(extensionDialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
  });

  test('Form level page - should not duplicate ContactDetail telecom period after adding telecom item', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Add new extension'}).first().click();

    const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();
    await PWUtils.clickRadioButton(page, 'Value Type Category', 'Metadata type', formLoc);
    await formLoc.getByRole('combobox', {name: 'Value Type'}).selectOption({label: 'Contact Detail'});

    const telecomLoc = formLoc.locator('lfb-array div[id^="valueContactDetail.telecom"]').first();
    const telecomItems = telecomLoc.locator('lfb-object');
    await expect(telecomItems).toHaveCount(1);

    await telecomItems.nth(0).getByLabel('Value', {exact: true}).fill('v1');
    await telecomLoc.getByRole('button', {name: 'Add new item'}).click();

    await expect(telecomItems).toHaveCount(2);
    const firstPeriod = telecomItems.nth(0).locator('lfb-date-range');
    await expect(firstPeriod).toHaveCount(1);
    await expect(firstPeriod.locator('input.form-control')).toHaveCount(2);
    await expect(telecomLoc.locator('lfb-date-range')).toHaveCount(2);
  });

  test('Form level page - should persist deleting ContactDetail telecom after save and reopen', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Add new extension'}).first().click();

    const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();
    await formLoc.getByLabel('Url', {exact: true}).fill('http://example.org/contact-detail');
    await PWUtils.clickRadioButton(page, 'Value Type Category', 'Metadata type', formLoc);
    await formLoc.getByRole('combobox', {name: 'Value Type'}).selectOption({label: 'Contact Detail'});

    const telecomLoc = formLoc.locator('lfb-array div[id^="valueContactDetail.telecom"]').first();
    const telecomItems = telecomLoc.locator('lfb-object');
    await expect(telecomItems).toHaveCount(1);
    await telecomItems.nth(0).getByLabel('Value', {exact: true}).fill('555-0100');

    await page.locator('lfb-extension-dlg').first().getByRole('button', {name: 'Save and close'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);

    const extRows = page.locator('lfb-extension table tbody tr');
    await expect(extRows).toHaveCount(1);
    await extRows.nth(0).getByLabel('Edit this row').click();
    await expect(formLoc).toBeVisible();

    const telecomLocOnEdit = formLoc.locator('lfb-array div[id^="valueContactDetail.telecom"]').first();
    await expect(telecomLocOnEdit.locator('lfb-object')).toHaveCount(1);
    await telecomLocOnEdit.getByRole('button', {name: 'Remove this item'}).click();
    await PWUtils.clickDialogButton(page, {title: 'Confirm deletion'}, 'Delete');
    await expect(telecomLocOnEdit.locator('lfb-object')).toHaveCount(1);
    await expect(telecomLocOnEdit.getByLabel('Value', {exact: true})).toHaveValue('');

    await page.locator('lfb-extension-dlg').first().getByRole('button', {name: 'Save and close'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);

    await extRows.nth(0).getByLabel('Edit this row').click();
    await expect(formLoc).toBeVisible();
    const telecomLocAfterReopen = formLoc.locator('lfb-array div[id^="valueContactDetail.telecom"]').first();
    await expect(telecomLocAfterReopen.locator('lfb-object')).toHaveCount(0);
    await page.locator('lfb-extension-dlg').first().getByRole('button', {name: 'Discard changes'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);

    const q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
    expect(q.extension[0].valueContactDetail?.telecom).toBeUndefined();
    expect(q.extension[0].valueContactDetail?.name).toBeUndefined();
  });

  test('Item level page - should add an extension and see it in the JSON', async ({page}) => {
    await page.getByRole('button', {name: 'Create questions'}).first().click();
    await PWUtils.expandAdvancedFields(page);
    await assertCreateExtension(page);
    const q = await PWUtils.getQuestionnaireJSON(page, 'R5');
    expect(q.item[0].extension).toEqual([{
      url: 'http://example.org',
      valueString: 'Test extension value'
    }]);
  });

  test('Item level page - should reject assigning questionnaire-unit through General Extensions', async ({page}) => {
    await page.getByRole('button', {name: 'Create questions'}).first().click();
    await PWUtils.expandAdvancedFields(page);
    await assertCreateExtension(page);

    const extensionRow = page.locator('lfb-extension table tbody tr').first();
    await extensionRow.getByLabel('Edit this row').click();
    const dialog = page.locator('lfb-extension-dlg').last();
    await dialog.getByLabel('Url', {exact: true}).fill(EXTENSION_URL_QUESTIONNAIRE_UNIT);

    await expect(dialog).toContainText('Use the dedicated “Units” field instead.');
    await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
  });

  for (const url of RESTRICTION_EXTENSION_URLS) {
    const extensionName = url.substring(url.lastIndexOf('/') + 1);
    test(`Item level page - should reject the ${extensionName} extension managed by Restrictions`, async ({page}) => {
      await page.getByRole('button', {name: 'Create questions'}).first().click();
      await PWUtils.expandAdvancedFields(page);
      await page.getByRole('button', {name: 'Add new extension'}).first().click();
      const dialog = page.locator('lfb-extension-dlg').last();
      await dialog.getByLabel('Url', {exact: true}).fill(url);

      await expect(dialog).toContainText('Use the dedicated “Restrictions” field instead.');
      await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
    });
  }

  for (const {url, fieldName} of CHOICE_LAYOUT_EXTENSION_FIELDS) {
    const extensionName = url.substring(url.lastIndexOf('/') + 1);
    test(`Item level page - should reject the ${extensionName} extension managed by ${fieldName}`, async ({page}) => {
      await page.getByRole('button', {name: 'Create questions'}).first().click();
      await PWUtils.expandAdvancedFields(page);
      await page.getByRole('button', {name: 'Add new extension'}).first().click();
      const dialog = page.locator('lfb-extension-dlg').last();
      await dialog.getByLabel('Url', {exact: true}).fill(url);

      await expect(dialog).toContainText(`Use the dedicated “${fieldName}” field instead.`);
      await expect(dialog.getByRole('button', {name: 'Save and close'})).toBeDisabled();
    });
  }

  test('Should import a questionnaire with form level extensions, display and see it in the JSON', async ({page}) => {
    const fileJson = await PWUtils.uploadFile(page, 'extensions-sample.json');

    // Verify that the source form is intact
    let q = await PWUtils.getQuestionnaireJSON(page, 'R4');
    expect(q.item).toEqual(fileJson.item);

    // Check form controls for extensions
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    let extRows = page.locator('lfb-extension table tbody tr');
    await expect(extRows).toHaveCount(3);
    extRows = page.locator('lfb-extension table tbody tr');
    // Verify the popup tooltip in the table cell
    const valueCell = extRows.nth(0).locator('td:nth-of-type(3)');
    const valueInput = valueCell.locator('input');
    const compactValue = await valueInput.inputValue();
    expect(compactValue).toContain('"name":"a_fhirpath_exp"');
    expect(compactValue).not.toContain('\n');
    await valueCell.hover();
    const tooltip = page.locator('.lfb-tooltip-pre-wrap').filter({visible: true});
    await expect(tooltip).toHaveCount(1);
    await expect(tooltip).toBeVisible();
    const tooltipText = await tooltip.textContent();
    expect(tooltipText).toContain('{\n  "name": "');
    expect(tooltipText).toContain('"language": "');
    // Hover over another element to dismiss the tooltip.
    await page.locator('label').filter({has: page.getByText('Hide extensions that are')}).hover();
    // Check the disabled buttons of uneditable extensions
    await expect(extRows.nth(0).getByLabel('Remove this row')).toBeDisabled();
    await expect(extRows.nth(0).getByLabel('Move this row down')).toBeDisabled();
    await expect(extRows.nth(0).getByLabel('Edit this row')).toBeDisabled();
    await expect(extRows.nth(1).getByLabel('Remove this row')).toBeDisabled();
    await expect(extRows.nth(1).getByLabel('Move this row down')).toBeDisabled();
    await expect(extRows.nth(1).getByLabel('Move this row up')).toBeDisabled();
    await expect(extRows.nth(1).getByLabel('Edit this row')).toBeDisabled();
    await expect(extRows.nth(2).getByLabel('Remove this row')).toBeEnabled();
    await expect(extRows.nth(2).getByLabel('Move this row up')).toBeEnabled();
    // Test the Hide uneditable extensions checkbox
    await page.getByLabel('Hide extensions that are created').check();
    await expect(extRows.filter({visible: true})).toHaveCount(1);
    await page.getByLabel('Hide extensions that are created').uncheck();
    await expect(extRows).toHaveCount(3);

    // Check the extension fields in the dialog.
    await extRows.nth(2).getByLabel('Edit this row').click();
    const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();
    await expect(formLoc.getByLabel('Url', {exact: true})).toHaveValue('http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-launchContext');
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use an extension', formLoc)).toBeChecked();
    let lContextExtRows = formLoc.locator('lfb-extension table tbody tr');
    await expect(lContextExtRows.nth(0).locator('td:nth-of-type(1) input')).toHaveValue('name');
    await expect(lContextExtRows.nth(0).locator('td:nth-of-type(2) input')).toHaveValue('valueId');
    await expect(lContextExtRows.nth(0).locator('td:nth-of-type(3) input')).toHaveValue('"patient"');
    await expect(lContextExtRows.nth(1).locator('td:nth-of-type(1) input')).toHaveValue('type');
    await expect(lContextExtRows.nth(1).locator('td:nth-of-type(2) input')).toHaveValue('valueCode');
    await expect(lContextExtRows.nth(1).locator('td:nth-of-type(3) input')).toHaveValue('"Patient"');
    await expect(lContextExtRows.nth(2).locator('td:nth-of-type(1) input')).toHaveValue('description');
    await expect(lContextExtRows.nth(2).locator('td:nth-of-type(2) input')).toHaveValue('valueString');
    await expect(lContextExtRows.nth(2).locator('td:nth-of-type(3) input')).toHaveValue(/For filling in patient information/);
    // Invoke the nested extension edit dialog
    await lContextExtRows.nth(2).getByLabel('Edit this row').click();
    // Playwright seems to have an issue with clicking a named button when it is overlaid on another same named button.
    // Force clicking works around this issue.
    await page.getByRole('button', {name: 'Discard changes'}).first().click({force: true});
    // Form is not changed, should see the same JSON.
    q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
    expect(q.item).toEqual(fileJson.item);
  });

  test('Should import a questionnaire with item level extensions, display and see it in the JSON', async ({page}) => {
    const fileJson = await PWUtils.uploadFile(page, 'extensions-sample.json');
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Edit questions'}).first().click();
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    let extRows = page.locator('lfb-extension table tbody tr');
    await expect(extRows).toHaveCount(3);
    await expect(extRows.nth(0).getByLabel('Edit this row')).toBeDisabled();
    await expect(extRows.nth(1).getByLabel('Edit this row')).toBeDisabled();
    await expect(extRows.nth(2).getByLabel('Edit this row')).toBeDisabled();
    await expect(extRows.nth(2).getByLabel('Remove this row')).toBeDisabled();
    await expect(extRows.nth(2).getByLabel('Move this row up')).toBeDisabled();

    // The imported unit is available through the dedicated Units field.
    const unitsRow = page.locator('lfb-units table tbody tr').first();
    await expect(unitsRow).toBeVisible();
    await expect(unitsRow.locator('td input').nth(1)).toHaveValue('kg');
    await expect(unitsRow.locator('td input').nth(2)).toHaveValue('http://unitsofmeasure.org');

    // The read-only managed extension remains unchanged in output JSON.
    let q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
    expect(q.item).toEqual(fileJson.item);

    await PWUtils.clickTreeNode(page, 'Extension with array value type');
    await expect(page.locator('.spinner-border')).not.toBeVisible();
    await expect(extRows).toHaveCount(1);
    await extRows.nth(0).getByLabel('Edit this row').click();
    const dialogLoc = page.locator('lfb-extension-dlg').nth(0);
    const formLoc = dialogLoc.locator('lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();
    await expect(formLoc.getByLabel('Url', {exact: true})).toHaveValue('http://example.org/codeable-concept')
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use a value type', formLoc)).toBeChecked();
    await expect(PWUtils.getRadioButton(page, 'Value Type Category', 'General purpose datatype', formLoc)).toBeChecked();
    expect(await formLoc.getByLabel('Value Type', {exact: true}).inputValue()).toMatch(/valueCodeableConcept$/);
    const ccCodingLoc = formLoc.locator('lfb-array div[id^="valueCodeableConcept\.coding"]');
    const arrayItemsLoc = ccCodingLoc.locator('lfb-object');
    await expect(arrayItemsLoc).toHaveCount(3);
    await expect(arrayItemsLoc.nth(0).getByLabel('System', {exact: true})).toHaveValue('s1');
    await expect(arrayItemsLoc.nth(0).getByLabel('Code', {exact: true})).toHaveValue('c1');
    await expect(arrayItemsLoc.nth(0).getByLabel('Display', {exact: true})).toHaveValue('d1');
    await expect(PWUtils.getRadioButton(page, 'User Selected', 'Unspecified', arrayItemsLoc.nth(0))).toBeChecked();
    await expect(arrayItemsLoc.nth(1).getByLabel('System', {exact: true})).toHaveValue('s2');
    await expect(arrayItemsLoc.nth(1).getByLabel('Code', {exact: true})).toHaveValue('c2');
    await expect(arrayItemsLoc.nth(1).getByLabel('Display', {exact: true})).toHaveValue('d2');
    await expect(PWUtils.getRadioButton(page, 'User Selected', 'Yes', arrayItemsLoc.nth(1))).toBeChecked();
    await expect(arrayItemsLoc.nth(2).getByLabel('System', {exact: true})).toHaveValue('s3');
    await expect(arrayItemsLoc.nth(2).getByLabel('Code', {exact: true})).toHaveValue('c3');
    await expect(arrayItemsLoc.nth(2).getByLabel('Display', {exact: true})).toHaveValue('d3');
    await expect(PWUtils.getRadioButton(page, 'User Selected', 'Unspecified', arrayItemsLoc.nth(2))).toBeChecked();
    await expect(dialogLoc.getByRole('button', {name: 'Save and close'})).toBeDisabled();

    // Make some changes.
    // Change user selected from second to third item.
    await PWUtils.clickRadioButton(page, 'User Selected', 'Unspecified', arrayItemsLoc.nth(1));
    await PWUtils.clickRadioButton(page, 'User Selected', 'Yes', arrayItemsLoc.nth(2));

    // Modify system of the third item.
    await arrayItemsLoc.nth(2).getByLabel('System', {exact: true}).clear();
    await arrayItemsLoc.nth(2).getByLabel('System', {exact: true}).fill('Modified_s3');

    await dialogLoc.getByRole('button', {name: 'Save and close'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);
    // Verify the changes in JSON.
    q = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R4');
    expect(q.item[1].extension[0].valueCodeableConcept.coding[1]).toEqual({
      system: 's2',
      code: 'c2',
      display: 'd2'
    });
    expect(q.item[1].extension[0].valueCodeableConcept.coding[2]).toEqual({
      system: 'Modified_s3',
      code: 'c3',
      display: 'd3',
      userSelected: true
    });

    // Check nested extensions
    await PWUtils.clickTreeNode(page, 'Nested extensions');
    await expect(page.locator('.spinner-border')).not.toBeVisible();
    await expect(extRows).toHaveCount(1);
    await extRows.nth(0).getByLabel('Edit this row').click();
    await expect(formLoc).toBeVisible();
    await expect(formLoc.getByLabel('Url', {exact: true})).toHaveValue('http://example.org/level1');
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use an extension', formLoc)).toBeChecked();
    let level1ExtRows = formLoc.locator('lfb-extension table tbody tr');
    await expect(level1ExtRows).toHaveCount(1);
    await level1ExtRows.nth(0).getByLabel('Edit this row').click();
    // Invoked second level extension dialog
    // Note that the nested dialogs do not have parent child relationship in the DOM. Use nth(1) to get the next dialog.
    const level2FormLoc = page.locator('lfb-extension-dlg').nth(1);
    await expect(level2FormLoc).toBeVisible();
    await expect(level2FormLoc.getByLabel('Url', {exact: true})).toHaveValue('http://example.org/level2')
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use an extension', level2FormLoc)).toBeChecked();
    let level2ExtRows = level2FormLoc.locator('lfb-extension table tbody tr');
    await expect(level2ExtRows).toHaveCount(1);
    // The force click on deeply nested dialogs can intermittently fail to open the next dialog.
    // Retry the click if the 3rd dialog doesn't appear.
    const editLevel3Btn = level2ExtRows.nth(0).getByLabel('Edit this row');
    await editLevel3Btn.click({force: true});
    try {
      await expect(page.locator('lfb-extension-dlg')).toHaveCount(3, {timeout: 5000});
    } catch {
      // Retry the click if the dialog didn't open
      await editLevel3Btn.click({force: true});
      await expect(page.locator('lfb-extension-dlg')).toHaveCount(3);
    }
    const level3FormLoc = page.locator('lfb-extension-dlg').nth(2);
    await expect(level3FormLoc).toBeVisible();
    await expect(level3FormLoc.getByLabel('Url', {exact: true})).toHaveValue('http://example.org/level3')
    await expect(PWUtils.getRadioButton(page, 'Value or extension?', 'Use a value type', level3FormLoc)).toBeChecked();
    await expect(PWUtils.getRadioButton(page, 'Value Type Category', 'Primitive type', level3FormLoc)).toBeChecked();
    expect(await level3FormLoc.getByLabel('Primitive Type', {exact: true}).inputValue()).toMatch(/valueString$/);
    await expect(level3FormLoc.getByLabel('Value String', {exact: true})).toHaveValue('Level 3 value');

    await level3FormLoc.getByRole('button', {name: 'Discard changes'}).click({force: true});
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(2);
    await level2FormLoc.getByRole('button', {name: 'Discard changes'}).click({force: true});
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(1);
    await dialogLoc.getByRole('button', {name: 'Discard changes'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);
  });

  test('Should not save an extension without making changes', async ({page}) => {
    // Import a form with extensions
    await PWUtils.uploadFile(page, 'extensions-sample.json');
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await page.getByRole('button', {name: 'Edit questions'}).first().click();
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    await PWUtils.clickTreeNode(page, 'Extension with array value type');

    // Wait for the item-level advanced fields to finish loading and the extension
    // table to be fully rendered before interacting. Clicking a row while the table
    // is still (re)rendering is what made the assertions below flaky.
    await expect(page.locator('.spinner-border')).not.toBeVisible();
    const extRows = page.locator('lfb-extension table tbody tr');
    await expect(extRows).toHaveCount(1);
    const editRowBtn = extRows.nth(0).getByLabel('Edit this row');
    await expect(editRowBtn).toBeEnabled();
    const formLoc = page.locator('lfb-extension-dlg').nth(0);
    await expect(async () => {
      if(!await formLoc.isVisible()) {
        await editRowBtn.click();
      }
      await expect(formLoc).toBeVisible({timeout: 2000});
    }).toPass({timeout: 10000});

    // Save button should be disabled when dialog first opens (no changes made)
    await expect(formLoc.getByRole('button', {name: 'Save and close'})).toBeDisabled();

    // Close without changes — should not prompt for confirmation
    await page.locator('lfb-extension-dlg').first().getByRole('button', {name: 'Discard changes'}).click();
    // No confirmation dialog should appear; dialog should close immediately
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);
  });

  test('Should prompt for confirmation when discarding changes in a dirty form', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    const addBtn = page.getByRole('button', {name: 'Add new extension'}).first();
    await addBtn.click();
    const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();

    // Make a change to dirty the form
    await formLoc.getByLabel('Url', {exact: true}).fill('http://example.org/dirty');

    // Try to discard — should show confirmation
    await page.locator('lfb-extension-dlg').getByRole('button', {name: 'Discard changes'}).first().click();
    // Confirmation dialog should appear
    const confirmDlg = page.locator('ngb-modal-window');
    await expect(confirmDlg).toBeVisible();
    await expect(confirmDlg).toContainText('Are you sure you want to discard');

    // Click "Do not discard changes" — dialog should stay open
    await confirmDlg.getByRole('button', {name: 'Do not discard changes'}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(1);

    // Try discard again, this time confirm
    await page.locator('lfb-extension-dlg').getByRole('button', {name: 'Discard changes'}).first().click();
    await expect(confirmDlg).toBeVisible();
    await confirmDlg.getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);

    // Verify the extension was NOT added to the JSON
    const q = await PWUtils.getQuestionnaireJSON(page, 'R5');
    expect(q.extension).toBeUndefined();
  });

  test('Should not accept empty URL extension', async ({page}) => {
    await page.getByRole('button', {name: 'Advanced fields'}).first().click();
    const addBtn = page.getByRole('button', {name: 'Add new extension'}).first();
    await addBtn.click();
    const formLoc = page.locator('lfb-extension-dlg lfb-extension-obj sf-form');
    await expect(formLoc).toBeVisible();

    // Leave URL empty, fill only the value
    await formLoc.getByText('Value string').fill('Value without URL');

    // Save button should be disabled because URL is empty
    const saveBtn = page.locator('lfb-extension-dlg').getByRole('button', {name: 'Save and close'}).first();
    await expect(saveBtn).toBeDisabled();

    // Now fill in a valid URL — save should become enabled
    await formLoc.getByLabel('Url', {exact: true}).fill('http://example.org/valid');
    await expect(saveBtn).toBeEnabled();

    // Clear the URL again — save should be disabled
    await formLoc.getByLabel('Url', {exact: true}).clear();
    await expect(saveBtn).toBeDisabled();

    // Discard the changes
    await page.locator('lfb-extension-dlg').getByRole('button', {name: 'Discard changes'}).first().click();
    const confirmDlg = page.locator('ngb-modal-window');
    await expect(confirmDlg).toBeVisible();
    await confirmDlg.getByRole('button', {name: 'Discard changes', exact: true}).click();
    await expect(page.locator('lfb-extension-dlg')).toHaveCount(0);

    // The exported JSON should not have any extension
    const q = await PWUtils.getQuestionnaireJSON(page, 'R5');
    expect(q.extension).toBeUndefined();
  });
});
