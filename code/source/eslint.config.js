import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'

export default [
  { ignores: ['dist/**', 'coverage/**', '.npm-cache/**', 'test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['server/cloud/vendor/**/*.cjs'],
    languageOptions: { globals: { module: 'readonly', require: 'readonly' } },
    // The upstream SDK loads these compatibility adapters synchronously via require.
    rules: { '@typescript-eslint/no-require-imports': ['error', { allow: ['^lodash/(set|unset)$'] }] },
  },
  {
    files: ['scripts/**/*.mjs'],
    // Node globals plus the browser globals used only inside Playwright callbacks.
    languageOptions: { globals: { URL: 'readonly', TextEncoder: 'readonly', document: 'readonly', indexedDB: 'readonly', performance: 'readonly' } },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx', 'tests/**/*.ts', 'server/**/*.ts'],
    languageOptions: { parserOptions: { project: './tsconfig.check.json', tsconfigRootDir: import.meta.dirname } },
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-spread': 'error',
    },
  },
]
