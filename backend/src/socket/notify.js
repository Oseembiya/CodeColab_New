// Real-time notifications sent from REST routes.
//
// Every signed-in socket also joins a personal room, "user:<uid>" (see
// handlers.js), so the server can reach one user on all their tabs without
// knowing their socket ids.

const userRoom = (uid) => `user:${uid}`;

// A session was ended (POST /api/sessions/:id/end is the only way to end one).
//
//   "session-ended"          -> everyone inside the session: they get sent away.
//   "session-status-changed" -> updates the cards on the Live Sessions page.
//       Public session:  every connected client (anyone may see it).
//       Private session: only its participants, so a private session's
//                        existence is never broadcast to strangers.
const notifySessionEnded = (io, sessionId, session, endedBy) => {
  if (!io) return; // e.g. the app is used without a Socket.IO server in tests

  io.to(sessionId).emit("session-ended", {
    sessionId,
    message: "The session owner has ended this session",
    endedBy,
  });

  const update = { sessionId, status: "ended" };
  if (session.isPublic === true) {
    io.emit("session-status-changed", update);
    return;
  }

  // io.to([]) would mean "no room filter", i.e. EVERYONE, so never call it
  // with an empty list.
  const rooms = (session.participants || []).map(userRoom);
  if (rooms.length > 0) io.to(rooms).emit("session-status-changed", update);
};

module.exports = { userRoom, notifySessionEnded };
