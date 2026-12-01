const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  globalIgnores(['ios/', 'android/', '.expo/', 'node_modules/', 'dist/', 'coverage/']),
]);
