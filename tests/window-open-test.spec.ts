import {test, expect, Page, FrameLocator} from '@playwright/test';
import {readFile} from 'node:fs/promises';

import {MainPO} from "./po/main-po";
import {PWUtils} from "./pw-utils";

const windowOpenTestPageUrl = '/tests/window-open-test.html';

// Browser console of the test page, captured by the tests that load the form builder. It is attached to the
// result of a failed test, and printed while the test runs if PW_BROWSER_CONSOLE is set.
let browserConsole: string[] = [];

test.beforeEach(() => {
  browserConsole = [];
});

test.afterEach(async ({}, testInfo) => {
  await PWUtils.attachBrowserConsoleOnFailure(testInfo, browserConsole);
});

test.describe('Window opener notice', () => {

  test('should not exist if not opened by window.open() call', async ({page}) => {
    await page.goto('/');
    const mainPO = new MainPO(page);
    await mainPO.loadHomePage();
    // Note: Trying to assert non-existent element that it should NOT exist.
    // However, after loading main page the element should have been attached,
    // if it was opened by window.open(). So, negative assertion has still some
    // testing value.
    await expect(page.getByText(MainPO.windowOpenerNotice)).not.toBeAttached();
  });
});

test.describe('Form builder URL input', () => {

  test.beforeEach(async ({page}) => {
    await page.goto(windowOpenTestPageUrl);
  });

  test('should show an error and load nothing for an invalid URL', async ({page}) => {
    const errorText = 'Enter the absolute http or https URL of the form builder';
    await expect(page.getByLabel('Form builder URL')).toHaveValue('');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    await expect(page.locator('#inputMsg')).toContainText(errorText);

    await page.getByLabel('Form builder URL').fill('not a url');
    await page.getByRole('button', {name: 'Embed form builder'}).click();
    await expect(page.locator('#inputMsg')).toContainText(errorText);
    await expect(page.locator('#fbFrame')).not.toBeAttached();
    await expect(page.locator('#url')).toBeEmpty();
  });

  test('should warn about the same origin, and ignore a trailing slash', async ({page}) => {
    const pageOrigin = new URL(page.url()).origin;
    await page.getByLabel('Form builder URL').fill(pageOrigin + '/');
    await page.getByLabel('FHIR version').selectOption('Default');
    await page.getByRole('button', {name: 'Embed form builder'}).click();

    await expect(page.locator('#inputMsg')).toContainText('Warning: the form builder URL has the origin of this page');
    await expect(page.locator('#fbFrame')).toHaveAttribute('src',
      `${pageOrigin}/window-open?referrer=${encodeURIComponent(page.url())}`);
  });
});

test.describe('Cancel event', () => {
  let mainPO: MainPO;

  test.beforeEach(async ({page}) => {
    browserConsole = PWUtils.captureBrowserConsole(page);

    await page.goto(windowOpenTestPageUrl);
    await page.getByLabel('Form builder URL').fill(process.env.TEST_BASE_URL_SECOND);
    const pagePromise = page.context().waitForEvent('page');
    await page.getByLabel('FHIR version').selectOption('Default');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    const newPage = await pagePromise;
    await newPage.waitForLoadState('domcontentloaded');
    mainPO = new MainPO(newPage);
    await mainPO.loadHomePage();
    await expect(mainPO.page.getByText(MainPO.windowOpenerNotice)).toBeVisible();
  });

  test('should demo cancel event', async ({page}): Promise<void> => {
    const messageData = {data: null};

    messageData.data = await getMessage(page, 'initialized');
    expect(messageData.data.type).toBe('initialized');
    messageData.data = await getMessage(page, 'updateQuestionnaire');
    expect(messageData.data.type).toBe('updateQuestionnaire');

    await mainPO.page.getByRole('button', {name: 'Cancel'}).click();
    await mainPO.page.getByRole('button', {name: 'No'}).click();
    await mainPO.page.getByRole('button', {name: 'Cancel'}).click();
    await mainPO.page.getByRole('button', {name: 'Yes'}).click().catch(PWUtils.ignorePageCloseError);

    messageData.data = await getMessage(page, 'canceled');
  });

});

