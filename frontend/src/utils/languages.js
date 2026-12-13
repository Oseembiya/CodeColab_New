// The programming languages CodeColab supports. `id` is what the backend
// stores and the code runner and Monaco editor understand; keep it in step
// with backend/src/config/languages.js.
export const LANGUAGES = [
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "cpp", label: "C++" },
  { id: "csharp", label: "C#" },
];

export const languageLabel = (id) =>
  LANGUAGES.find((language) => language.id === id)?.label || id;
