// ESLint configuration for the CodeColab backend (ESLint 8, legacy config format).
// Run with `npm run lint`. CI runs the same command.
module.exports = {
  // Stop ESLint from looking for configs in parent folders.
  root: true,

  // Node.js globals (require, module, process...) and modern JS syntax.
  env: { node: true, es2022: true },
  parserOptions: { ecmaVersion: "latest", sourceType: "script" },

  // Core rules that catch real mistakes: undefined variables, unused code,
  // unreachable code, duplicate keys...
  extends: ["eslint:recommended"],

  // Jest provides describe/test/expect/jest as globals in test files.
  overrides: [{ files: ["tests/**/*.js"], env: { jest: true } }],
};