test.describe('Embed form builder in an iframe', () => {
  const initialQTitle = 'Form loaded from window-open-test.html';
  let frame: FrameLocator;

  test.beforeEach(async ({page}) => {
    browserConsole = PWUtils.captureBrowserConsole(page);

    await page.goto(windowOpenTestPageUrl);
    await page.getByLabel('Form builder URL').fill(process.env.TEST_BASE_URL_SECOND);
    // The route also applies to the requests of the iframe.
    await new MainPO(page).mockSnomedEditions();
    await page.getByLabel('FHIR version').selectOption('R4');
    await page.getByRole('button', {name: 'Embed form builder'}).click();
    // Playwright does not scroll the test page for elements in a cross-origin iframe. The iframe is above the
    // message panels, which grow while testing, and is 80vh high, so all of it stays visible after this.
    await page.locator('#fbFrame').scrollIntoViewIfNeeded();
    frame = page.frameLocator('#fbFrame');
    await frame.locator('#acceptLoinc').click();
    await frame.locator('#useSnomed').click();
    await frame.locator('#acceptSnomed').click();
    await frame.locator('lfb-loinc-notice button').filter({hasText: 'Accept'}).click();

    expect((await getMessage(page, 'initialized')).type).toBe('initialized');
    await expect(titleLocator(frame)).toHaveValue(initialQTitle);
    await expect(frame.getByText(MainPO.windowOpenerNotice)).not.toBeAttached();
  });

  test('should send closed with the final questionnaire on Save & Close', async ({page}) => {
    await titleLocator(frame).fill('Edited in iframe');
    const updated = await getMessage(page, 'updateQuestionnaire');
    expect(updated.questionnaire.meta.profile[0]).toBe('http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire');

    await frame.getByRole('button', {name: 'Save & Close'}).click();

    const closed = await getMessage(page, 'closed');
    expect(closed.questionnaire.title).toBe('Edited in iframe');
    expect(closed.questionnaire.meta.profile[0]).toBe('http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire');
    // The test page removes the iframe when it receives the message.
    await expect(page.locator('#fbFrame')).not.toBeAttached();
  });

  test('should discard an open Binary edit when the host replaces the questionnaire', async ({page}) => {
    const binary = {resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'QQ=='};
    const original = {resourceType: 'Questionnaire', status: 'draft', title: 'Original form', contained: [binary]};
    await postHostQuestionnaire(page, original);
    await expect(titleLocator(frame)).toHaveValue(original.title);
    await frame.getByRole('button', {name: 'Advanced fields', exact: true}).click();
    await frame.getByRole('button', {name: 'Edit contained binary resource'}).click();
    const editor = frame.getByRole('dialog', {name: 'Contained Resource', exact: true});
    const fileChooser = page.waitForEvent('filechooser');
    await editor.getByRole('button', {name: 'Replace', exact: true}).click();
    await (await fileChooser).setFiles({name: 'replacement.txt', mimeType: 'text/plain', buffer: Buffer.from('B')});
    await expect(editor.locator('a.binary-download')).toHaveAttribute('href', /Qg==$/);

    const replacement = {...original, title: 'Refreshed form'};
    await postHostQuestionnaire(page, replacement);
    const notice = frame.getByRole('dialog', {name: 'Binary changes discarded'});
    await expect(notice).toContainText('To reapply them');
    await notice.getByRole('button', {name: 'Close', exact: true}).last().click();
    await expect(editor).not.toBeAttached();
    await expect(titleLocator(frame)).toHaveValue(replacement.title);
    await expect(page.locator('#updateQ')).toContainText(replacement.title);

    await frame.getByRole('button', {name: 'Export', exact: true}).click();
    const downloading = page.waitForEvent('download');
    await frame.getByRole('button', {name: 'Export to file in FHIR R5 format'}).click();
    const download = await downloading;
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(exported.title).toBe(replacement.title);
    expect(exported.contained).toEqual([binary]);
  });

  test('should dismiss an obsolete Binary import warning when the host loads a corrected form', async ({page}) => {
    const binary = {resourceType: 'Binary', id: 'asset', contentType: 'text/plain', data: 'Qg=='};
    const original = {resourceType: 'Questionnaire', status: 'draft', title: 'Original',
      contained: [{...binary, content: 'QQ=='}]};
    await postHostQuestionnaire(page, original);
    const warning = frame.getByRole('dialog', {name: 'Conflicting Binary content'});
    await expect(warning).toContainText('Binary #asset');

    await postHostQuestionnaire(page, {...original, title: 'Corrected', contained: [binary]});
    await expect(titleLocator(frame)).toHaveValue('Corrected');
    await expect(warning).not.toBeAttached();
    await frame.getByRole('button', {name: 'Save & Close'}).click();
    const {questionnaire} = await getMessage(page, 'closed');
    expect(questionnaire.title).toBe('Corrected');
    expect(questionnaire.contained).toEqual([binary]);
  });

  test('should require a new Save & Close when the host replaces a questionnaire during its Binary warning', async ({page}) => {
    const original = {
      resourceType: 'Questionnaire', status: 'draft', title: 'Original with Binary conflict',
      meta: {profile: ['http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire']},
      contained: [{resourceType: 'Binary', id: 'asset', contentType: 'text/plain', content: 'QQ==', data: 'Qg=='}]
    };
    await postHostQuestionnaire(page, original);
    const importWarning = frame.getByRole('dialog', {name: 'Conflicting Binary content'});
    await importWarning.getByRole('button', {name: 'Close', exact: true}).last().click();
    const save = frame.getByRole('button', {name: 'Save & Close'});
    await save.click();
    const binaryWarning = frame.getByRole('dialog', {name: 'Contained resource compatibility'});
    await expect(binaryWarning).toContainText('Binary #asset');

    const replacement = await PWUtils.readJSONFile('restriction-host-save-conflicts.json');
    replacement.item[0].answerConstraint = 'optionsOrType';
    await postHostQuestionnaire(page, replacement);
    const review = frame.getByRole('dialog', {name: 'Review restriction issues'});
    await review.getByRole('button', {name: 'Continue import'}).click();
    await expect(binaryWarning).not.toBeAttached();
    await expect(titleLocator(frame)).toHaveValue(replacement.title);
    await expect(page.locator('#updateQ')).toContainText(replacement.title);
    await expect(page.locator('#closedQ')).toBeEmpty();

    await save.click();
    const restrictions = frame.getByRole('dialog', {name: 'Conflicting restrictions'});
    await expect(restrictions.locator('tbody tr')).toHaveCount(2);
    await expect(page.locator('#closedQ')).toBeEmpty();
    await restrictions.getByRole('button', {name: 'Export anyway'}).click();
    const {questionnaire} = await getMessage(page, 'closed');
    expect(questionnaire.title).toBe(replacement.title);
    expect(questionnaire.item[0].extension).toEqual(expect.arrayContaining(replacement.item[0].extension));
    await expect(page.locator('#fbFrame')).not.toBeAttached();
  });

  for (const proceed of [false, true]) {
    test(`should ${proceed ? 'send closed only after confirming' : 'keep the host session open after canceling'} restriction warnings on Save & Close`, async ({page}) => {
      const questionnaire = await PWUtils.readJSONFile('restriction-host-save-conflicts.json');
      // Fixed lists keep these bounds inactive; off-list answers make them applicable.
      questionnaire.item[0].answerConstraint = 'optionsOrType';
      await frame.locator('input[type="file"]').setInputFiles({
        name: 'restriction-host-save-conflicts.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(questionnaire))
      });
      await expect(frame.getByRole('dialog', {name: 'Replace existing form?', exact: true})).toBeVisible();
      await frame.locator('ngb-modal-window').getByRole('button', {name: 'Continue', exact: true}).click();
      const review = frame.getByRole('dialog', {name: 'Review restriction issues', exact: true});
      await expect(review.locator('tbody tr')).toHaveCount(2);
      await review.getByRole('button', {name: 'Continue import', exact: true}).click();
      await expect(titleLocator(frame)).toHaveValue(questionnaire.title);
      // Draft updates continue without a confirmation; only the explicit save is gated.
      await expect(page.locator('#updateQ')).toContainText('Int answer list');

      await frame.getByRole('button', {name: 'Save & Close'}).click();

      const warning = frame.getByRole('dialog', {name: 'Conflicting restrictions', exact: true});
      await expect(warning.locator('tbody tr')).toHaveCount(2);
      await expect(page.locator('#fbFrame')).toBeAttached();
      await expect(page.locator('#closedQ')).toBeEmpty();
      if (proceed) {
        await warning.getByRole('button', {name: 'Export anyway', exact: true}).click();
        const closed = await getMessage(page, 'closed');
        expect(closed.questionnaire.item[0].extension).toEqual(expect.arrayContaining(questionnaire.item[0].extension));
        await expect(page.locator('#fbFrame')).not.toBeAttached();
      } else {
        await warning.getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(warning).not.toBeAttached();
        await expect(page.locator('#fbFrame')).toBeAttached();
        await expect(page.locator('#closedQ')).toBeEmpty();
        await expect(page.locator('#canceledQ')).toBeEmpty();
        await titleLocator(frame).fill('Still editing after canceling Save & Close');
        await expect(page.locator('#updateQ')).toContainText('Still editing after canceling Save & Close');
      }
    });
  }

  test('should send canceled on Cancel', async ({page}) => {
    await frame.getByRole('button', {name: 'Cancel'}).click();
    await frame.getByRole('button', {name: 'No'}).click();
    await expect(page.locator('#fbFrame')).toBeAttached();

    await frame.getByRole('button', {name: 'Cancel'}).click();
    await frame.getByRole('button', {name: 'Yes'}).click();

    expect((await getMessage(page, 'canceled')).type).toBe('canceled');
    await expect(page.locator('#closedQ')).toBeEmpty();
    await expect(page.locator('#fbFrame')).not.toBeAttached();
  });

  test('should stay open and show the error if the questionnaire cannot be sent', async ({page}) => {
    const errorTitle = 'Questionnaire update not sent';
    // The "ad" Quantity comparator is supported only in FHIR R5, so the questionnaire cannot be sent as R4.
    await page.evaluate(() => {
      const q = {
        resourceType: 'Questionnaire', status: 'draft', title: 'R5 only',
        useContext: [{
          code: {system: 'http://terminology.hl7.org/CodeSystem/usage-context-type', code: 'age'},
          valueQuantity: {value: 10, comparator: 'ad', unit: 'mL'}
        }],
        item: [{text: 'q one', linkId: 'q-1', type: 'string'}]
      };
      // @ts-ignore - fbWindow and originUrl are globals of window-open-test.html.
      fbWindow.postMessage({type: 'initialQuestionnaire', questionnaire: q}, originUrl);
    });
    await expect(frame.getByText(errorTitle)).toBeVisible();
    await frame.getByRole('dialog').locator('button.btn-primary', {hasText: 'Close'}).click();
    await expect(frame.getByRole('dialog')).toHaveCount(0);

    // The dialog is shown again, even though the same error was already reported.
    await frame.getByRole('button', {name: 'Save & Close'}).click();
    await expect(frame.getByText(errorTitle)).toBeVisible();
    await expect(page.locator('#closedQ')).toBeEmpty();
    await expect(page.locator('#fbFrame')).toBeAttached();
  });

  test.describe('when the parent page hides the iframe instead of removing it', () => {
    // The form builder sends updateQuestionnaire 500 ms after the last change.
    const updateDebounceMs = 500;

    test.beforeEach(async ({page}) => {
      await page.getByLabel('Hide the embedded form builder on closed or canceled').check();
    });

    test('should send nothing after canceled', async ({page}) => {
      await frame.getByRole('button', {name: 'Cancel'}).click();
      // Change the questionnaire right before confirming, so its update is still pending when the session ends.
      await page.getByRole('button', {name: 'Post questionnaire'}).click();
      await frame.getByRole('button', {name: 'Yes'}).click();

      expect((await getMessage(page, 'canceled')).type).toBe('canceled');
      await expect(page.locator('#fbFrame')).toBeHidden();
      // A pending update would arrive within the debounce time.
      await page.waitForTimeout(2 * updateDebounceMs);
      expect(await messagesAfter(page, 'canceled')).toEqual([]);
    });

    test('should send nothing after closed', async ({page}) => {
      await titleLocator(frame).fill('Edited before Save & Close');
      await frame.getByRole('button', {name: 'Save & Close'}).click();

      expect((await getMessage(page, 'closed')).questionnaire.title).toBe('Edited before Save & Close');
      await expect(page.locator('#fbFrame')).toBeHidden();
      // A pending update would arrive within the debounce time.
      await page.waitForTimeout(2 * updateDebounceMs);
      expect(await messagesAfter(page, 'closed')).toEqual([]);
    });
  });
});

