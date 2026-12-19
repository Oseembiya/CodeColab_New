// POST /api/code/execute with Judge0 replaced by a mock of axios, so the tests
// never call (or pay for) the real API.
jest.mock("../../src/config/firebase", () =>
  require("../helpers/firebaseMock"),
);
jest.mock("axios");

// codeExecution.js reads these when it is loaded, so set them first.
process.env.RAPIDAPI_KEY = "test-key";
process.env.JUDGE0_API_URL = "https://judge0.example.test";

const axios = require("axios");
const request = require("supertest");
const { app } = require("../../src/app");

// The rate limiter counts per IP. `trust proxy` is 1, so X-Forwarded-For
// decides the IP: each test uses its own so they don't share a limit.
let ipCounter = 0;
const execute = (body, ip = `10.0.0.${++ipCounter}`) =>
  request(app).post("/api/code/execute").set("X-Forwarded-For", ip).send(body);

beforeEach(() => {
  axios.post.mockReset();
  axios.get.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test("submits the code with the right Judge0 language id and returns the result", async () => {
  axios.post.mockResolvedValue({ data: { token: "tok" } });
  axios.get.mockResolvedValue({
    data: { status: { id: 3, description: "Accepted" }, stdout: "2\n" },
  });

  const res = await execute({
    code: "print(1+1)",
    language: "python",
    stdin: "in",
  });

  expect(res.status).toBe(200);
  expect(res.body.stdout).toBe("2\n");
  expect(axios.post).toHaveBeenCalledWith(
    "https://judge0.example.test/submissions",
    { source_code: "print(1+1)", language_id: 71, stdin: "in" },
    {
      headers: expect.objectContaining({
        "X-RapidAPI-Key": "test-key",
        "X-RapidAPI-Host": "judge0.example.test",
      }),
    },
  );
  expect(axios.get).toHaveBeenCalledWith(
    "https://judge0.example.test/submissions/tok",
    expect.any(Object),
  );
});

test("accepts old language spellings", async () => {
  axios.post.mockResolvedValue({ data: { token: "tok" } });
  axios.get.mockResolvedValue({ data: { status: { id: 3 } } });

  await execute({ code: "int main(){}", language: "C++" });
  expect(axios.post.mock.calls[0][1].language_id).toBe(54);
});

test.each([
  [{}, "No code provided"],
  [{ code: "x", language: "cobol" }, "Unsupported language: cobol"],
])("rejects %j with 400 without calling Judge0", async (body, message) => {
  const res = await execute(body);
  expect(res.status).toBe(400);
  expect(res.body.message).toBe(message);
  expect(axios.post).not.toHaveBeenCalled();
});

test("a Judge0 failure becomes a 500", async () => {
  axios.post.mockRejectedValue(new Error("Judge0 down"));
  const res = await execute({ code: "1", language: "javascript" });
  expect(res.status).toBe(500);
  expect(res.body.status).toBe("error");
});

test("the 11th run in a minute from one IP gets 429", async () => {
  const statuses = [];
  for (let i = 0; i < 11; i++)
    statuses.push((await execute({}, "192.0.2.1")).status);
  expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
  expect(statuses[10]).toBe(429);
  // Another IP is not affected.
  expect((await execute({}, "192.0.2.2")).status).toBe(400);
});
