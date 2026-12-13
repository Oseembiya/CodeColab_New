// Replaces src/config/firebase.js in tests that load the Express app:
//
//   jest.mock("../../src/config/firebase", () => require("../helpers/firebaseMock"));
//   const { db } = require("../../src/config/firebase");   // the fake database
//
// Jest gives every test file its own module registry, so each file gets its
// own empty database. Call db.reset(seed) in beforeEach to start clean.
const { createFakeFirestore, fakeAuth, FieldValue } = require("./fakeFirestore");

module.exports = {
  admin: {},
  db: createFakeFirestore(),
  auth: fakeAuth,
  FieldValue,
};
