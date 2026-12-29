import tsParser from '@typescript-eslint/parser';

/**
 * What the script must never do: it runs in the partner's page, under a strict Content Security Policy, on shared
 * computers. No HTML strings, no code from strings, no `<style>` or `style` attribute, no storage, no history changes.
 */
const FORBIDDEN_GLOBALS = ['localStorage', 'sessionStorage', 'indexedDB', 'history', 'eval'];
const FORBIDDEN_PROPERTIES = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'cookie', ...FORBIDDEN_GLOBALS];
const member = (name) => ({
  selector: `MemberExpression[property.name='${name}'], MemberExpression[property.value='${name}']`,
  message: `${name} is not allowed in the script`,
});

export default [
  { ignores: ['node_modules/', 'dist/', 'coverage/'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-globals': ['error', ...FORBIDDEN_GLOBALS],
      'no-restricted-syntax': [
        'error',
        ...FORBIDDEN_PROPERTIES.map(member),
        {
          selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value='style']",
          message: 'set styles through adoptedStyleSheets or element.style properties',
        },
        {
          selector: "CallExpression[callee.property.name=/^createElement(NS)?$/] > Literal[value='style']",
          message: 'no <style> element: it breaks under a strict style-src',
        },
        { selector: "JSXOpeningElement[name.name='style']", message: 'no <style> element' },
      ],
    },
  },
];
