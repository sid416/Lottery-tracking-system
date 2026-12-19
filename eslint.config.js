import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'test-results', 'playwright-report', 'release'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  { files: ['scripts/**/*.mjs'], extends: [js.configs.recommended],
    languageOptions: { globals: globals.node } },
  { files: ['electron/**/*.cjs'], extends: [js.configs.recommended],
    languageOptions: { sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.commonjs } } },
)
