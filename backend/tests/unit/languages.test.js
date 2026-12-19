const { LANGUAGES, normalizeLanguage } = require("../../src/config/languages");

describe("normalizeLanguage", () => {
  test.each(Object.keys(LANGUAGES))("accepts the supported id %s", (id) => {
    expect(normalizeLanguage(id)).toBe(id);
  });

  test.each([
    ["C++", "cpp"],
    ["c#", "csharp"],
    ["JavaScript", "javascript"],
    ["  Python  ", "python"],
    ["js", "javascript"],
    ["ts", "typescript"],
    ["py", "python"],
    ["", "javascript"], // older sessions stored an empty language
  ])("maps the old spelling %j to %s", (input, expected) => {
    expect(normalizeLanguage(input)).toBe(expected);
  });

  test.each(["cobol", "toString", "__proto__", "c"])("rejects %j", (input) => {
    expect(normalizeLanguage(input)).toBeNull();
  });

  test.each([null, undefined, 42, {}])("rejects the non-string %p", (input) => {
    expect(normalizeLanguage(input)).toBeNull();
  });
});

test("every language has a numeric Judge0 id", () => {
  for (const id of Object.values(LANGUAGES))
    expect(Number.isInteger(id)).toBe(true);
});
