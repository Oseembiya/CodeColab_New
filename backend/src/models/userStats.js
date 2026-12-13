// User stats model: `userStats/{uid}`, the activity counters shown on the
// dashboard and profile.
//
// Only the backend writes these (Firestore rules deny the browser), and it
// computes them from what actually happened:
//   totalSessions   +1 when the user creates a session
//   collaborations  +1 for both people when someone joins another's session
//   linesOfCode     lines the user added in the shared editor
//   hoursSpent      time the user spent inside a session
//
// Counters are updated with FieldValue.increment, which Firestore applies
// atomically, so concurrent updates never overwrite each other.
//
// Before this model the counters lived in `users/{uid}.metrics`, written by
// the browser. get() falls back to them until scripts/migrate-data.js has
// copied them here.
const STAT_KEYS = Object.freeze([
  "totalSessions",
  "collaborations",
  "linesOfCode",
  "hoursSpent",
]);

const emptyStats = () => ({
  totalSessions: 0,
  collaborations: 0,
  linesOfCode: 0,
  hoursSpent: 0,
  updatedAt: null,
});

const toDate = (value) => (value?.toDate ? value.toDate() : value ?? null);

const pickStats = (data = {}) => {
  const stats = emptyStats();
  for (const key of STAT_KEYS) {
    if (typeof data[key] === "number" && Number.isFinite(data[key])) {
      stats[key] = data[key];
    }
  }
  stats.updatedAt = toDate(data.updatedAt ?? data.lastUpdated);
  return stats;
};

const createUserStatsModel = ({ db, FieldValue }) => {
  const statsDoc = (uid) => db.collection("userStats").doc(uid);

  return {
    async get(uid) {
      const doc = await statsDoc(uid).get();
      if (doc.exists) return pickStats(doc.data());

      // Not migrated yet: show the old counters instead of zeros.
      const userDoc = await db.collection("users").doc(uid).get();
      return pickStats(userDoc.exists ? userDoc.data().metrics : undefined);
    },

    // increment("uid", { linesOfCode: 3, hoursSpent: 0.25 })
    // Unknown keys and non-positive / non-numeric values are ignored.
    async increment(uid, deltas = {}) {
      const update = {};
      for (const key of STAT_KEYS) {
        const value = deltas[key];
        if (typeof value === "number" && Number.isFinite(value) && value > 0) {
          update[key] = FieldValue.increment(value);
        }
      }
      if (Object.keys(update).length === 0) return;

      update.updatedAt = new Date();
      // merge: creates the document on first use, keeps other fields.
      await statsDoc(uid).set(update, { merge: true });
    },
  };
};

module.exports = { createUserStatsModel, STAT_KEYS, emptyStats };
