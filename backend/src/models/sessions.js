// Session model: the ONLY code that reads or writes the `sessions` collection.
// Routes and socket handlers call these functions instead of using Firestore
// directly, so the document shape, its defaults and its validation live in
// one place.
//
// Firestore layout
//   sessions/{id}                  metadata: small, safe to list
//     title, description, language, isPublic, sessionCode,
//     createdBy, participants[], status ("active" | "ended"),
//     createdAt, updatedAt, endedAt
//   sessions/{id}/content/editor   { code, updatedAt }
//
// Why the code lives in its own document: list queries download whole
// documents, so keeping the code out of `sessions/{id}` keeps every list
// small, and the code gets Firestore's 1 MiB document limit to itself.
//
// Older documents used `isActive` instead of `status`, kept `code` in the
// session document, and could hold languages like "" or "C++". fromDoc()
// understands both shapes; scripts/migrate-data.js converts old documents.
const crypto = require("crypto");
const { normalizeLanguage } = require("../config/languages");

const STATUS = Object.freeze({ ACTIVE: "active", ENDED: "ended" });

const LIMITS = Object.freeze({
  title: 100, // characters
  description: 500, // characters
  codeBytes: 900 * 1024, // stays under Firestore's 1 MiB per document
});

// 32 characters without the look-alikes 0/O and 1/I. Exactly 32 matters:
// 256 is divisible by 32, so `byte % 32` picks every character equally often.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

const generateSessionCode = () =>
  Array.from(
    crypto.randomBytes(CODE_LENGTH),
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length],
  ).join("");

// "abc 234" -> "ABC234"; null if it cannot be a join code.
const normalizeSessionCode = (value) => {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return code.length === CODE_LENGTH ? code : null;
};

// Firestore returns Timestamps; plain Dates (e.g. just written) pass through.
const toDate = (value) => (value?.toDate ? value.toDate() : (value ?? null));

// A Firestore document -> a plain, normalised session object.
const fromDoc = (doc) => {
  const d = doc.data();
  const ended = d.status === STATUS.ENDED || d.isActive === false;
  return {
    id: doc.id,
    title: d.title || "Untitled Session",
    description: d.description || "",
    language: normalizeLanguage(d.language) || "javascript",
    isPublic: d.isPublic === true,
    sessionCode: d.sessionCode || null,
    createdBy: d.createdBy,
    participants: Array.isArray(d.participants) ? d.participants : [],
    status: ended ? STATUS.ENDED : STATUS.ACTIVE,
    createdAt: toDate(d.createdAt),
    updatedAt: toDate(d.updatedAt),
    endedAt: toDate(d.endedAt),
    // Old documents only; read by getCode() until they are migrated.
    legacyCode: typeof d.code === "string" ? d.code : null,
  };
};

const newestFirst = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

// Check what a client sent to POST /api/sessions.
// Returns { value } with clean fields, or { error } with a message.
const validateNewSession = (input = {}) => {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { error: "Session title is required" };
  if (title.length > LIMITS.title) {
    return { error: `Title must be at most ${LIMITS.title} characters` };
  }

  if (input.description != null && typeof input.description !== "string") {
    return { error: "Description must be text" };
  }
  const description = (input.description || "").trim();
  if (description.length > LIMITS.description) {
    return {
      error: `Description must be at most ${LIMITS.description} characters`,
    };
  }

  const language = normalizeLanguage(input.language ?? "javascript");
  if (!language) return { error: "Unsupported language" };

  return {
    value: { title, description, language, isPublic: input.isPublic === true },
  };
};

const createSessionModel = ({ db, FieldValue }) => {
  const collection = db.collection("sessions");
  const editorDoc = (id) =>
    collection.doc(id).collection("content").doc("editor");

  const isCodeTaken = async (code) =>
    !(await collection.where("sessionCode", "==", code).limit(1).get()).empty;

  return {
    // `fields` must come from validateNewSession().
    async create(ownerId, fields) {
      let sessionCode;
      do {
        sessionCode = generateSessionCode();
      } while (await isCodeTaken(sessionCode));

      const now = new Date();
      const data = {
        ...fields,
        sessionCode,
        createdBy: ownerId,
        participants: [ownerId],
        status: STATUS.ACTIVE,
        createdAt: now,
        updatedAt: now,
        endedAt: null,
      };

      // A batch writes both documents or neither.
      const ref = collection.doc();
      const batch = db.batch();
      batch.set(ref, data);
      batch.set(editorDoc(ref.id), { code: "", updatedAt: now });
      await batch.commit();

      return { id: ref.id, ...data, legacyCode: null };
    },

    async findById(id) {
      if (typeof id !== "string" || !id) return null;
      const doc = await collection.doc(id).get();
      return doc.exists ? fromDoc(doc) : null;
    },

    // Any status; the caller decides whether an ended session is acceptable.
    async findByCode(code) {
      const normalized = normalizeSessionCode(code);
      if (!normalized) return null;
      const snapshot = await collection
        .where("sessionCode", "==", normalized)
        .limit(1)
        .get();
      return snapshot.empty ? null : fromDoc(snapshot.docs[0]);
    },

    // Public sessions (active and ended), newest first. One equality filter,
    // so Firestore's automatic index is enough; sorting happens here.
    async listPublic(limit = 100) {
      const snapshot = await collection.where("isPublic", "==", true).get();
      return snapshot.docs.map(fromDoc).sort(newestFirst).slice(0, limit);
    },

    // Sessions a user takes part in (owned or joined), newest first.
    async listForUser(uid) {
      const snapshot = await collection
        .where("participants", "array-contains", uid)
        .get();
      return snapshot.docs.map(fromDoc).sort(newestFirst);
    },

    // arrayUnion adds the uid inside Firestore, so two people joining at the
    // same moment cannot overwrite each other (a read-then-write could).
    async addParticipant(id, uid) {
      await collection.doc(id).update({
        participants: FieldValue.arrayUnion(uid),
        updatedAt: new Date(),
      });
    },

    async end(id) {
      const now = new Date();
      await collection
        .doc(id)
        .update({ status: STATUS.ENDED, endedAt: now, updatedAt: now });
    },

    async setLanguage(id, language) {
      const normalized = normalizeLanguage(language);
      if (!normalized) throw new Error(`Unsupported language: ${language}`);
      await collection
        .doc(id)
        .update({ language: normalized, updatedAt: new Date() });
      return normalized;
    },

    // The saved code of a session object returned by this model.
    async getCode(session) {
      const doc = await editorDoc(session.id).get();
      if (doc.exists) return doc.data().code || "";
      return session.legacyCode || "";
    },

    async saveCode(id, code) {
      await editorDoc(id).set({ code, updatedAt: new Date() }, { merge: true });
    },
  };
};

module.exports = {
  createSessionModel,
  validateNewSession,
  normalizeSessionCode,
  STATUS,
  LIMITS,
  CODE_LENGTH,
};
