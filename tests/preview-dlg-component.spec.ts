import {test, expect} from '@playwright/test';
import {MainPO} from "./po/main-po";
import {PWUtils} from "./pw-utils";

test.use({launchOptions: {
  slowMo: 50,
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--disable-features=OverlayScrollbar,FluentOverlayScrollbar']
}});

test.describe('preview-dlg-component.spec.ts', () => {

  test.describe('with classic scrollbars', () => {
    test('should show a compact restriction warning and expand details with one scrollbar', async ({page}, testInfo) => {
      await page.goto('/');
      await new MainPO(page).loadFLPage();
      const extension = (name: string, value: object) => ({url: `http://hl7.org/fhir/StructureDefinition/${name}`, ...value});
      const questionnaire = {
        resourceType: 'Questionnaire', status: 'draft', title: 'Many restriction issues',
        item: [{linkId: 'details', text: 'Details', type: 'group', item: [
          {linkId: 'size', text: 'Attachment', type: 'attachment', extension: [extension('maxSize', {valueDecimal: '-1 MB'})]},
          {linkId: 'length', text: 'Name', type: 'string', maxLength: 2, extension: [extension('minLength', {valueInteger: 5})]},
          ...Array.from({length: 18}, (_, index) => ({
            linkId: `pattern-${index}`, text: `Reference ${index}`, type: 'string',
            extension: [extension('regex', {valueString: '[abc'})]
          }))
        ]}]
      };
      await page.locator('input[type="file"]').setInputFiles({
        name: 'many-restriction-issues.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))
      });
      await page.getByRole('dialog', {name: 'Review restriction issues', exact: true})
        .getByRole('button', {name: 'Continue import'}).click();
      await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);

      for (let attempt = 0; attempt < 2; attempt++) {
        await PWUtils.clickMenuBarButton(page, 'Preview');
        const preview = page.locator('lfb-preview-dlg');
        const warning = preview.locator('.preview-restriction-warning');
        const renderedTab = preview.getByRole('tab', {name: 'View Rendered Form', exact: true});
        await expect(preview).toBeVisible();
        await expect(page.locator('lfb-restriction-conflict-dlg')).toHaveCount(0);
        await expect(warning).toHaveClass(/alert-warning/);
        await expect(warning).toContainText('21 restriction issues.');
        await expect(warning).toContainText('Original values are retained and may affect Preview.');
        const details = warning.locator('#previewRestrictionIssues');
        const toggle = warning.getByRole('button');
        await expect(toggle).toHaveText('Show issues');
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(details).toBeHidden();
        await expect(renderedTab).toBeInViewport();
        const collapsedHeight = (await warning.boundingBox()).height;
        expect(collapsedHeight).toBeLessThan(100);
        if (attempt === 0) await page.screenshot({path: testInfo.outputPath('preview-warning-collapsed.png')});
        await toggle.click();
        await expect(toggle).toHaveText('Hide issues');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(details).toBeVisible();
        await expect(warning.locator('.table-responsive')).toHaveCSS('overflow-y', 'hidden');
        await expect(warning.locator('tbody tr')).toHaveCount(21);
        await expect(warning).toContainText('The original values are retained in this preview.');
        await expect(warning).toContainText('Some values are not valid FHIR.');
        await expect(warning).toContainText('These errors may affect how the form behaves in Preview.');
        await expect(warning).toContainText('Maximum size cannot be negative.');
        await expect(warning).toContainText('Maximum length must be greater than or equal to minimum length.');
        await expect(warning).toContainText('Minimum length must be less than or equal to maximum length.');
        await expect(warning).toContainText('Regex pattern is invalid.');
        const warningBox = await warning.boundingBox();
        const tabBox = await renderedTab.boundingBox();
        expect(warningBox.y + warningBox.height).toBeLessThanOrEqual(tabBox.y);
        const content = preview.locator('mat-dialog-content');
        const verticalScrollers = () => preview.evaluate(el => Array.from(el.querySelectorAll('*'))
          // CodeMirror keeps its typing textarea clipped inside a zero-height wrapper.
          .filter((element: HTMLElement) => !element.matches('.CodeMirror textarea')
            && element.clientWidth > 1 && element.clientHeight > 1
            && element.scrollHeight > element.clientHeight
            && ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
          .map(element => element.tagName));
        await expect.poll(verticalScrollers).toEqual(['MAT-DIALOG-CONTENT']);
        await warning.getByText('linkId: pattern-17', {exact: true}).scrollIntoViewIfNeeded();
        await expect(warning.getByText('linkId: pattern-17', {exact: true})).toBeInViewport();
        await expect.poll(() => content.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
        await toggle.click();
        await expect(details).toBeHidden();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(renderedTab).toBeInViewport();
        await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
        await expect(preview.locator('.CodeMirror')).toBeVisible();
        await expect(details).toBeHidden();
        await toggle.focus();
        await page.keyboard.press('Space');
        await expect(details).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        // The warning itself must not introduce nested vertical scrolling.
        await expect(warning.locator('.table-responsive')).toHaveCSS('overflow-y', 'hidden');
        await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
        expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(questionnaire.item);
        await content.evaluate(el => el.scrollTop = 0);
        if (attempt === 0) await page.screenshot({path: testInfo.outputPath('preview-warning-expanded.png')});
        await preview.getByRole('button', {name: 'Close', exact: true}).click();
        await expect(preview).toHaveCount(0);
      }
    });
  });

  test('should render a bounded JSON viewport for a large questionnaire and copy the complete document', async ({page}) => {
    await page.goto('/');
    await new MainPO(page).loadFLPage();
    const questionnaire = {
      resourceType: 'Questionnaire', status: 'draft', title: 'Large JSON preview',
      item: Array.from({length: 1000}, (_, index) => ({
        linkId: `question-${index}`, text: `Question ${index}`, type: 'string', maxLength: 40
      }))
    };
    await page.locator('input[type="file"]').setInputFiles({
      name: 'large-preview.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(questionnaire))
    });
    await expect(page.locator('lfb-form-fields').getByLabel('Title', {exact: true})).toHaveValue(questionnaire.title);
    await PWUtils.clickMenuBarButton(page, 'Preview');
    const preview = page.locator('lfb-preview-dlg');
    await preview.getByRole('tab', {name: 'View/Validate Questionnaire JSON', exact: true}).click();
    for (const version of ['R4', 'R5']) {
      await preview.getByRole('tab', {name: `${version} Version`, exact: true}).click();
      const editor = preview.locator('.CodeMirror');
      await expect(editor).toHaveCount(1);
      await expect(editor).toBeVisible();
      const dimensions = await editor.evaluate((element: any) => ({
        documentLines: element.CodeMirror.lineCount(),
        renderedLines: element.querySelectorAll('.CodeMirror-line').length,
        height: element.getBoundingClientRect().height,
        dialogHeight: element.closest('mat-dialog-content').getBoundingClientRect().height
      }));
      expect(dimensions.documentLines).toBeGreaterThan(6000);
      expect(dimensions.renderedLines).toBeLessThan(200);
      expect(dimensions.height).toBeGreaterThan(0);
      expect(dimensions.height).toBeLessThanOrEqual(dimensions.dialogHeight);
      await editor.evaluate((element: any) => element.CodeMirror.scrollIntoView({
        line: element.CodeMirror.lineCount() - 1, ch: 0
      }));
      await expect.poll(() => editor.evaluate((element: any) => element.CodeMirror.getViewport().from)).toBeGreaterThan(1000);
      await preview.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
      expect(JSON.parse(await PWUtils.getClipboardContent(page)).item).toEqual(questionnaire.item);
    }
  });

  test.describe('Run validations', () => {
    let mainPO: MainPO;

    test.beforeEach(async ({page}) => {
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadHomePage();

      // Set up mocks for http calls.
      // For R5 version
      await page.route('https://a.com/r5/metadata?_*', async (route) => {
        await route.fulfill({
          json: {
            resourceType: "CapabilityStatement",
            // Uses implementation.url for further calls.
            implementation: {url: "https://a-proxy.com/r5"},
            fhirVersion: "5.0.0"
          }
        });
      });
      await page.route('https://a-proxy.com/r5/Questionnaire/$validate', async (route) => {
        await route.fulfill({
          json: {
            resourceType: "OperationOutcome",
            issue: [ {
              severity: "fatal",
              diagnostics: "Dummy fatal from r5",
              location: [ "Questionnaire", "Line 1, Col 2" ]
            }, {
              severity: "error",
              diagnostics: "Dummy error",
              location: [ "Questionnaire", "Line 2, Col 4" ]
            }, {
              // Only fatal and errors are reported
              severity: "warning",
              diagnostics: "Should be ignored",
              location: [ "Questionnaire", "Line 3, Col 0" ]
            } ]
          }
        });
      });

      // For some reason mocking with search params is not working. Using a separate url for search params.
      await page.route('https://aa.com/r5/metadata?_*', async (route) => {
        await route.fulfill({
          json: {
            resourceType: "CapabilityStatement",
            implementation: {url: "https://aa-proxy.com/r5"},
            fhirVersion: "5.0.0"
          }
        });
      });
      // Test 'No errors' alert box
      await page.route('https://aa-proxy.com/r5/Questionnaire/$validate**', async (route) => {
        await route.fulfill({
          json: {
            resourceType: "OperationOutcome",
            issue: [ {
              severity: "warning",
              diagnostics: "Should be ignored",
              location: [ "Questionnaire", "Line 3, Col 0" ]
            } ]
          }
        });
      });

      // For R4 version
      await page.route('https://b.com/r4/metadata?_*', async (route) => {
        await route.fulfill({
          json: {
            "resourceType": "CapabilityStatement",
            "implementation": {"url": "https://b-proxy.com/r4"},
            "fhirVersion": "4.0.1"
          }
        });
      });
      await page.route('https://b-proxy.com/r4/Questionnaire/$validate', async (route) => {
        await route.fulfill({
          json: {
            "resourceType": "OperationOutcome",
            "issue": [ {
              "severity": "error",
              "diagnostics": "Dummy error from r4",
              "location": [ "Questionnaire", "Line 1, Col 2" ]
            } ]
          }
        });
      });

      // For STU3 version
      await page.route('https://c.com/r3/metadata?_*', async (route) => {
        await route.fulfill({
          json: {
            "resourceType": "CapabilityStatement",
            "implementation": {"url": "https://c-proxy.com/r3"},
            "fhirVersion": "3.0.2"
          }
        });
      });
      await page.route('https://c-proxy.com/r3/Questionnaire/$validate', async (route) => {
        await route.fulfill({
          json: {
            "resourceType": "OperationOutcome",
            "issue": [ {
              "severity": "error",
              "diagnostics": "Dummy error from r3",
              "location": [ "Questionnaire", "Line 1, Col 2" ]
            } ]
          }
        });
      });
    });

    test('should display JSON content, copy clipboard, validate errors, alert for no errors etc.', async({page}) => {
      const noErrorAlertLocator = page.getByText('No errors found');
      const errorPanelLocator = page.locator('div.accordion > div.accordion-item');
      const firstErrorLocator = errorPanelLocator.locator('div.card > ul > li:first-child');
      const secondErrorLocator = errorPanelLocator.locator('div.card > ul > li:nth-child(2)');
      await page.getByLabel('Start from scratch').click();
      await page.getByRole('button', {name: 'Continue'}).click();
      const fileJson = await PWUtils.uploadFile(page, 'contained-example.json');
      await PWUtils.clickMenuBarButton(page, 'Preview');
      await page.getByRole('tab', { name: 'View/Validate Questionnaire JSON' }).click();
      await page.getByRole('button', {name: 'Copy questionnaire to clipboard'}).click();
      const fbJson = JSON.parse(await PWUtils.getClipboardContent(page));
      expect(fbJson.contained).toEqual(fileJson.contained);

      const inputEl = page.getByRole('combobox', {name: 'URL of a FHIR server to run the validation'});
      await inputEl.clear();
      expect(await page.getByRole('listbox').isVisible()).toBe(true);
      // Default is R4
      // Should show validation errors
      await inputEl.fill('https://b.com/r4');
      await page.getByRole('button', {name: 'Run Validation'}).click();
      expect(await firstErrorLocator.innerText()).toMatch(/Error: Dummy error from r4/);
      expect(await errorPanelLocator.isVisible()).toBe(true);
      await expect(noErrorAlertLocator).not.toBeAttached();

      // R5 version
      await page.getByRole('tab', {name: 'R5 Version'}).click();

      await inputEl.fill('https://a.com/r5');
      await page.getByRole('button', {name: 'Run Validation'}).click();
      await expect(firstErrorLocator).toHaveText(/Fatal: Dummy fatal from r5/);
      await expect(secondErrorLocator).toHaveText(/Error: Dummy error/);
      await expect(noErrorAlertLocator).not.toBeAttached();

      await page.getByRole('button', {name: 'Copy validation errors to clipboard'}).click();
      const clipboard = await PWUtils.getClipboardContent(page);
      expect(clipboard).toMatch(/Fatal: Dummy fatal from r5/);

      await page.getByRole('button', {name: 'Hide'}).click();
      expect(await errorPanelLocator.isVisible()).toBe(true);
      await expect(firstErrorLocator).toBeHidden(); // TODO - This line passes assertion for *.toBeVisible() also ??

      await page.getByRole('button', {name: 'Show'}).click();
      await expect(firstErrorLocator).toBeVisible();

      await inputEl.clear();
      // Should show alert for no errors.
      await inputEl.fill('https://aa.com/r5/Questionnaire/$validate?a=b');
      await page.getByRole('button', {name: 'Run Validation'}).click();
      await expect(noErrorAlertLocator).toBeAttached();
      await expect(errorPanelLocator).not.toBeAttached();
      await page.getByRole('tab', {name: 'R4 Version'}).click();
      await expect(noErrorAlertLocator).not.toBeAttached();

      // STU3 version
      await page.getByRole('tab',{name: 'STU3 Version'}).click();
      await expect(noErrorAlertLocator).not.toBeAttached();

      await inputEl.clear();

      await inputEl.fill('https://c.com/r3');
      await page.getByRole('button', {name: 'Run Validation'}).click();
      expect(await firstErrorLocator.innerText()).toMatch(/Error: Dummy error from r3/);
      expect(await errorPanelLocator.isVisible()).toBe(true);
      await expect(noErrorAlertLocator).not.toBeAttached();
    });
  });

  test.describe('Preferred terminology server warning', () => {
    let mainPO: MainPO;

    test.beforeEach(async ({page}) => {
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadHomePage();
      // Choose "Import existing" -> "Local file" so the file input is available on
      // the home page (importLocalFile sets it directly; avoids the file-chooser race).
      await page.locator('input[type="radio"][value="existing"]').click();
      await page.locator('input[type="radio"][value="local"]').click();
    });

    test('should warn in the rendered preview when an item has an answerValueSet but no terminology server is set', async ({page}) => {
      // answer-value-set-sample.json has a single 'choice' item (linkId '1') whose
      // answerValueSet is 'http://example.org' and whose preferredTerminologyServer
      // extension has an empty valueUrl, so no terminology server is in scope.
      // Stub value set expansion to avoid a real network round-trip while the form renders;
      // it does not affect the warning, which is derived from the questionnaire content.
      await page.route('**/ValueSet/$expand**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/fhir+json',
          json: {resourceType: 'ValueSet', expansion: {contains: []}}
        });
      });

      await PWUtils.importLocalFile(page, 'answer-value-set-sample.json');
      const titleField = page.locator('lfb-form-fields').getByLabel('Title', {exact: true});
      await expect(titleField).toHaveValue('Answer value set form');

      // Open the preview dialog and switch to the rendered LForms widget.
      await PWUtils.clickMenuBarButton(page, 'Preview');
      await page.getByRole('tab', {name: 'View Rendered Form'}).click();

      const form = page.locator('wc-lhc-form');
      await expect(form).toBeVisible({timeout: 15000});

      // The warning is derived from the questionnaire content, so the user is warned about
      // the missing preferred terminology server regardless of the default server the
      // preview uses to render answer lists. It also names the affected item by linkId
      // (the fixture item's linkId is '1').
      const tsWarning = form.locator('..').locator('.preferred-terminology-server-warning');
      await expect(tsWarning).toBeVisible();
      await expect(tsWarning).toContainText('does not specify a preferred terminology server');
      await expect(tsWarning).toContainText("'1'");


      await PWUtils.clickDialogButton(page, {selector: 'lfb-preview-dlg'}, 'Close');
    });

    test('should not warn in the preview when the questionnaire specifies a terminology server', async ({page}) => {
      // This fixture's answerValueSet items point at real SNOMED/clinicaltables servers.
      // Stub value set expansion only to avoid those real network round-trips while the form
      // renders; it does not affect the warning, which is derived from the questionnaire.
      await page.route('**/ValueSet/$expand**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/fhir+json',
          json: {resourceType: 'ValueSet', expansion: {contains: []}}
        });
      });

      // Every answerValueSet item in this fixture has a preferred terminology server extension.
      await PWUtils.importLocalFile(page, 'snomed-answer-value-set-sample.json');
      const titleField = page.locator('lfb-form-fields').getByLabel('Title', {exact: true});
      await expect(titleField).toHaveValue('SNOMED answer value set form');

      await PWUtils.clickMenuBarButton(page, 'Preview');
      await page.getByRole('tab', {name: 'View Rendered Form'}).click();

      const form = page.locator('wc-lhc-form');
      await expect(form).toBeVisible({timeout: 15000});

      // No proactive terminology-server warning, because the questionnaire includes one.
      await expect(form.locator('..').locator('.preferred-terminology-server-warning')).toHaveCount(0);

      await PWUtils.clickDialogButton(page, {selector: 'lfb-preview-dlg'}, 'Close');
    });
  });
});
