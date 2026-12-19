jest.mock("../../src/config/firebase", () =>
  require("../helpers/firebaseMock"),
);

const { authenticateUser } = require("../../src/middleware/auth");

// Minimal Express req/res stand-ins.
const run = async (authorization) => {
  const req = { headers: authorization ? { authorization } : {} };
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  const next = jest.fn();
  await authenticateUser(req, res, next);
  return { req, res, next };
};

beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test("a valid token sets req.user and continues", async () => {
  const { req, next } = await run("Bearer token-alice");
  expect(next).toHaveBeenCalledTimes(1);
  expect(req.user).toEqual({
    uid: "alice",
    email: "alice@example.test",
    name: "User alice",
  });
});

test.each([
  [undefined, "Unauthorized: No token provided"],
  ["token-alice", "Unauthorized: No token provided"], // missing "Bearer "
  ["Basic abc", "Unauthorized: No token provided"],
  ["Bearer forged", "Unauthorized: Invalid token"],
])("rejects %j with 401", async (header, message) => {
  const { res, next } = await run(header);
  expect(next).not.toHaveBeenCalled();
  expect(res.statusCode).toBe(401);
  expect(res.body).toEqual({ status: "error", message });
});
