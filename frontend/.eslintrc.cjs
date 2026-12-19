// ESLint configuration for the CodeColab frontend (ESLint 8, legacy config format).
// The `npm run lint` script and the CI "Lint" step both read this file.
module.exports = {
  // Stop ESLint from looking for configs in parent folders.
  root: true,

  // Which global variables exist: browser (window, document, fetch...) and modern JS.
  env: { browser: true, es2020: true },

  // Rule sets we build on, from most general to most specific.
  extends: [
    "eslint:recommended", // core JS mistakes: undefined vars, unreachable code...
    "plugin:react/recommended", // React mistakes: missing keys, bad props...
    "plugin:react/jsx-runtime", // React 17+ JSX: no need to `import React`
    "plugin:react-hooks/recommended", // the Rules of Hooks
  ],

  // Generated output is not our source code.
  ignorePatterns: ["dist", "dist-e2e", "coverage", ".eslintrc.cjs"],

  // Parse modern JS with ES modules and JSX.
  parserOptions: { ecmaVersion: "latest", sourceType: "module" },

  // Let eslint-plugin-react read the installed React version.
  settings: { react: { version: "detect" } },

  plugins: ["react-refresh"],

  rules: {
    // Vite hot reload works best when a file only exports components.
    "react-refresh/only-export-components": [
      "warn",
      { allowConstantExport: true },
    ],
    // This project does not use PropTypes; it would flag every component.
    "react/prop-types": "off",
  },

  overrides: [
    // Config files run in Node, not the browser, so they may use `process` etc.
    { files: ["vite.config.js"], env: { node: true } },
    // Context files deliberately export a Provider component *and* its `useX`
    // hook together (a standard React pattern). The only cost is that editing
    // one does a full page reload instead of a hot update. main.jsx is the
    // entry point and is never hot-swapped as a component.
    {
      files: ["src/contexts/**", "src/main.jsx"],
      rules: { "react-refresh/only-export-components": "off" },
    },
  ],
};
