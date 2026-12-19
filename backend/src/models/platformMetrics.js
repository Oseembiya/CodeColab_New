// Platform metrics model: `platformMetrics/global`, totals for the whole site.
//
// Only the running total of lines of code is stored. The live numbers on the
// dashboard (active sessions, people collaborating) are computed from who is
// connected right now, so they are never written to the database.
const createPlatformMetricsModel = ({ db, FieldValue }) => {
  const globalDoc = db.collection("platformMetrics").doc("global");

  return {
    async getTotalLinesOfCode() {
      const doc = await globalDoc.get();
      return (doc.exists && doc.data().totalLinesOfCode) || 0;
    },

    // FieldValue.increment adds inside Firestore, so several server instances
    // (or a restart in between) never overwrite each other's counts.
    async addLinesOfCode(count) {
      if (!(count > 0)) return;
      await globalDoc.set(
        {
          totalLinesOfCode: FieldValue.increment(count),
          updatedAt: new Date(),
        },
        { merge: true },
      );
    },
  };
};

module.exports = { createPlatformMetricsModel };
