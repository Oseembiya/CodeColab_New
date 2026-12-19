const { notifySessionEnded, userRoom } = require("../../src/socket/notify");

// A fake Socket.IO server that records what would be sent, and to whom.
const createFakeIo = () => {
  const sent = [];
  const target = (rooms) => ({
    emit: (event, data) => sent.push({ rooms, event, data }),
  });
  return {
    sent,
    to: (rooms) => target(rooms),
    emit: (event, data) => sent.push({ rooms: "everyone", event, data }),
  };
};

test("userRoom names a user's personal room", () => {
  expect(userRoom("abc")).toBe("user:abc");
});

test("a public session: the room is sent away and everyone's cards update", () => {
  const io = createFakeIo();
  notifySessionEnded(io, "s1", { isPublic: true, participants: ["a"] }, "a");

  expect(io.sent).toEqual([
    {
      rooms: "s1",
      event: "session-ended",
      data: { sessionId: "s1", message: expect.any(String), endedBy: "a" },
    },
    {
      rooms: "everyone",
      event: "session-status-changed",
      data: { sessionId: "s1", status: "ended" },
    },
  ]);
});

test("a private session: only its participants hear about it", () => {
  const io = createFakeIo();
  notifySessionEnded(
    io,
    "s1",
    { isPublic: false, participants: ["a", "b"] },
    "a",
  );

  expect(io.sent[1]).toEqual({
    rooms: ["user:a", "user:b"],
    event: "session-status-changed",
    data: { sessionId: "s1", status: "ended" },
  });
  expect(io.sent.some((m) => m.rooms === "everyone")).toBe(false);
});

test("a private session without participants is never broadcast", () => {
  // io.to([]) would reach EVERY client, so it must not be called.
  const io = createFakeIo();
  notifySessionEnded(io, "s1", { isPublic: false, participants: [] }, "a");
  expect(io.sent).toHaveLength(1);
  expect(io.sent[0].event).toBe("session-ended");
});

test("does nothing without a Socket.IO server", () => {
  expect(() =>
    notifySessionEnded(undefined, "s1", { isPublic: true }, "a"),
  ).not.toThrow();
});
