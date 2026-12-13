import { describe, expect, test } from "vitest";
import { LANGUAGES, languageLabel } from "./languages";

describe("LANGUAGES", () => {
  test("matches the backend's supported ids (backend/src/config/languages.js)", () => {
    expect(LANGUAGES.map((l) => l.id)).toEqual([
      "javascript",
      "typescript",
      "python",
      "java",
      "cpp",
      "csharp",
    ]);
  });

  test("ids are unique and every language has a label", () => {
    expect(new Set(LANGUAGES.map((l) => l.id)).size).toBe(LANGUAGES.length);
    for (const { label } of LANGUAGES) expect(label).toBeTruthy();
  });
});

describe("languageLabel", () => {
  test("gives the display name of an id", () => {
    expect(languageLabel("cpp")).toBe("C++");
    expect(languageLabel("csharp")).toBe("C#");
  });

  test("falls back to the id itself for unknown values", () => {
    expect(languageLabel("cobol")).toBe("cobol");
  });
});
