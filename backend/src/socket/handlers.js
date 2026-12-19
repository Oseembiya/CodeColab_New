// Real-time collaboration over Socket.IO.
//
// Identity: the client sends its Firebase ID token in the connection
// handshake (`auth: { token }`). The middleware below verifies it once and
// stores the result in `socket.data.user`. Handlers only ever trust that
// verified user, never a uid/userId sent inside an event payload.
//
// Anonymous sockets (no token) may connect, but can only receive the
// platform-wide stats. Everything about a session requires a signed-in user
// who is a participant of that session (same rule as the REST API).
//
// Ending a session is NOT a socket event: it goes through the REST route
// POST /api/sessions/:id/end, which notifies clients via ./notify.js.
//
// Database access goes through the models (../models), which are passed in
// so tests can use in-memory fakes.
const { userRoom } = require("./notify");
const { STATUS, LIMITS } = require("../models/sessions");
const { normalizeLanguage } = require("../config/languages");

const STATS_INTERVAL_MS = 30 * 1000;
const CODE_SAVE_DEBOUNCE_MS = 2 * 1000;
const MS_PER_HOUR = 60 * 60 * 1000;

const countLines = (text) => (text ? text.split("\n").length : 0);

const setupSocketHandlers = (
  io,
  {
    // Loaded lazily, so tests that pass both never touch real Firebase.
    models = require("../models"),
    auth = require("../config/firebase").auth,
    // Overridable so tests do not have to wait 2 s / 30 s.
    statsIntervalMs = STATS_INTERVAL_MS,
    codeSaveDebounceMs = CODE_SAVE_DEBOUNCE_MS,
  } = {},
) => {
  // ---------------------------------------------------------------------
  // In-memory state (per server process)
  // ---------------------------------------------------------------------
  const activeUsers = new Map(); // sessionId -> Map(socketId -> participant)
  const whiteboardStates = new Map(); // sessionId -> fabric objects[] (memory only)
  const lineCounts = new Map(); // sessionId -> highest line count seen
  const pendingCodeSaves = new Map(); // sessionId -> { timer, code }
  const presence = new Map(); // "sessionId|uid" -> time the user arrived (ms)
  const pendingStats = new Map(); // uid -> { linesOfCode, hoursSpent }
  let pendingPlatformLines = 0;

  let globalStats = {
    activeSessions: 0,
    collaboratingUsers: 0,
    totalLinesOfCode: 0,
    lastUpdated: new Date(),
  };

  // ---------------------------------------------------------------------
  // Stats: counted in memory, written to Firestore every statsIntervalMs.
  // Batching keeps database writes low (one per user per interval at most,
  // instead of one per keystroke).
  // ---------------------------------------------------------------------
  const addPendingStat = (uid, key, amount) => {
    if (!(amount > 0)) return;
    const stats = pendingStats.get(uid) || { linesOfCode: 0, hoursSpent: 0 };
    stats[key] += amount;
    pendingStats.set(uid, stats);
  };

  const flushStats = async () => {
    const writes = [];
    if (pendingPlatformLines > 0) {
      writes.push(models.platformMetrics.addLinesOfCode(pendingPlatformLines));
      pendingPlatformLines = 0;
    }
    for (const [uid, deltas] of pendingStats) {
      writes.push(models.userStats.increment(uid, deltas));
    }
    pendingStats.clear();

    for (const result of await Promise.allSettled(writes)) {
      if (result.status === "rejected") {
        console.error("Error saving stats:", result.reason);
      }
    }
  };

  // Time spent in a session counts from the user's first tab joining the
  // room until their last tab leaves it (two tabs do not count double).
  const presenceKey = (sessionId, uid) => `${sessionId}|${uid}`;

  const userStillInSession = (sessionId, uid) =>
    [...(activeUsers.get(sessionId)?.values() || [])].some((p) => p.id === uid);

  const startPresence = (sessionId, uid) => {
    const key = presenceKey(sessionId, uid);
    if (!presence.has(key)) presence.set(key, Date.now());
  };

  const endPresence = (sessionId, uid) => {
    const key = presenceKey(sessionId, uid);
    const since = presence.get(key);
    if (since === undefined) return;
    presence.delete(key);
    addPendingStat(uid, "hoursSpent", (Date.now() - since) / MS_PER_HOUR);
  };

  // Only the running total survives a restart; the live counts start at 0.
  models.platformMetrics
    .getTotalLinesOfCode()
    .then((total) => {
      globalStats.totalLinesOfCode += total;
    })
    .catch((err) => console.error("Error loading platform metrics:", err));

  const updateGlobalStats = () => {
    let collaboratingUsers = 0;
    for (const users of activeUsers.values()) {
      collaboratingUsers += new Set([...users.values()].map((u) => u.id)).size;
    }

    globalStats = {
      ...globalStats,
      activeSessions: activeUsers.size,
      collaboratingUsers,
      lastUpdated: new Date(),
    };
    io.emit("global-stats", globalStats);
    flushStats();
  };

  const statsInterval = setInterval(updateGlobalStats, statsIntervalMs);

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  const saveCodeNow = async (sessionId, code) => {
    try {
      await models.sessions.saveCode(sessionId, code);
    } catch (error) {
      console.error(`Failed to save code for session ${sessionId}:`, error);
    }
  };

  // Save the latest code once edits pause for a moment.
  const scheduleCodeSave = (sessionId, code) => {
    clearTimeout(pendingCodeSaves.get(sessionId)?.timer);
    const timer = setTimeout(() => {
      pendingCodeSaves.delete(sessionId);
      saveCodeNow(sessionId, code);
    }, codeSaveDebounceMs);
    pendingCodeSaves.set(sessionId, { timer, code });
  };

  // Forget per-session data once nobody is left in it.
  const cleanupSession = (sessionId) => {
    activeUsers.delete(sessionId);
    whiteboardStates.delete(sessionId);
    lineCounts.delete(sessionId);
  };

  const sessionUsers = (sessionId) =>
    Array.from(activeUsers.get(sessionId)?.values() || []);

  // Add objects to a session's stored whiteboard, replacing any with the same id.
  const upsertWhiteboardObjects = (sessionId, objects) => {
    if (!whiteboardStates.has(sessionId)) whiteboardStates.set(sessionId, []);
    const state = whiteboardStates.get(sessionId);
    for (const obj of objects) {
      const index = state.findIndex((existing) => existing.id === obj.id);
      if (index >= 0) state[index] = obj;
      else state.push(obj);
    }
  };

  const generateObjectId = () =>
    `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

  // ---------------------------------------------------------------------
  // Handshake authentication
  // ---------------------------------------------------------------------
  io.use(async (socket, next) => {
    socket.data.user = null;
    const token = socket.handshake.auth?.token;
    if (!token) return next(); // anonymous: stats only

    try {
      const decoded = await auth.verifyIdToken(token);
      socket.data.user = {
        uid: decoded.uid,
        name: decoded.name || null,
        email: decoded.email || null,
        picture: decoded.picture || null,
      };
      next();
    } catch {
      next(new Error("Unauthorized: invalid token"));
    }
  });

  // ---------------------------------------------------------------------
  // Per-connection handlers
  // ---------------------------------------------------------------------
  io.on("connection", (socket) => {
    let currentSessionId = null;

    const fail = (message) => socket.emit("error", { message });
    const user = () => socket.data.user;

    // Personal room, so REST routes can notify this user (all their tabs).
    if (user()) socket.join(userRoom(user().uid));
    const userTag = () => ({
      id: user().uid,
      name: activeUsers.get(currentSessionId)?.get(socket.id)?.name,
    });

    // Guard for events that only make sense inside a joined session.
    const requireSession = () => {
      if (!currentSessionId) {
        fail("You must join a session first");
        return false;
      }
      return true;
    };

    const leaveCurrentSession = () => {
      const sessionId = currentSessionId;
      if (!sessionId) return;
      currentSessionId = null;
      socket.leave(sessionId);

      const users = activeUsers.get(sessionId);
      if (!users) return;
      users.delete(socket.id);
      if (!userStillInSession(sessionId, user().uid)) {
        endPresence(sessionId, user().uid);
      }
      if (users.size === 0) cleanupSession(sessionId);
      else io.to(sessionId).emit("users-update", sessionUsers(sessionId));
    };

    // Shared by "join-session" and "authenticate": check access, join the
    // room and register presence. Returns true on success.
    const joinSessionRoom = async (sessionId, displayName) => {
      if (!user()) {
        fail("You must be signed in to join a session");
        return false;
      }
      if (!sessionId || typeof sessionId !== "string") {
        fail("Session ID is required");
        return false;
      }

      // Already in this session on this socket (e.g. after switching between
      // the editor and the whiteboard): nothing to check again, but send the
      // participant list so the page that just opened can show it.
      if (
        currentSessionId === sessionId &&
        activeUsers.get(sessionId)?.has(socket.id)
      ) {
        socket.emit("users-update", sessionUsers(sessionId));
        return true;
      }

      const session = await models.sessions.findById(sessionId);
      if (!session) {
        fail("Session not found");
        return false;
      }
      if (!session.participants.includes(user().uid)) {
        fail("Access denied: you are not a participant in this session");
        return false;
      }
      if (session.status === STATUS.ENDED) {
        fail("This session has ended");
        return false;
      }

      // Start the lines-of-code count from the current code, so a restart
      // (or the room emptying) does not count existing lines again.
      if (!lineCounts.has(sessionId)) {
        const code =
          pendingCodeSaves.get(sessionId)?.code ??
          (await models.sessions.getCode(session));
        if (!lineCounts.has(sessionId)) {
          lineCounts.set(sessionId, countLines(code));
        }
      }

      if (currentSessionId && currentSessionId !== sessionId) {
        leaveCurrentSession();
      }

      currentSessionId = sessionId;
      socket.join(sessionId);

      if (!activeUsers.has(sessionId)) activeUsers.set(sessionId, new Map());
      activeUsers.get(sessionId).set(socket.id, {
        id: user().uid,
        // The display name is cosmetic; the uid always comes from the token.
        name: user().name || displayName || user().email || "Anonymous",
        avatar: user().picture,
        socketId: socket.id,
        isActive: true,
        isHost: session.createdBy === user().uid,
      });
      startPresence(sessionId, user().uid);

      io.to(sessionId).emit("users-update", sessionUsers(sessionId));
      return true;
    };

    // --- Stats -----------------------------------------------------------
    socket.on("request-global-stats", () => {
      socket.emit("global-stats", globalStats);
    });

    // --- Joining and leaving ---------------------------------------------
    socket.on("join-session", async (sessionId) => {
      try {
        if (await joinSessionRoom(sessionId)) {
          socket.emit("joined-session-room", { sessionId });
        }
      } catch (error) {
        console.error("join-session failed:", error);
        fail("Failed to join session");
      }
    });

    socket.on("authenticate", async (data = {}) => {
      try {
        const { sessionId } = data;
        if (await joinSessionRoom(sessionId, data.user?.displayName)) {
          socket.emit("joined-session", {
            sessionId,
            users: sessionUsers(sessionId),
          });
        }
      } catch (error) {
        console.error("authenticate failed:", error);
        fail("Failed to authenticate");
      }
    });

    socket.on("leave-session", () => {
      leaveCurrentSession();
    });

    socket.on("disconnect", () => {
      leaveCurrentSession();
    });

    socket.on("get-users", () => {
      if (!requireSession()) return;
      socket.emit("users-update", sessionUsers(currentSessionId));
    });

    // --- Code editor -------------------------------------------------------
    socket.on("code-change", (data = {}) => {
      if (!requireSession()) return;
      if (typeof data.content !== "string") return;
      if (Buffer.byteLength(data.content) > LIMITS.codeBytes) {
        return fail("The code is too large to save (limit: 900 KB)");
      }

      // Lines-of-code stats: count growth beyond the highest size seen, and
      // credit it to the user who typed it.
      const lineCount = countLines(data.content);
      const previous = lineCounts.get(currentSessionId) ?? 0;
      if (lineCount > previous) {
        const added = lineCount - previous;
        lineCounts.set(currentSessionId, lineCount);
        globalStats.totalLinesOfCode += added;
        pendingPlatformLines += added;
        addPendingStat(user().uid, "linesOfCode", added);
      }

      socket
        .to(currentSessionId)
        .emit("code-update", { ...data, user: userTag() });
      scheduleCodeSave(currentSessionId, data.content);
    });

    // Saved too, so someone joining later gets the current language.
    socket.on("language-change", async (data = {}) => {
      if (!requireSession()) return;
      const sessionId = currentSessionId;
      const language = normalizeLanguage(data.language);
      if (!language) return fail("Unsupported language");

      socket
        .to(sessionId)
        .emit("language-change", { ...data, language, user: userTag() });

      try {
        await models.sessions.setLanguage(sessionId, language);
      } catch (error) {
        console.error(`Failed to save language for ${sessionId}:`, error);
      }
    });

    socket.on("challenge-selected", (data = {}) => {
      if (!requireSession()) return;
      socket
        .to(currentSessionId)
        .emit("challenge-selected", { ...data, user: userTag() });
    });

    socket.on("challenge-closed", (data = {}) => {
      if (!requireSession()) return;
      socket
        .to(currentSessionId)
        .emit("challenge-closed", { ...data, user: userTag() });
    });

    // --- Whiteboard (kept in memory only) ----------------------------------
    socket.on("whiteboard-draw", (data = {}) => {
      if (!requireSession()) return;
      const enriched = { ...data, user: userTag() };

      if (Array.isArray(enriched.objects)) {
        for (const obj of enriched.objects) {
          if (!obj.id) obj.id = generateObjectId();
        }
        upsertWhiteboardObjects(currentSessionId, enriched.objects);
      }

      socket.to(currentSessionId).emit("whiteboard-draw", enriched);
    });

    socket.on("whiteboard-update", (data = {}) => {
      if (!requireSession()) return;
      const enriched = { ...data, user: userTag() };

      if (enriched.object) {
        if (!enriched.object.id) enriched.object.id = generateObjectId();
        upsertWhiteboardObjects(currentSessionId, [enriched.object]);
      }

      socket.to(currentSessionId).emit("whiteboard-update", enriched);
    });

    socket.on("whiteboard-clear", (data = {}) => {
      if (!requireSession()) return;
      whiteboardStates.set(currentSessionId, []);
      socket
        .to(currentSessionId)
        .emit("whiteboard-clear", { ...data, user: userTag() });
    });

    // A newcomer asks for the board: answer from memory if we have it,
    // otherwise ask the other participants to send theirs.
    socket.on("whiteboard-request-state", (data = {}) => {
      if (!requireSession()) return;
      if (data.sessionId !== currentSessionId) {
        return fail("Session ID mismatch");
      }

      const stored = whiteboardStates.get(currentSessionId);
      if (stored?.length) {
        socket.emit("whiteboard-state", {
          sessionId: currentSessionId,
          objects: stored,
          source: "server-stored",
        });
      } else {
        socket.to(currentSessionId).emit("whiteboard-state-request", {
          sessionId: currentSessionId,
          requestingUserId: user().uid,
          socketId: socket.id,
        });
      }
    });

    socket.on("whiteboard-state-response", (data = {}) => {
      if (!requireSession()) return;
      const { objects, targetSocketId } = data;
      if (!targetSocketId || !Array.isArray(objects)) {
        return fail("Invalid state response data");
      }
      // Only answer sockets that are in the same session.
      if (!activeUsers.get(currentSessionId)?.has(targetSocketId)) return;

      if (objects.length > 0)
        upsertWhiteboardObjects(currentSessionId, objects);

      io.to(targetSocketId).emit("whiteboard-state", {
        sessionId: currentSessionId,
        objects,
        user: userTag(),
      });
    });

    // --- Video chat signalling (PeerJS ids are exchanged over the socket) --
    const relayPeerEvent =
      (event) =>
      (data = {}) => {
        // peer-left is often sent while leaving; ignore it quietly then.
        if (!currentSessionId) return;
        socket.to(currentSessionId).emit(event, {
          ...data,
          sessionId: currentSessionId,
          userId: user().uid,
        });
      };
    socket.on("peer-joined", relayPeerEvent("peer-joined"));
    socket.on("peer-left", relayPeerEvent("peer-left"));
    socket.on(
      "request-peer-connections",
      relayPeerEvent("request-peer-connections"),
    );

    socket.on("find-user-socket", (data = {}, callback) => {
      if (typeof callback !== "function") return;
      if (!data.userId) return callback({ error: "User ID is required" });

      for (const users of activeUsers.values()) {
        for (const [socketId, participant] of users) {
          if (participant.id === data.userId) {
            return callback({ socketId, success: true });
          }
        }
      }
      callback({ socketId: null, success: false });
    });
  });

  // Shut down cleanly: stop timers, then save what is still only in memory
  // (code waiting for its debounce, time spent so far, unsaved stats).
  // Returns a promise that resolves once those writes have finished.
  const stop = async () => {
    clearInterval(statsInterval);

    const codeWrites = [];
    for (const [sessionId, { timer, code }] of pendingCodeSaves) {
      clearTimeout(timer);
      codeWrites.push(saveCodeNow(sessionId, code));
    }
    pendingCodeSaves.clear();

    for (const key of [...presence.keys()]) {
      const [sessionId, uid] = key.split("|");
      endPresence(sessionId, uid);
    }

    await Promise.all([...codeWrites, flushStats()]);
  };

  return { stop };
};

module.exports = { setupSocketHandlers };
