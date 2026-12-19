// The programming languages CodeColab supports, with their Judge0 ids.
// One list, used to validate sessions (models/sessions.js) and to run code
// (routes/codeExecution.js), so the two can never disagree.
const LANGUAGES = Object.freeze({
  javascript: 63, // Node.js
  typescript: 74,
  python: 71, // Python 3
  java: 62,
  cpp: 54, // C++ (GCC)
  csharp: 51, // C# (Mono)
});

// Spellings that older versions of the app stored or sent.
const ALIASES = Object.freeze({
  "": "javascript",
  js: "javascript",
  ts: "typescript",
  py: "python",
  "c++": "cpp",
  "c#": "csharp",
});

// "C++" -> "cpp", "JavaScript" -> "javascript"; null if unsupported.
const normalizeLanguage = (value) => {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  const id = Object.hasOwn(ALIASES, key) ? ALIASES[key] : key;
  return Object.hasOwn(LANGUAGES, id) ? id : null;
};

module.exports = { LANGUAGES, normalizeLanguage };
