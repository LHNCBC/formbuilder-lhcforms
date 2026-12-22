const { defineConfig } = require('eslint/config');
const angular = require('angular-eslint');
const legacy = require('./.eslintrc.json');

// Keep the project's selector conventions shared with the legacy configuration.
const typescript = legacy.overrides.find((override) => override.files.includes('*.ts'));

module.exports = defineConfig([
  { ignores: legacy.ignorePatterns },
  {
    files: ['src/**/*.ts'],
    extends: angular.configs.tsRecommended,
    processor: angular.processInlineTemplates,
    rules: typescript.rules
  },
  {
    files: ['**/*.html'],
    extends: angular.configs.templateRecommended
  },
  {
    files: ['src/app/testing/karma-lforms-loader.js'],
    languageOptions: { sourceType: 'module' }
  }
]);