/**
 * Get the types of the messages the test page received after the first message of the given type.
 *
 * @param page - Test page.
 * @param type - Message type, e.g. 'closed'.
 * @returns Message types received after it, in order.
 */
async function messagesAfter(page: Page, type: string): Promise<string[]> {
  const types = (await page.locator('#msgLog').textContent()).split('\n').filter(Boolean);
  expect(types).toContain(type);
  return types.slice(types.indexOf(type) + 1);
}

/**
 * Send a questionnaire from the test host to its current form builder through the window-open API.
 * @param page - Host page that opened or embedded the form builder.
 * @param questionnaire - Questionnaire offered to the active session.
 */
async function postHostQuestionnaire(page: Page, questionnaire: object): Promise<void> {
  await page.evaluate(q => {
    // @ts-ignore - fbWindow and originUrl are globals of window-open-test.html.
    fbWindow.postMessage({type: 'initialQuestionnaire', questionnaire: q}, originUrl);
  }, questionnaire);
}

/**
 * Get the Title field of the form builder in the given frame.
 *
 * @param frame - Frame locator of the embedded form builder.
 * @returns Locator of the Title field.
 */
function titleLocator(frame: FrameLocator) {
  return frame.locator('lfb-form-fields').getByLabel('Title', {exact: true});
}

