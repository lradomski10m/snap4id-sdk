/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  // The app pins react 19.3.0 (react-native's renderer checks the exact version) while the workspace root holds 19.3.1
  // for the packages: tests must use the app's copy everywhere, or hooks see two Reacts.
  moduleNameMapper: { '^react$': '<rootDir>/node_modules/react', '^react/(.*)$': '<rootDir>/node_modules/react/$1' },
  setupFiles: ['<rootDir>/jest.setup.js'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|expo-.*|react-navigation|@react-navigation/.*|@snap4id-sdk/.*|zod)',
  ],
};
