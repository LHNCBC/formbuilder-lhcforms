import { test, expect, type Page } from '@playwright/test';
import { MainPO } from './po/main-po';
import { PWUtils } from './pw-utils';
import {
  EXTENSION_URL_CHOICE_ORIENTATION,
  EXTENSION_URL_COLUMN_COUNT,
  EXTENSION_URL_COLUMN_COUNT_LEGACY
} from '../src/app/lib/constants/constants';

const itemControlExtensions = {
  'drop-down': {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'drop-down',
        display: 'Drop down',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  autocomplete: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'autocomplete',
        display: 'Auto-complete',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  'radio-button': {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'radio-button',
        display: 'Radio Button',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  'check-box': {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'check-box',
        display: 'Check-box',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  }
};

const choiceOrientationExtension = (valueCode: 'horizontal' | 'vertical') => ({
  url: EXTENSION_URL_CHOICE_ORIENTATION,
  valueCode
});

const columnCountExtension = (valuePositiveInt: number) => ({
  url: EXTENSION_URL_COLUMN_COUNT,
  valuePositiveInt
});

const groupItemControlExtensions = {
  list: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'list',
        display: 'List',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  table: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'table',
        display: 'Vertical Answer Table',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  htable: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'htable',
        display: 'Horizontal Answer Table',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  gtable: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'gtable',
        display: 'Group Table',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  grid: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'grid',
        display: 'Group Grid',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  header: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'header',
        display: 'Header',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  footer: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'footer',
        display: 'Footer',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  page: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'page',
        display: 'Page',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  },
  'tab-container': {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        code: 'tab-container',
        display: 'Tab Container',
        system: 'http://hl7.org/fhir/questionnaire-item-control'
      }]
    }
  }
};

const displayItemControlExtensions = {
  inline: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'inline',
        display: 'In-line'
      }]
    }
  },
  prompt: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'prompt',
        display: 'Prompt'
      }]
    }
  },
  unit: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'unit',
        display: 'Unit'
      }]
    }
  },
  lower: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'lower',
        display: 'Lower-bound'
      }]
    }
  },
  upper: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'upper',
        display: 'Upper-bound'
      }]
    }
  },
  flyover: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'flyover',
        display: 'Fly-over'
      }]
    }
  },
  legal: {
    url: 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl',
    valueCodeableConcept: {
      coding: [{
        system: 'http://hl7.org/fhir/questionnaire-item-control',
        code: 'legal',
        display: 'Legal-Button'
      }]
    }
  }
};