/**
 * Wait for the test page to show the last message of the given type, and get it.
 *
 * @param page - Test page.
 * @param type - Message type: 'initialized', 'updateQuestionnaire', 'closed', 'canceled', or 'aborted'.
 * @returns The message data, or null for another type.
 */
async function getMessage(page: Page, type: string) {
    let ret = null;
    const eventElementMap = {
      initialized: '#initW',
      updateQuestionnaire: '#updateQ',
      closed: '#closedQ',
      canceled: '#canceledQ',
      aborted: '#abortedQ'
    };

    const loc = eventElementMap[type];
    if(loc) {
      await expect(page.locator(loc)).toContainText(type); // Wait until the page is updated.
      const str = await page.locator(loc).textContent();
      ret = JSON.parse(str);
    }

    return ret;
}

test.describe('Open form builder in a new window', () => {

  test.beforeEach(async ({page}) => {
    browserConsole = PWUtils.captureBrowserConsole(page);

    await page.goto(windowOpenTestPageUrl);
    await page.getByLabel('Form builder URL').fill(process.env.TEST_BASE_URL_SECOND);
  });

  [
    {fhirVersion: 'Default', expectedProfile: 'http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire'},
    {fhirVersion: 'STU3', expectedProfile: 'http://hl7.org/fhir/3.0/StructureDefinition/Questionnaire'},
    {fhirVersion: 'R4', expectedProfile: 'http://hl7.org/fhir/4.0/StructureDefinition/Questionnaire'},
    {fhirVersion: 'R5', expectedProfile: 'http://hl7.org/fhir/5.0/StructureDefinition/Questionnaire'}
  ].forEach(({fhirVersion, expectedProfile}) => {
    test(`should return ${fhirVersion} questionnaire`, async ({page}) => {

      const pagePromise = page.context().waitForEvent('page');
      await page.getByLabel('FHIR version').selectOption(fhirVersion);
      await page.getByRole('button', {name: 'Open form builder'}).click();
      const newPage = await pagePromise;
      await newPage.waitForLoadState('domcontentloaded');
      const formBuilderPO = new MainPO(newPage);
      await formBuilderPO.loadHomePage();
      await expect(formBuilderPO.page.getByText(MainPO.windowOpenerNotice)).toBeVisible();

      const initialQTitle = 'Form loaded from window-open-test.html';
      const messageData = {data: null};
      messageData.data = await getMessage(page, 'initialized');
      expect(messageData.data.type).toBe('initialized');
      messageData.data = await getMessage(page, 'updateQuestionnaire');
      expect(messageData.data.type).toBe('updateQuestionnaire');
      await page.getByRole('button', {name: 'Clear messages'}).click();
      await page.getByRole('button', {name: 'Post questionnaire'}).click();
      await expect(formBuilderPO.titleLocator).toHaveValue(initialQTitle);
      messageData.data = await getMessage(page, 'updateQuestionnaire');
      expect(messageData.data.type).toBe('updateQuestionnaire');
      expect(messageData.data.questionnaire.title).toBe(initialQTitle);
      expect(messageData.data.questionnaire.meta.profile[0]).toBe(expectedProfile);

      await page.getByRole('button', {name: 'Clear messages'}).click();
      await formBuilderPO.titleLocator.fill('');
      await formBuilderPO.titleLocator.fill('xxxx');
      messageData.data = await getMessage(page, 'updateQuestionnaire');
      expect(messageData.data.questionnaire.title).toBe('xxxx');
      expect(messageData.data.questionnaire.meta.profile[0]).toBe(expectedProfile);

      await page.getByRole('button', {name: 'Clear messages'}).click();
      await formBuilderPO.titleLocator.fill('');
      await formBuilderPO.titleLocator.fill('yyyy');

      const saveButton = formBuilderPO.page.getByRole('button', { name: 'Save & Close' });
      await expect(saveButton).toBeVisible();
      await expect(saveButton).toBeEnabled();

      await Promise.all([
        formBuilderPO.page.waitForEvent('close'),
        saveButton.click().catch(PWUtils.ignorePageCloseError),
      ]);

      messageData.data = await getMessage(page, 'closed');
      expect(messageData.data.questionnaire.title).toBe('yyyy');
      expect(messageData.data.questionnaire.meta.profile[0]).toBe(expectedProfile);
    });
  });

  test('should continue STU3 draft updates and confirm unsupported Binary fields on Save & Close', async ({page}) => {
    await page.getByLabel('FHIR version').selectOption('STU3');
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    const popup = await popupPromise;
    const editor = new MainPO(popup);
    await editor.loadHomePage();
    await expect(editor.titleLocator).toHaveValue('Form loaded from window-open-test.html');
    const securityContext = {reference: 'Patient/123', type: 'Patient'};
    await postHostQuestionnaire(page, {
      resourceType: 'Questionnaire', status: 'draft', title: 'Typed reference',
      contained: [{resourceType: 'Binary', id: 'asset', data: 'QQ==', contentType: 'text/plain', securityContext}]
    });
    await expect(page.locator('#updateQ')).toContainText('Typed reference');
    const save = popup.getByRole('button', {name: 'Save & Close'});
    const warning = popup.getByRole('dialog', {name: 'Contained resource compatibility'});
    await save.click();
    await expect(warning).toContainText('securityContext.type');
    await warning.getByRole('button', {name: 'Cancel'}).click();
    await expect(page.locator('#closedQ')).toBeEmpty();
    await save.click();
    await warning.getByRole('button', {name: 'Export anyway'}).click().catch(PWUtils.ignorePageCloseError);
    const {questionnaire} = await getMessage(page, 'closed');
    expect(questionnaire.contained).toEqual([{resourceType: 'Binary', id: 'asset', content: 'QQ==',
      contentType: 'text/plain', securityContext}]);
  });

  test('should send aborted if the window is closed when the questionnaire cannot be sent', async ({page}) => {
    const errorTitle = 'Questionnaire update not sent';
    const pagePromise = page.context().waitForEvent('page');
    await page.getByLabel('FHIR version').selectOption('R4');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    const newPage = await pagePromise;
    await newPage.waitForLoadState('domcontentloaded');
    const formBuilderPO = new MainPO(newPage);
    await formBuilderPO.loadHomePage();
    expect((await getMessage(page, 'initialized')).type).toBe('initialized');

    // The "ad" Quantity comparator is supported only in FHIR R5, so the questionnaire cannot be sent as R4.
    await page.evaluate(() => {
      const q = {
        resourceType: 'Questionnaire', status: 'draft', title: 'R5 only',
        useContext: [{
          code: {system: 'http://terminology.hl7.org/CodeSystem/usage-context-type', code: 'age'},
          valueQuantity: {value: 10, comparator: 'ad', unit: 'mL'}
        }],
        item: [{text: 'q one', linkId: 'q-1', type: 'string'}]
      };
      // @ts-ignore - fbWindow and originUrl are globals of window-open-test.html.
      fbWindow.postMessage({type: 'initialQuestionnaire', questionnaire: q}, originUrl);
    });
    const errorDialog = formBuilderPO.page.getByRole('dialog');
    await expect(formBuilderPO.page.getByText(errorTitle)).toBeVisible();
    await errorDialog.locator('button.btn-primary', {hasText: 'Close'}).click();

    // Save & Close fails and keeps the window open, then the user closes the window.
    await formBuilderPO.page.getByRole('button', {name: 'Save & Close'}).click();
    await expect(formBuilderPO.page.getByText(errorTitle)).toBeVisible();
    await errorDialog.locator('button.btn-primary', {hasText: 'Close'}).click();
    await formBuilderPO.page.close({runBeforeUnload: true});

    const aborted = await getMessage(page, 'aborted');
    expect(aborted.error).toContain('Quantity comparator "ad" is supported only in FHIR R5.');
    expect(aborted.questionnaire).toBeUndefined();
    await expect(page.locator('#closedQ')).toBeEmpty();
    expect(await messagesAfter(page, 'initialized')).not.toContain('closed');
  });

  test('should warn on the home page while another session is open in the browser', async ({page}) => {
    // A window-open session starts in the editor, so the warning appears on the other session's home page.
    const otherSession = await page.context().newPage();
    await otherSession.goto(process.env.TEST_BASE_URL_SECOND);
    const otherSessionPO = new MainPO(otherSession);
    await otherSessionPO.assertLFormsLoaded();
    await otherSessionPO.acceptAllTermsOfUse();
    const warning = otherSession.getByRole('status')
      .filter({hasText: 'One or more other NLM Form Builder sessions are open in this browser.'});
    await expect(warning).toHaveCount(0);

    const pagePromise = page.context().waitForEvent('page');
    await page.getByLabel('FHIR version').selectOption('R4');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    const newPage = await pagePromise;
    await newPage.waitForLoadState('domcontentloaded');
    await new MainPO(newPage).assertLFormsLoaded();
    await expect(newPage.getByText(MainPO.windowOpenerNotice)).toBeVisible();
    await expect(warning).toBeVisible();

    await newPage.close();
    await expect(warning).toHaveCount(0);
    await otherSession.close();
  });

  test('should not ask for confirmation when the window is closed during an autosave', async ({page}) => {
    const pagePromise = page.context().waitForEvent('page');
    await page.getByLabel('FHIR version').selectOption('R4');
    await page.getByRole('button', {name: 'Open form builder'}).click();
    const newPage = await pagePromise;
    await newPage.waitForLoadState('domcontentloaded');
    const formBuilderPO = new MainPO(newPage);
    await formBuilderPO.loadHomePage();
    expect((await getMessage(page, 'initialized')).type).toBe('initialized');
    await page.getByRole('button', {name: 'Post questionnaire'}).click();
    await expect(formBuilderPO.titleLocator).toHaveValue('Form loaded from window-open-test.html');
    await expect.poll(() => PWUtils.getAutoSavedItem(newPage, 'fhirQuestionnaire')).not.toBeNull();

    // The host receives every update, so a pending autosave does not hold the window open.
    await PWUtils.holdAutosaveWrites(newPage);
    await formBuilderPO.titleLocator.fill('Latest title');
    await expect.poll(() => PWUtils.hasPendingAutosaveWrites(newPage)).toBe(true);
    const dialogs: string[] = [];
    newPage.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      dialog.accept();
    });
    await Promise.all([newPage.waitForEvent('close'), newPage.close({runBeforeUnload: true})]);

    expect(dialogs).toEqual([]);
  });
});
