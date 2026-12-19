// Collaborative session endpoints: /api/sessions
//
// This file decides WHO may do WHAT and what the API returns. How sessions
// are stored is the model's job (models/sessions.js).
const express = require("express");
const { sessions, userStats } = require("../models");
const {
  STATUS,
  validateNewSession,
  CODE_LENGTH,
} = require("../models/sessions");
const { authenticateUser } = require("../middleware/auth");
const { notifySessionEnded } = require("../socket/notify");

const router = express.Router();

const PUBLIC_LIST_LIMIT = 100;

// --- API views ------------------------------------------------------------

// For lists: no code, no join code, no participant ids. `createdBy` lets the
// client tell which sessions it owns.
const toSummary = (session) => ({
  id: session.id,
  name: session.title,
  createdBy: session.createdBy,
  description: session.description,
  language: session.language,
  createdAt: session.createdAt,
  participants: session.participants.length,
  isPublic: session.isPublic,
  status: session.status,
});

// For participants only: everything, including the code and the join code.
const toDetails = (session, code) => ({
  id: session.id,
  title: session.title,
  name: session.title,
  description: session.description,
  language: session.language,
  code,
  createdBy: session.createdBy,
  participants: session.participants,
  isPublic: session.isPublic,
  sessionCode: session.sessionCode,
  status: session.status,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  endedAt: session.endedAt,
});

const sendError = (res, status, message) =>
  res.status(status).json({ status: "error", message });

// Stats are nice to have: a failure must never break the request itself.
const countStats = (uid, deltas) =>
  userStats
    .increment(uid, deltas)
    .catch((error) =>
      console.error(`Failed to update stats for ${uid}:`, error),
    );

// --- Routes ---------------------------------------------------------------

// Create a new session
router.post("/", authenticateUser, async (req, res) => {
  const { value, error } = validateNewSession(req.body);
  if (error) return sendError(res, 400, error);

  try {
    const session = await sessions.create(req.user.uid, value);
    await countStats(req.user.uid, { totalSessions: 1 });
    res.status(201).json({ status: "success", data: toDetails(session, "") });
  } catch (err) {
    console.error("Error creating session:", err);
    sendError(res, 500, "Failed to create session");
  }
});

// Public sessions, active AND ended, for the Live Sessions page (ended ones
// show as "Completed"). No login required. Private sessions are never listed
// here: only their participants see them (GET /), and joining needs the code.
router.get("/public", async (req, res) => {
  try {
    const list = await sessions.listPublic(PUBLIC_LIST_LIMIT);
    res.status(200).json({ status: "success", data: list.map(toSummary) });
  } catch (error) {
    console.error("Error fetching public sessions:", error);
    sendError(res, 500, "Failed to fetch public sessions");
  }
});

// Sessions the signed-in user takes part in
router.get("/", authenticateUser, async (req, res) => {
  try {
    const list = await sessions.listForUser(req.user.uid);
    res.status(200).json({ status: "success", data: list.map(toSummary) });
  } catch (error) {
    console.error("Error fetching sessions:", error);
    sendError(res, 500, "Failed to fetch sessions");
  }
});

// Resolve a 6-character join code to a session id. No login required; the
// code is the secret that grants access to a private session.
router.get("/code/:code", async (req, res) => {
  if (req.params.code.trim().length !== CODE_LENGTH) {
    return sendError(res, 400, "Invalid session code format");
  }

  try {
    const session = await sessions.findByCode(req.params.code);
    if (!session || session.status !== STATUS.ACTIVE) {
      return sendError(res, 404, "No active session found with this code");
    }
    res
      .status(200)
      .json({ status: "success", data: { sessionId: session.id } });
  } catch (error) {
    console.error("Error resolving session code:", error);
    sendError(res, 500, "Failed to resolve session code");
  }
});

// Full details of one session, for its participants only
router.get("/:id", authenticateUser, async (req, res) => {
  try {
    const session = await sessions.findById(req.params.id);
    if (!session) return sendError(res, 404, "Session not found");

    if (!session.participants.includes(req.user.uid)) {
      return sendError(
        res,
        403,
        "Access denied: You are not a participant in this session",
      );
    }

    const code = await sessions.getCode(session);
    res.status(200).json({ status: "success", data: toDetails(session, code) });
  } catch (error) {
    console.error("Error fetching session:", error);
    sendError(res, 500, "Failed to fetch session");
  }
});

// Join a session (become a participant).
//   Public session:  any signed-in user may join while it is active.
//   Private session: a newcomer must send the join code: body { code }.
//   Existing participants can always re-open it (e.g. after a refresh).
router.post("/:id/join", authenticateUser, async (req, res) => {
  const uid = req.user.uid;

  try {
    const session = await sessions.findById(req.params.id);
    if (!session) return sendError(res, 404, "Session not found");

    if (session.participants.includes(uid)) {
      const code = await sessions.getCode(session);
      return res.status(200).json({
        status: "success",
        message: "User is already a participant",
        data: toDetails(session, code),
      });
    }

    // Checked before "ended", so a stranger with only the id learns nothing
    // about a private session, not even whether it has ended.
    if (!session.isPublic) {
      const code =
        typeof req.body?.code === "string"
          ? req.body.code.trim().toUpperCase()
          : "";
      if (!code || code !== session.sessionCode) {
        return sendError(
          res,
          403,
          "This session is private: join it with its session code",
        );
      }
    }

    if (session.status !== STATUS.ACTIVE) {
      return sendError(res, 410, "This session has ended");
    }

    await sessions.addParticipant(session.id, uid);

    // A new collaborator: it counts for both the newcomer and the owner.
    if (session.createdBy && session.createdBy !== uid) {
      await Promise.all([
        countStats(uid, { collaborations: 1 }),
        countStats(session.createdBy, { collaborations: 1 }),
      ]);
    }

    const code = await sessions.getCode(session);
    res.status(200).json({
      status: "success",
      message: "Successfully joined session",
      // The caller is a participant now, so they get the full session.
      data: toDetails(
        { ...session, participants: [...session.participants, uid] },
        code,
      ),
    });
  } catch (error) {
    console.error("Error joining session:", error);
    sendError(res, 500, "Failed to join session");
  }
});

// End a session (owner only). The only way to end one.
router.post("/:id/end", authenticateUser, async (req, res) => {
  try {
    const session = await sessions.findById(req.params.id);
    if (!session) return sendError(res, 404, "Session not found");

    if (session.createdBy !== req.user.uid) {
      return sendError(
        res,
        403,
        "Access denied: Only the session creator can end it",
      );
    }

    await sessions.end(session.id);

    // Send everyone inside away and update Live Sessions cards (see notify.js).
    // server.js stores the Socket.IO server on the app as "io".
    notifySessionEnded(req.app.get("io"), session.id, session, req.user.uid);

    res
      .status(200)
      .json({ status: "success", message: "Session ended successfully" });
  } catch (error) {
    console.error("Error ending session:", error);
    sendError(res, 500, "Failed to end session");
  }
});

module.exports = router;
