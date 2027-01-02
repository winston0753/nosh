const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  {
    // Loaded by metro.config.js, in Node.
    files: ['e2e/web/metro.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    ignores: ['node_modules/', 'dist/', '.expo/', 'e2e/.*/'],
  },
]);
