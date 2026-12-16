import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'supabase/functions', 'node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2023, globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-hooks/set-state-in-effect': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@/modules/*/*', '!@/modules/*/index', '!@/modules/*/routes'], message: 'Importer un module via son index public.' }],
      }],
      'no-restricted-syntax': ['error', {
        selector: "AwaitExpression > CallExpression[callee.property.name='mutateAsync']",
        message: 'Envelopper dans settled() : sinon un refus du serveur devient une exception non interceptée.',
      }],
    },
  },
);
