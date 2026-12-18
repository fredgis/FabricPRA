import tseslint from 'typescript-eslint';

export default [
  ...tseslint.configs.recommended,
  { files: ['src/__tests__/*.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
];