test.describe('Item control', () => {
  let mainPO: MainPO;

  test.describe('Item control options (new item)', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadILPage();

      const questionTextField = await PWUtils.getItemTextField(page);
      await expect(questionTextField).toHaveValue('Item 0', { timeout: 10000 });
      await expect(page.locator('.spinner-border')).not.toBeVisible({ timeout: 10000 });
    });

    test('should create item-control extension with autocomplete option', async ({ page }) => {
      const dropDownBtn = '[for^="__\\$itemControl\\.drop-down"]';
      const radioBtn = '[for^="__\\$itemControl\\.radio-button"]';
      const checkboxBtn = '[for^="__\\$itemControl\\.check-box"]';
      const acBtn = '[for^="__\\$itemControl\\.autocomplete"]';

      const dropDownRadio = '#__\\$itemControl\\.drop-down';
      const unspecifiedRadio = '#__\\$itemControl\\.unspecified';
      const checkboxRadio = '#__\\$itemControl\\.check-box';

      await PWUtils.selectDataType(page, 'coding');

      await PWUtils.clickRadioButton(page, 'Create answer list', 'Yes');
      await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow free text');

      const nonSnomedMethod = page.locator('[for^="__\\$answerOptionMethods_value-set"]');
      const answerOptionMethod = page.locator('[for^="__\\$answerOptionMethods_answer-option"]');
      const snomedMethod = page.locator('[for^="__\\$answerOptionMethods_snomed-value-set"]');

      await answerOptionMethod.click();

      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(unspecifiedRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toBeVisible();
      await expect(page.locator(checkboxBtn)).toHaveCount(0);
      await expect(page.locator(acBtn)).toHaveCount(0);

      for (const vsMethod of [snomedMethod, nonSnomedMethod]) {
        await vsMethod.click();
        await expect(page.locator(dropDownBtn)).toBeVisible();
        await expect(page.locator(unspecifiedRadio)).toBeChecked();
        await expect(page.locator(radioBtn)).toBeVisible();
        await expect(page.locator(checkboxBtn)).toHaveCount(0);
        await expect(page.locator(acBtn)).toBeVisible();
      }

      await snomedMethod.click();

      for (const option of ['radio-button', 'autocomplete'] as const) {
        const optBtn = page.locator(`[for^="__\\$itemControl\\.${option}"]`);
        const optRadioId = page.locator(`#__\\$itemControl\\.${option}`);

        await optBtn.click();
        await expect(optRadioId).toBeChecked();

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([itemControlExtensions[option]]);
      }

      await page.locator(dropDownBtn).click();
      await expect(page.locator(dropDownRadio)).toBeChecked();

      const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(json.item[0].extension).toEqual([itemControlExtensions['drop-down']]);

      await PWUtils.clickRadioButton(page, 'Allow repeating question?', 'Yes');

      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toHaveCount(0);
      await expect(page.locator(checkboxBtn)).toBeVisible();
      await expect(page.locator(acBtn)).toBeVisible();

      await page.locator(checkboxBtn).click();
      await expect(page.locator(checkboxRadio)).toBeChecked();

      const repeatJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(repeatJson.item[0].extension).toEqual([itemControlExtensions['check-box']]);
    });

    test.describe('Choice orientation and column count', () => {
      async function prepareAnswerListItem(page: Page, repeated = false) {
        await PWUtils.selectDataType(page, 'coding');
        await PWUtils.clickRadioButton(page, 'Create answer list', 'Yes');
        await PWUtils.clickRadioButton(page, 'Answer constraint', 'Allow free text');
        if (repeated) {
          await PWUtils.clickRadioButton(page, 'Allow repeating question?', 'Yes');
        }
      }

      async function expectChoiceLayoutFieldsVisible(page: Page) {
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toBeVisible();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toBeVisible();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Unspecified')).toBeVisible();
        await expect(page.locator('#__\\$columnCount')).toBeVisible();
      }

      test('should export horizontal orientation and column count for radio-button layout', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await expectChoiceLayoutFieldsVisible(page);

        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('3');

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('horizontal'),
          columnCountExtension(3)
        ]);
      });

      test('should export vertical orientation and column count for check-box layout', async ({ page }) => {
        await prepareAnswerListItem(page, true);

        await page.locator('[for^="__\\$itemControl\\.check-box"]').click();
        await expectChoiceLayoutFieldsVisible(page);

        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Vertical');
        await page.locator('#__\\$columnCount').fill('2');

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['check-box'],
          choiceOrientationExtension('vertical'),
          columnCountExtension(2)
        ]);
      });

      test('should apply R4 and STU3 choice-layout export compatibility', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('3');

        for (const version of ['R4', 'STU3']) {
          let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
          expect(json.item[0].type).toBe('open-choice');
          expect(json.item[0].extension).toEqual([
            itemControlExtensions['radio-button'],
            choiceOrientationExtension('horizontal'),
            columnCountExtension(3)
          ]);

          await PWUtils.selectDataType(page, 'string');

          json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
          expect(json.item[0].type).toBe('string');
          expect(json.item[0].extension).toEqual(version === 'R4'
            ? [itemControlExtensions['radio-button'], columnCountExtension(3)]
            : [itemControlExtensions['radio-button']]);

          await PWUtils.selectDataType(page, 'coding');
        }
      });

      test('should enforce the FHIR positiveInt range for column count', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        const columnCount = page.locator('#__\\$columnCount');
        const errorMessage = columnCount.locator('..').locator('small.text-danger[role="alert"]');

        await columnCount.fill('2147483647');
        await expect(columnCount).not.toHaveClass(/ng-invalid/);
        let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          columnCountExtension(2147483647)
        ]);

        for (const invalidValue of ['0', '-1', '1.5', '2147483648']) {
          await columnCount.fill(invalidValue);
          await expect(columnCount).toHaveClass(/ng-invalid/);
          await expect(columnCount).toHaveClass(/is-invalid/);
          await expect(errorMessage).toBeVisible();

          json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
          expect(json.item[0].extension).toEqual([itemControlExtensions['radio-button']]);
        }

        await columnCount.fill('2');
        await expect(columnCount).not.toHaveClass(/ng-invalid/);
        await expect(columnCount).not.toHaveClass(/is-invalid/);
        await expect(errorMessage).toHaveCount(0);

        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          columnCountExtension(2)
        ]);
      });

      test('should hide and preserve orientation and column count for drop-down layout', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('4');

        await page.locator('[for^="__\\$itemControl\\.drop-down"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['drop-down'],
          choiceOrientationExtension('horizontal'),
          columnCountExtension(4)
        ]);
      });

      test('should hide and preserve orientation and column count for autocomplete layout', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('4');

        await page.locator('[for^="__\\$answerOptionMethods_snomed-value-set"]').click();
        await page.locator('[for^="__\\$itemControl\\.autocomplete"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions.autocomplete,
          choiceOrientationExtension('horizontal'),
          columnCountExtension(4)
        ]);
      });

      test('should hide and preserve orientation and column count when item control is unspecified', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('4');

        await page.locator('[for^="__\\$itemControl\\.unspecified"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          choiceOrientationExtension('horizontal'),
          columnCountExtension(4)
        ]);
      });

      test('should preserve choice layout extensions when item control is reselected', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('3');

        await page.locator('[for^="__\\$itemControl\\.unspecified"]').click();
        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('3');

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toHaveLength(3);
        expect(json.item[0].extension).toEqual(expect.arrayContaining([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('horizontal'),
          columnCountExtension(3)
        ]));
      });

      test('should preserve column count when choice orientation is unspecified', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Vertical');
        await page.locator('#__\\$columnCount').fill('3');

        let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('vertical'),
          columnCountExtension(3)
        ]);

        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Unspecified');
        await expect(page.locator('#__\\$columnCount')).toHaveValue('3');

        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          columnCountExtension(3)
        ]);
      });

      test('should edit imported layout extensions without an item-control extension', async ({ page }) => {
        await PWUtils.uploadFile(page, 'choice-layout-without-item-control.json', true);
        await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
        await expect(page.locator('.spinner-border')).not.toBeVisible();

        await expect(PWUtils.getRadioButton(page, 'Answer list layout', 'Unspecified')).toBeChecked();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        const importedJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(importedJson.item[0].extension).toEqual([
          choiceOrientationExtension('vertical'),
          columnCountExtension(3)
        ]);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('3');

        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Unspecified');
        await page.locator('#__\\$columnCount').fill('');
        await page.locator('[for^="__\\$itemControl\\.unspecified"]').click();

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toBeUndefined();
      });

      test('should migrate legacy column count to the canonical extension on edit and export', async ({ page }) => {
        await PWUtils.uploadFile(page, 'choice-layout-legacy-column-count.json', true);
        await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
        await expect(page.locator('.spinner-border')).not.toBeVisible();

        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);
        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();

        const columnCount = page.locator('#__\\$columnCount');
        await expect(columnCount).toHaveValue('2');
        await columnCount.fill('3');

        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          columnCountExtension(3)
        ]);
        expect(json.item[0].extension.some((extension) =>
          extension.url === EXTENSION_URL_COLUMN_COUNT_LEGACY
        )).toBe(false);
      });

      test('should exclude choice layout extensions while the answer list is disabled', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Vertical');
        await page.locator('#__\\$columnCount').fill('2');

        await PWUtils.clickRadioButton(page, 'Create answer list', 'No');

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        const disabledJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(disabledJson.item[0].extension).toBeUndefined();

        await PWUtils.clickRadioButton(page, 'Create answer list', 'Yes');

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        let enabledJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(enabledJson.item[0].extension).toBeUndefined();

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Vertical')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('2');

        enabledJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(enabledJson.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('vertical'),
          columnCountExtension(2)
        ]);
      });

      test('should discard choice layout settings when item type no longer supports an answer list', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('3');

        await PWUtils.selectDataType(page, 'boolean');

        let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toBeUndefined();

        await PWUtils.selectDataType(page, 'coding');

        await expect(page.locator('#__\\$itemControl\\.unspecified')).toBeChecked();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Unspecified')).toHaveCount(0);
        await expect(page.locator('#__\\$columnCount')).toHaveCount(0);

        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toBeUndefined();

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();

        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Unspecified')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('');

        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([itemControlExtensions['radio-button']]);
      });

      test('should preserve valid choice layout settings across compatible item types', async ({ page }) => {
        await prepareAnswerListItem(page);

        await page.locator('[for^="__\\$itemControl\\.radio-button"]').click();
        await PWUtils.clickRadioButton(page, 'Choice orientation', 'Horizontal');
        await page.locator('#__\\$columnCount').fill('3');

        await PWUtils.selectDataType(page, 'string');

        await expect(page.locator('#__\\$itemControl\\.radio-button')).toBeChecked();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('3');

        let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('horizontal'),
          columnCountExtension(3)
        ]);

        await PWUtils.selectDataType(page, 'coding');

        await expect(page.locator('#__\\$itemControl\\.radio-button')).toBeChecked();
        await expect(PWUtils.getRadioButton(page, 'Choice orientation', 'Horizontal')).toBeChecked();
        await expect(page.locator('#__\\$columnCount')).toHaveValue('3');

        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[0].extension).toEqual([
          itemControlExtensions['radio-button'],
          choiceOrientationExtension('horizontal'),
          columnCountExtension(3)
        ]);
      });
    });

    test('should import with item having item-control extension', async ({ page }) => {
      const dropDownBtn = '[for^="__\\$itemControl\\.drop-down"]';
      const radioBtn = '[for^="__\\$itemControl\\.radio-button"]';
      const checkboxBtn = '[for^="__\\$itemControl\\.check-box"]';
      const acBtn = '[for^="__\\$itemControl\\.autocomplete"]';

      const dropDownRadio = '#__\\$itemControl\\.drop-down';
      const unspecifiedRadio = '#__\\$itemControl\\.unspecified';
      const checkRadio = '#__\\$itemControl\\.check-box';
      const radioRadio = '#__\\$itemControl\\.radio-button';
      const acRadio = '#__\\$itemControl\\.autocomplete';

      const answerMethodsAnswerOptionRadio = '#__\\$answerOptionMethods_answer-option';
      const answerMethodsValueSetRadio = '#__\\$answerOptionMethods_value-set';

      await PWUtils.uploadFile(page, 'item-control-sample.json', true);

      const titleField = await page.locator('lfb-form-fields').getByLabel('Title', { exact: true });
      await expect(titleField).toHaveValue('Item control sample form');
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      await expect(page.locator('.spinner-border')).not.toBeVisible();

      await expect(page.locator(answerMethodsAnswerOptionRadio)).toBeChecked();
      await expect(page.locator(dropDownRadio)).toBeVisible();
      // Intentional change. In the absence of item-control extension, the UI should default to `Unspecified`
      // instead of `Drop-down`. -AKK
      await expect(page.locator(unspecifiedRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toBeVisible();
      await expect(page.locator(acBtn)).toHaveCount(0);
      await expect(page.locator(checkboxBtn)).toHaveCount(0);

      let qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].type).toBe('coding');
      expect(qJson.item[0].text).toBe('Answer option dropdown');
      // Intentional change. It should not add any item-control extension
      // if the extension is missing in the source JSON.
      // It should only rely on the UI selection for item control extension. -AKK
      expect(qJson.item[0].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Answer option radio-button');
      await expect(page.locator(answerMethodsAnswerOptionRadio)).toBeChecked();
      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).not.toBeChecked();
      await expect(page.locator(radioBtn)).toBeVisible();
      await expect(page.locator(radioRadio)).toBeChecked();
      await expect(page.locator(acBtn)).toHaveCount(0);
      await expect(page.locator(checkboxBtn)).toHaveCount(0);

      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[1].type).toBe('coding');
      expect(qJson.item[1].text).toBe('Answer option radio-button');
      expect(qJson.item[1].extension).toEqual([itemControlExtensions['radio-button']]);

      await PWUtils.clickTreeNode(page, 'Answer option check-box');
      await expect(page.locator(answerMethodsAnswerOptionRadio)).toBeChecked();
      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).not.toBeChecked();
      await expect(page.locator(checkboxBtn)).toBeVisible();
      await expect(page.locator(checkRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toHaveCount(0);
      await expect(page.locator(acBtn)).toHaveCount(0);

      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[2].type).toBe('coding');
      expect(qJson.item[2].text).toBe('Answer option check-box');
      expect(qJson.item[2].repeats).toBe(true);
      expect(qJson.item[2].extension).toEqual([itemControlExtensions['check-box']]);

      await PWUtils.clickTreeNode(page, 'Valueset autocomplete');
      await expect(page.locator(answerMethodsValueSetRadio)).toBeChecked();
      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).not.toBeChecked();
      await expect(page.locator(acBtn)).toBeVisible();
      await expect(page.locator(acRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toBeVisible();
      await expect(page.locator(radioRadio)).not.toBeChecked();
      await expect(page.locator(checkboxBtn)).toHaveCount(0);

      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[3].type).toBe('coding');
      expect(qJson.item[3].text).toBe('Valueset autocomplete');
      expect(qJson.item[3].extension[1]).toEqual(itemControlExtensions.autocomplete);

      await PWUtils.clickTreeNode(page, 'Valueset radio-button');
      await expect(page.locator(answerMethodsValueSetRadio)).toBeChecked();
      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).not.toBeChecked();
      await expect(page.locator(acBtn)).toBeVisible();
      await expect(page.locator(acRadio)).not.toBeChecked();
      await expect(page.locator(radioBtn)).toBeVisible();
      await expect(page.locator(radioRadio)).toBeChecked();
      await expect(page.locator(checkboxBtn)).toHaveCount(0);

      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[4].type).toBe('coding');
      expect(qJson.item[4].text).toBe('Valueset radio-button');
      expect(qJson.item[4].extension[1]).toEqual(itemControlExtensions['radio-button']);

      await PWUtils.clickTreeNode(page, 'Valueset check-box');
      await expect(page.locator(answerMethodsValueSetRadio)).toBeChecked();
      await expect(page.locator(dropDownBtn)).toBeVisible();
      await expect(page.locator(dropDownRadio)).not.toBeChecked();
      await expect(page.locator(acBtn)).toBeVisible();
      await expect(page.locator(acRadio)).not.toBeChecked();
      await expect(page.locator(checkboxBtn)).toBeVisible();
      await expect(page.locator(checkRadio)).toBeChecked();
      await expect(page.locator(radioBtn)).toHaveCount(0);

      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[5].type).toBe('coding');
      expect(qJson.item[5].text).toBe('Valueset check-box');
      expect(qJson.item[5].repeats).toBe(true);
      expect(qJson.item[5].extension[1]).toEqual(itemControlExtensions['check-box']);
    });
  });

  test.describe('Group item control', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadILPage();

      await PWUtils.uploadFile(page, 'USSG-family-portrait.json', true);
      const titleField = await page.locator('lfb-form-fields').getByLabel('Title', { exact: true });
      await expect(titleField).toHaveValue('US Surgeon General family health portrait');

      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      await expect(page.locator('.spinner-border')).not.toBeVisible();
    });

    test('should create group item-control extension with autocomplete option', async ({ page }) => {
      const icgTag = 'lfb-item-control-group';
      const listBtn = '[for^="__\\$itemControlGroup\\.list"]';
      const verticalAnsTblBtn = '[for^="__\\$itemControlGroup\\.table"]';
      const horizontalAnsTblBtn = '[for^="__\\$itemControlGroup\\.htable"]';
      const groupTblBtn = '[for^="__\\$itemControlGroup\\.gtable"]';
      const groupGridBtn = '[for^="__\\$itemControlGroup\\.grid"]';
      const headerBtn = '[for^="__\\$itemControlGroup\\.header"]';
      const footerBtn = '[for^="__\\$itemControlGroup\\.footer"]';
      const pageBtn = '[for^="__\\$itemControlGroup\\.page"]';
      const tabContainerBtn = '[for^="__\\$itemControlGroup\\.tab-container"]';

      const listRadio = '#__\\$itemControlGroup\\.list';
      const verticalAnsTblRadio = '#__\\$itemControlGroup\\.table';
      const horizontalAnsTblRadio = '#__\\$itemControlGroup\\.htable';
      const groupTblRadio = '#__\\$itemControlGroup\\.gtable';
      const groupGridRadio = '#__\\$itemControlGroup\\.grid';
      const headerRadio = '#__\\$itemControlGroup\\.header';
      const footerRadio = '#__\\$itemControlGroup\\.footer';
      const pageRadio = '#__\\$itemControlGroup\\.page';
      const tabContainerRadio = '#__\\$itemControlGroup\\.tab-container';

      await PWUtils.expectDataTypeValue(page, /group/);
      await expect(page.locator(listRadio)).not.toBeChecked();

      // Select 'List' Group Item Control
      await page.locator(listBtn).click();
      await expect(page.locator(listRadio)).toBeChecked();
      let qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.list]);

      // Select 'Vertical Answer Table' Group Item Control
      await page.locator(verticalAnsTblBtn).click();
      await expect(page.locator(verticalAnsTblRadio)).toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.table]);

      // Select 'Horizontal Answer Table' Group Item Control
      await page.locator(horizontalAnsTblBtn).click();
      await expect(page.locator(horizontalAnsTblRadio)).toBeChecked();
      await expect(page.locator(horizontalAnsTblBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.htable]);

      // Select 'Group Table' Group Item Control
      await page.locator(groupTblBtn).click();
      await expect(page.locator(groupTblRadio)).toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.gtable]);

      // Select 'Group Grid' Group Item Control
      await page.locator(groupGridBtn).click();
      await expect(page.locator(groupGridRadio)).toBeChecked();
      await expect(page.locator(groupGridBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.grid]);

      // Select 'Header' Group Item Control
      await page.locator(headerBtn).click();
      await expect(page.locator(headerRadio)).toBeChecked();
      await expect(page.locator(headerBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.header]);

      // Select 'Footer' Group Item Control
      await page.locator(footerBtn).click();
      await expect(page.locator(footerRadio)).toBeChecked();
      await expect(page.locator(footerBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.footer]);

      // Select 'Page' Group Item Control
      await page.locator(pageBtn).click();
      await expect(page.locator(pageRadio)).toBeChecked();
      await expect(page.locator(pageBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.page]);

      // Select 'Tab Container' Group Item Control
      await page.locator(tabContainerBtn).click();
      await expect(page.locator(tabContainerRadio)).toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions['tab-container']]);
    });

    test('should be able to clear group item control selection', async ({ page }) => {
      const listBtn = '[for^="__\\$itemControlGroup\\.list"]';
      const listRadio = '#__\\$itemControlGroup\\.list';
      const unspecifiedBtn = '[for^="__\\$itemControlGroup\\.unspecified"]';
      const unspecifiedRadio = '#__\\$itemControlGroup\\.unspecified';

      await PWUtils.expectDataTypeValue(page, /group/);
      await expect(page.locator(listRadio)).not.toBeChecked();

      // Select 'List' Group Item Control.
      await page.locator(listBtn).click();
      await expect(page.locator(listRadio)).toBeChecked();
      let qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([groupItemControlExtensions.list]);

      // Clear the group item control selection
      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(unspecifiedRadio)).toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toBeUndefined();
    });

  });

  test.describe('Display item control', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadILPage();

      await PWUtils.uploadFile(page, 'display-item-control-sample.json', true);

      const titleField = await page.locator('lfb-form-fields').getByLabel('Title', { exact: true });
      await expect(titleField).toHaveValue('Display item control sample form');
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      await expect(page.locator('.spinner-border')).not.toBeVisible();
    });

    test('should display Display item-control extension', async ({ page }) => {
      const inlineBtn = '[for^="__\\$itemControlDisplay\\.inline"]';
      const lowerBtn = '[for^="__\\$itemControlDisplay\\.lower"]';
      const upperBtn = '[for^="__\\$itemControlDisplay\\.upper"]';
      const flyoverBtn = '[for^="__\\$itemControlDisplay\\.flyover"]';
      const legalBtn = '[for^="__\\$itemControlDisplay\\.legal"]';
      const unspecifiedBtn = '[for^="__\\$itemControlDisplay\\.unspecified"]';
      const inlineRadio = '#__\\$itemControlDisplay\\.inline';
      const promptRadio = '#__\\$itemControlDisplay\\.prompt';
      const unitRadio = '#__\\$itemControlDisplay\\.unit';
      const lowerRadio = '#__\\$itemControlDisplay\\.lower';
      const upperRadio = '#__\\$itemControlDisplay\\.upper';
      const flyoverRadio = '#__\\$itemControlDisplay\\.flyover';
      const legalRadio = '#__\\$itemControlDisplay\\.legal';
      const unspecifiedRadio = '#__\\$itemControlDisplay\\.unspecified';

      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(inlineRadio)).toBeChecked();
      let qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toEqual([displayItemControlExtensions.inline]);

      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(unspecifiedRadio)).toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[0].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Prompt display item control - deprecated');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(promptRadio)).toHaveCount(0);
      await expect(page.locator('p[id^="deprecated_hint___\\$itemControlDisplay"]'))
        .toContainText("* 'Prompt' item control is deprecated and is not presented in this list of item controls.");
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[1].extension).toEqual([displayItemControlExtensions.prompt]);

      await page.locator(inlineBtn).click();
      await expect(page.locator(inlineRadio)).toBeChecked();
      await expect(page.locator('p[id^="deprecated_hint___\\$itemControlDisplay"]')).toHaveCount(0);
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[1].extension).toEqual([displayItemControlExtensions.inline]);

      await PWUtils.clickTreeNode(page, 'Unit display item control - deprecated');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(unitRadio)).toHaveCount(0);
      await expect(page.locator('p[id^="deprecated_hint___\\$itemControlDisplay"]'))
        .toContainText("* 'Unit' item control is deprecated and is not presented in this list of item controls.");
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[2].extension).toEqual([displayItemControlExtensions.unit]);

      await page.locator(unspecifiedBtn).click();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[2].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Lower-bound display item control');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(lowerRadio)).toBeChecked();
      await expect(page.locator(lowerBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[3].extension).toEqual([displayItemControlExtensions.lower]);

      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(lowerRadio)).not.toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[3].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Upper-bound display item control');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(upperRadio)).toBeChecked();
      await expect(page.locator(upperBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[4].extension).toEqual([displayItemControlExtensions.upper]);

      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(upperRadio)).not.toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[4].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Fly-over display item control');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(flyoverRadio)).toBeChecked();
      await expect(page.locator(flyoverBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[5].extension).toEqual([displayItemControlExtensions.flyover]);

      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(flyoverRadio)).not.toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[5].extension).toBeUndefined();

      await PWUtils.clickTreeNode(page, 'Legal-button display item control');
      await PWUtils.expectDataTypeValue(page, /display/);
      await expect(page.locator(legalRadio)).toBeChecked();
      await expect(page.locator(legalBtn).locator('sup')).toContainText('(1)');
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[6].extension).toEqual([displayItemControlExtensions.legal]);

      await page.locator(unspecifiedBtn).click();
      await expect(page.locator(legalRadio)).not.toBeChecked();
      qJson = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(qJson.item[6].extension).toBeUndefined();
    });

    test('should preserve multiline question and help text in the legal and help preview icons', async ({page}) => {
      const legalTextWithCrLf = 'Updated legal text from Question text\r\nwith a second line';
      const helpTextWithCrLf = 'Updated help text from Help text\r\nwith a second line';
      // HTML textareas normalize CRLF line endings to LF while retaining the line break.
      const legalText = legalTextWithCrLf.replaceAll('\r\n', '\n');
      const helpText = helpTextWithCrLf.replaceAll('\r\n', '\n');

      await PWUtils.uploadFile(page, 'legal-item-control-sample.json', true);
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      const helpTextField = page.getByLabel('Help text', {exact: true});
      await helpTextField.fill(helpTextWithCrLf);
      await expect(helpTextField).toHaveValue(helpText);
      await PWUtils.clickAndToggleTreeNode(page, 'Question with legal information');
      await PWUtils.clickTreeNode(page, 'Initial legal text');
      const questionTextField = page.getByLabel('Question text', {exact: true});
      await questionTextField.fill(legalTextWithCrLf);
      await expect(questionTextField).toHaveValue(legalText);

      const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(questionnaire.item[0].item[0].text).toBe(legalText);
      expect(questionnaire.item[0].item[1].text).toBe(helpText);

      await PWUtils.clickMenuBarButton(page, 'Preview');
      await page.getByRole('tab', {name: 'Rendered Form'}).click();

      const preview = page.locator('lfb-preview-dlg');
      const legalButton = preview.getByRole('button', {
        name: 'Legal button for Question with legal information',
        exact: true
      });
      await expect(legalButton).toBeVisible();
      await legalButton.click();
      const legalPopover = page.locator('.lhc-popover-legal');
      await expect(legalPopover).toBeVisible();
      expect(await legalPopover.textContent()).toContain(legalText);

      const helpButton = preview.getByRole('button', {
        name: 'Help button for Question with legal information',
        exact: true
      });
      await expect(helpButton).toBeVisible();
      await helpButton.click();
      const helpPopover = page.locator('.lhc-popover-help');
      await expect(helpPopover).toBeVisible();
      expect(await helpPopover.textContent()).toContain(helpText);
    });
  });

  test.describe('Question item control', () => {
    test.beforeEach(async ({ page }) => {
      // Preview behavior in this suite needs both Boolean checkbox modes, regardless of deployment config.
      await page.route('**/assets/lforms-config.json5', route => route.fulfill({
        contentType: 'application/json', body: JSON.stringify({source: '', version: '44.2.0'})
      }));
      await page.goto('/');
      mainPO = new MainPO(page);
      await mainPO.loadILPage();
      expect(await page.evaluate(() => window['LForms'].lformsVersion)).toBe('44.2.0');
    });

    test('should show question item-control help for the selected data type', async ({page}) => {
      const help = page.locator('[aria-label^="Tooltip for Question item control:"]');
      await PWUtils.selectDataType(page, 'decimal');
      await expect(help).toHaveAttribute('aria-label', /available controls depend on the question's data type/);
      expect(await help.getAttribute('aria-label')).not.toContain('Boolean');
      await PWUtils.selectDataType(page, 'boolean');
      await expect(help).toHaveAttribute('aria-label', /Boolean answer/);
      await expect(help).toHaveAttribute('aria-label', /44\.2\.0 or later/);
    });

    test('should author Boolean checkboxes without an answer list and preserve explicit false', async ({ page }) => {
      await PWUtils.selectDataType(page, 'boolean');
      await PWUtils.clickRadioButton(page, 'Question item control', 'Check-box');
      await expect(PWUtils.getRadioButton(page, 'Question item control', 'Check-box')).toBeChecked();
      const hint = page.locator('p[id="hint___$itemControlQuestion"]');
      await expect(hint).toHaveText('Current checkbox mode: three-state (true, false, and unanswered).');
      await expect(page.getByText('Answer list layout', {exact: true})).toHaveCount(0);

      await PWUtils.clickRadioButton(page, 'Answer required', 'Yes');
      await PWUtils.clickRadioButton(page, 'Value method', 'Pick initial value');
      const initial = page.locator('lfb-table').filter({has: page.locator('lfb-label label').filter({hasText: 'Initial value'})});
      await initial.locator('label[for^="booleanRadio_false"]').click();

      for (const value of [false, true]) {
        if(value) {
          await initial.locator('label[for^="booleanRadio_true"]').click();
        }
        await expect(hint).toHaveText('Current checkbox mode: two-state (true and false).');
        for (const version of ['R4', 'R4B', 'R5']) {
          const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
          expect(json.item[0]).toMatchObject({type: 'boolean', required: true, initial: [{valueBoolean: value}]});
          expect(json.item[0].extension).toEqual([itemControlExtensions['check-box']]);
          expect(json.item[0].answerOption).toBeUndefined();
        }
      }

      for (const control of ['Check-box', 'Radio Button']) {
        await PWUtils.clickRadioButton(page, 'Question item control', control);
        for (const repeat of ['Yes', 'No', 'Unspecified']) {
          await PWUtils.clickRadioButton(page, 'Allow repeating question?', repeat);
          await expect(PWUtils.getRadioButton(page, 'Question item control', control)).toBeChecked();
          const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
          expect(json.item[0].extension).toEqual([itemControlExtensions[control === 'Check-box' ? 'check-box' : 'radio-button']]);
        }
      }
      await PWUtils.clickRadioButton(page, 'Question item control', 'Unspecified');
      await expect(PWUtils.getRadioButton(page, 'Question item control', 'Unspecified')).toBeChecked();
      const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(json.item[0].extension).toBeUndefined();
      expect(json.item[0].initial).toEqual([{valueBoolean: true}]);
    });

    test('should preserve imported Boolean controls and initial values when switching questions', async ({ page }) => {
      const fixture = await PWUtils.uploadFile(page, 'boolean-item-control-sample.json', true);
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      for (const item of fixture.item) {
        await PWUtils.clickTreeNode(page, item.text);
        // The editor follows LHC-Forms' first-coding lookup, including a local coding before the standard one.
        const code = item.extension?.find(ext => ext.url === itemControlExtensions['check-box'].url)?.valueCodeableConcept?.coding?.[0]?.code;
        const label = code === 'check-box' ? 'Check-box' : code === 'radio-button' ? 'Radio Button' : 'Unspecified';
        await expect(PWUtils.getRadioButton(page, 'Question item control', label)).toBeChecked();
      }
      for (const version of ['R4', 'R4B', 'R5']) {
        const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
        expect(json.item).toEqual(fixture.item);
      }
    });

    test('should preserve imported Boolean control metadata when repeats changes', async ({ page }) => {
      const fixture = await PWUtils.uploadFile(page, 'boolean-item-control-sample.json', true);
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');

      for (const linkId of ['required-false', 'radio', 'local-first-checkbox', 'local-first-radio']) {
        const item = fixture.item.find(item => item.linkId === linkId);
        await PWUtils.clickTreeNode(page, item.text);
        const code = item.extension[0].valueCodeableConcept.coding[0].code;
        const label = code === 'check-box' ? 'Check-box' : code === 'radio-button' ? 'Radio Button' : 'Unspecified';
        for (const repeat of ['Yes', 'No', 'Unspecified']) {
          await PWUtils.clickRadioButton(page, 'Allow repeating question?', repeat);
          await expect(PWUtils.getRadioButton(page, 'Question item control', label)).toBeChecked();
          for (const version of ['R4', 'R4B', 'R5']) {
            const json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
            const exported = json.item.find(item => item.linkId === linkId);
            expect(exported.extension).toEqual(item.extension);
            expect(exported.initial).toEqual(item.initial);
            expect(exported.repeats).toBe(repeat === 'Unspecified' ? undefined : repeat === 'Yes');
          }
        }
      }
    });

    for (const [linkId, code, label] of [
      ['local-first-checkbox', 'check-box', 'Check-box'],
      ['local-first-radio', 'radio-button', 'Radio Button']
    ]) {
      test(`should preserve local-first metadata when selecting ${label} and align Preview`, async ({page}) => {
        const fixture = await PWUtils.uploadFile(page, 'boolean-item-control-sample.json', true);
        await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
        const index = fixture.item.findIndex(item => item.linkId === linkId);
        const item = fixture.item[index];
        await PWUtils.clickTreeNode(page, item.text);
        await expect(PWUtils.getRadioButton(page, 'Question item control', 'Unspecified')).toBeChecked();
        await expect(page.locator('p[id="hint___$itemControlQuestion"]')).not.toContainText('Current checkbox mode:');

        // The unrecognized first coding leaves LHC-Forms to use its default radio buttons.
        await PWUtils.clickMenuBarButton(page, 'Preview');
        const preview = page.locator('lfb-preview-dlg');
        const renderedItem = preview.locator('lhc-item').nth(index);
        await expect(renderedItem.getByRole('radio')).toHaveCount(3);
        await expect(renderedItem.getByRole('checkbox')).toHaveCount(0);
        await preview.getByRole('button', {name: 'Close', exact: true}).click();
        let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[index].extension).toEqual(item.extension);

        await PWUtils.clickRadioButton(page, 'Question item control', label);
        await expect(PWUtils.getRadioButton(page, 'Question item control', label)).toBeChecked();
        const original = item.extension[0];
        const reordered = {
          ...original,
          valueCodeableConcept: {...original.valueCodeableConcept, coding: original.valueCodeableConcept.coding.slice().reverse()}
        };
        for (const version of ['R4', 'R4B', 'R5']) {
          json = await PWUtils.getQuestionnaireJSONWithoutUI(page, version);
          expect(json.item[index].extension).toEqual([reordered]);
        }
        await PWUtils.clickMenuBarButton(page, 'Preview');
        if(code === 'check-box') {
          await expect(renderedItem.getByRole('checkbox')).not.toBeChecked();
          await expect(renderedItem.getByRole('radio')).toHaveCount(0);
        }
        else {
          await expect(renderedItem.getByRole('radio')).toHaveCount(3);
        }
        await preview.getByRole('button', {name: 'Close', exact: true}).click();

        // Choosing a different concept keeps IDs while replacing the old description and translations.
        const changedCode = code === 'check-box' ? 'radio-button' : 'check-box';
        await PWUtils.clickRadioButton(page, 'Question item control', code === 'check-box' ? 'Radio Button' : 'Check-box');
        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        const changed = json.item[index].extension[0];
        expect(changed.id).toBe(original.id);
        expect(changed.valueCodeableConcept.id).toBe(original.valueCodeableConcept.id);
        expect(changed.valueCodeableConcept.text).toBeUndefined();
        expect(changed.valueCodeableConcept.coding).toEqual(itemControlExtensions[changedCode].valueCodeableConcept.coding);

        await PWUtils.clickRadioButton(page, 'Question item control', 'Unspecified');
        json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        expect(json.item[index].extension).toBeUndefined();
      });
    }

    test('should clear Boolean controls when changing to an incompatible question type', async ({ page }) => {
      await PWUtils.selectDataType(page, 'boolean');
      await PWUtils.clickRadioButton(page, 'Question item control', 'Check-box');
      await PWUtils.selectDataType(page, 'decimal');
      await expect(PWUtils.getRadioButton(page, 'Question item control', 'Check-box')).toHaveCount(0);
      let json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(json.item[0].extension).toBeUndefined();

      await PWUtils.selectDataType(page, 'boolean');
      await expect(PWUtils.getRadioButton(page, 'Question item control', 'Unspecified')).toBeChecked();
      await PWUtils.clickRadioButton(page, 'Question item control', 'Radio Button');
      await PWUtils.selectDataType(page, 'coding');
      await PWUtils.clickRadioButton(page, 'Create answer list', 'Yes');
      await expect(PWUtils.getRadioButton(page, 'Answer list layout', 'Unspecified')).toBeChecked();
      json = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
      expect(json.item[0].extension).toBeUndefined();
    });

    test('should change Boolean checkbox mode when required or initial value changes', async ({ page }) => {
      await PWUtils.selectDataType(page, 'boolean');
      await PWUtils.clickRadioButton(page, 'Question item control', 'Check-box');
      await PWUtils.clickRadioButton(page, 'Answer required', 'Yes');
      await PWUtils.clickRadioButton(page, 'Value method', 'Pick initial value');
      const initial = page.locator('lfb-table').filter({has: page.locator('lfb-label label').filter({hasText: 'Initial value'})});
      await initial.locator('label[for^="booleanRadio_false"]').click();

      const expectPreviewMode = async (twoState: boolean, value: boolean | null) => {
        await expect(page.locator('p[id="hint___$itemControlQuestion"]')).toContainText(
          `Current checkbox mode: ${twoState ? 'two-state' : 'three-state'}`
        );
        await PWUtils.clickMenuBarButton(page, 'Preview');
        const preview = page.locator('lfb-preview-dlg');
        const checkbox = preview.getByRole('checkbox');
        await expect(checkbox).toHaveAttribute('type', twoState ? 'checkbox' : 'button');
        if(twoState) {
          await expect(checkbox).toBeChecked({checked: value === true});
        }
        else {
          await expect(checkbox).toHaveAttribute('aria-checked', value === null ? 'mixed' : String(value));
        }
        await preview.getByRole('button', {name: 'Close', exact: true}).click();
      };

      await expectPreviewMode(true, false);
      await PWUtils.clickRadioButton(page, 'Answer required', 'No');
      await expectPreviewMode(false, false);
      await PWUtils.clickRadioButton(page, 'Answer required', 'Yes');
      await expectPreviewMode(true, false);
      await initial.locator('label[for^="booleanRadio_null"]').click();
      await expectPreviewMode(false, null);
      await initial.locator('label[for^="booleanRadio_true"]').click();
      await expectPreviewMode(true, true);
    });

    for (const initialValue of [false, true]) {
      test(`should start new two-state Boolean repetitions with initial value ${initialValue}`, async ({page}) => {
        await PWUtils.selectDataType(page, 'boolean');
        await PWUtils.clickRadioButton(page, 'Question item control', 'Check-box');
        await PWUtils.clickRadioButton(page, 'Answer required', 'Yes');
        await PWUtils.clickRadioButton(page, 'Value method', 'Pick initial value');
        const initial = page.locator('lfb-table').filter({has: page.locator('lfb-label label').filter({hasText: 'Initial value'})});
        await initial.locator(`label[for^="booleanRadio_${initialValue}"]`).click();
        await PWUtils.clickRadioButton(page, 'Allow repeating question?', 'Yes');
        const questionnaire = await PWUtils.getQuestionnaireJSONWithoutUI(page, 'R5');
        const linkId = questionnaire.item[0].linkId;
        await PWUtils.clickMenuBarButton(page, 'Preview');
        const preview = page.locator('lfb-preview-dlg');
        const checkboxes = preview.getByRole('checkbox');
        await expect(checkboxes).toHaveCount(1);
        await expect(checkboxes.first()).toBeChecked({checked: initialValue});
        await preview.locator('lhc-item-question-text label').first().click();
        await expect(checkboxes.first()).toBeChecked({checked: !initialValue});

        await preview.locator(`[id="add-${linkId}/1"]`).click();
        await expect(checkboxes).toHaveCount(2);
        await expect(checkboxes.first()).toBeChecked({checked: !initialValue});
        await expect(checkboxes.nth(1)).toBeChecked({checked: initialValue});
        const response = await page.evaluate(() => window['LForms'].Util.getFormFHIRData(
          'QuestionnaireResponse', 'R5', document.querySelector('lfb-preview-dlg')
        ));
        expect(response.item.find(item => item.linkId === linkId).answer).toEqual([
          {valueBoolean: !initialValue}, {valueBoolean: initialValue}
        ]);
      });
    }

    test('should preview two-state and three-state Boolean checkboxes and export their answers', async ({ page }) => {
      await PWUtils.uploadFile(page, 'boolean-item-control-sample.json', true);
      await PWUtils.clickMenuBarButton(page, 'Preview');
      const items = page.locator('lfb-preview-dlg lhc-item');
      const responseAnswer = (linkId: string) => page.evaluate((linkId) => {
        const response = window['LForms'].Util.getFormFHIRData(
          'QuestionnaireResponse', 'R5', document.querySelector('lfb-preview-dlg')
        );
        return response.item?.find(item => item.linkId === linkId)?.answer;
      }, linkId);

      for (const [index, checked] of [[0, false], [1, true]] as const) {
        const linkId = index === 0 ? 'required-false' : 'required-true';
        const checkbox = items.nth(index).getByRole('checkbox');
        await expect(checkbox).toBeChecked({checked});
        await expect.poll(() => responseAnswer(linkId)).toEqual([{valueBoolean: checked}]);
        await items.nth(index).locator('lhc-item-question-text label').click();
        await expect(checkbox).toBeChecked({checked: !checked});
        await expect.poll(() => responseAnswer(linkId)).toEqual([{valueBoolean: !checked}]);
        await items.nth(index).locator('lhc-item-question-text label').click();
        await expect(checkbox).toBeChecked({checked});
        await expect.poll(() => responseAnswer(linkId)).toEqual([{valueBoolean: checked}]);
      }
      const threeStateLinkIds = ['optional', 'optional-false', 'required-unanswered', 'computed'];
      for (const [index, state] of [[2, 'mixed'], [3, 'false'], [4, 'mixed'], [5, 'mixed']] as const) {
        const checkbox = items.nth(index).getByRole('checkbox');
        await expect(checkbox).toHaveAttribute('aria-checked', state);
        const states = [];
        for (let click = 0; click < 3; click++) {
          await checkbox.click();
          const currentState = await checkbox.getAttribute('aria-checked');
          states.push(currentState);
          const expectedAnswer = currentState === 'mixed' ? undefined : [{valueBoolean: currentState === 'true'}];
          await expect.poll(() => responseAnswer(threeStateLinkIds[index - 2])).toEqual(expectedAnswer);
        }
        expect(states.sort()).toEqual(['false', 'mixed', 'true']);
      }
      for (const index of [6, 7]) {
        await expect(items.nth(index).getByRole('checkbox')).toHaveCount(0);
        await expect(items.nth(index).getByRole('radio')).toHaveCount(3);
      }
    });

    test('should display Question item-control extension', async ({ page }) => {
      await PWUtils.uploadFile(page, 'question-item-control-sample.json', true);
      const titleField = await page.locator('lfb-form-fields').getByLabel('Title', { exact: true });
      await expect(titleField).toHaveValue('Question item control sample form');
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');

      await PWUtils.expectDataTypeValue(page, /string/);

      await PWUtils.clickMenuBarButton(page, 'Preview');

      const items = page.locator('lhc-item');

      const firstItem = items.nth(0);
      await expect(firstItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Autocomplete question item control displays as drop-down');
      await expect(firstItem.locator('.lhc-de-input-unit lhc-item-choice-autocomplete lhc-autocomplete > div > input.ac_multiple.ansList'))
        .toBeVisible();

      const secondItem = items.nth(1);
      await expect(secondItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Autocomplete question item control displays as autocomplete search');
      await expect(secondItem.locator('.lhc-de-input-unit lhc-item-choice-autocomplete lhc-autocomplete input.search_field'))
        .toBeVisible();

      const thirdItem = items.nth(2);
      await expect(thirdItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Drop down question item control');
      await expect(thirdItem.locator('.lhc-de-input-unit lhc-item-choice-autocomplete lhc-autocomplete > div > input.ac_multiple.ansList'))
        .toBeVisible();

      const fourthItem = items.nth(3);
      await expect(fourthItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Check-box question item control displays as checkbox');
      await expect(fourthItem.locator('lhc-item-choice-check-box input[type="checkbox"]'))
        .toHaveCount(4);

      const fifthItem = items.nth(4);
      await expect(fifthItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Radio button question item control');
      await expect(fifthItem.locator('lhc-item-choice-radio-button input[type="radio"]'))
        .toHaveCount(4);

      const sixthItem = items.nth(5);
      await expect(sixthItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Slider question item control - not yet supported by LHC-Forms preview');
      await expect(sixthItem.locator('.lhc-de-input-unit input[type="text"]'))
        .toBeVisible();

      const seventhItem = items.nth(6);
      await expect(seventhItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Spinner question item control - not yet supported by LHC-Forms preview');
      await expect(seventhItem.locator('.lhc-de-input-unit input[type="text"]'))
        .toBeVisible();

      const eighthItem = items.nth(7);
      await expect(eighthItem.locator('lhc-item-question > div > lhc-item-question-text > div > span > label > span.question'))
        .toHaveText('Text Box question item control - not yet supported by LHC-Forms preview');
      await expect(eighthItem.locator('.lhc-de-input-unit input[type="text"]'))
        .toBeVisible();
    });

    test('should display different question item controls based on data types', async ({ page }) => {
      await PWUtils.checkQuestionItemControlUI(page, 'boolean', ['Check-box', 'Radio Button', 'Unspecified'], null, null, null);

      await PWUtils.checkQuestionItemControlUI(
        page,
        'decimal',
        ['Slider (1)', 'Spinner (1)', 'Unspecified'],
        null,
        null,
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'integer',
        ['Slider (1)', 'Spinner (1)', 'Unspecified'],
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'date',
        ['Spinner (1)', 'Unspecified'],
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'dateTime',
        ['Spinner (1)', 'Unspecified'],
        null,
        null,
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'time',
        ['Spinner (1)', 'Unspecified'],
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'string',
        ['Text Box (1)', 'Unspecified'],
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        null
      );

      await PWUtils.checkQuestionItemControlUI(
        page,
        'text',
        ['Text Box (1)', 'Unspecified'],
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        null
      );

      await PWUtils.checkQuestionItemControlUI(page, 'url', null, null, null, null);

      await PWUtils.checkQuestionItemControlUI(
        page,
        'coding',
        null,
        ['Drop down', 'Radio Button', 'Unspecified'],
        ['Drop down', 'Check-box', 'Unspecified'],
        ['Auto-complete', 'Drop down', 'Check-box', 'Unspecified']
      );

      await PWUtils.checkQuestionItemControlUI(page, 'quantity', null, null, null, null);
    });
  });

  test.describe('Boolean checkbox preview with an older renderer', () => {
    test('should explain the 44.1.0 three-state-only preview limitation', async ({page}) => {
      await page.route('**/assets/lforms-config.json5', route => route.fulfill({
        contentType: 'application/json', body: JSON.stringify({source: '', version: '44.1.0'})
      }));
      await page.goto('/');
      await new MainPO(page).loadILPage();
      await PWUtils.uploadFile(page, 'boolean-item-control-sample.json', true);
      await PWUtils.clickButton(page, 'Toolbar with button groups', 'Edit questions');
      await PWUtils.clickTreeNode(page, 'Required checkbox initially false');
      const hint = page.locator('p[id="hint___$itemControlQuestion"]');
      await expect(hint).toContainText('Current checkbox mode: two-state');
      await expect(hint).toContainText('requires LHC-Forms 44.2.0 or later; loaded version: 44.1.0');
      await expect(hint).toContainText('This version previews all Boolean checkboxes with three states.');
      await PWUtils.clickMenuBarButton(page, 'Preview');
      const checkbox = page.locator('lfb-preview-dlg lhc-item').first().getByRole('checkbox');
      await expect(checkbox).toHaveAttribute('aria-checked', 'false');
      await checkbox.click();
      await expect(checkbox).toHaveAttribute('aria-checked', 'mixed');
    });
  });
});
