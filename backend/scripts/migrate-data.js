// One-off data migration: converts documents written by the old code into the
// shape the models in src/models expect.
//
//   npm run migrate                    dry run: only reports what it would do
//   npm run migrate -- --apply         writes the new fields (old ones stay)
//   npm run migrate -- --apply --cleanup
//                                      also deletes the old fields
//
// Safe to run more than once: every step checks whether it is already done.
// Run it without --cleanup first and keep the old fields until the new
// backend is deployed and working; the models read both shapes meanwhile.
//
// What it changes
//   sessions/{id}
//     isActive -> status ("active" | "ended") and endedAt
//     code     -> sessions/{id}/content/editor   (only if that doc is missing)
//     language -> a supported id ("C++" -> "cpp", "" -> "javascript", ...)
//     --cleanup: deletes isActive and code
//   users/{uid}.metrics -> userStats/{uid}
//     Added with FieldValue.increment, so stats the new backend has already
//     counted are kept. `legacyImported: true` marks the import as done, and a
//     transaction makes sure it is only ever added once.
//     --cleanup: deletes users/{uid}.metrics (only once imported)
//   platformMetrics/global
//     --cleanup: deletes activeSessions, collaboratingUsers, lastUpdated
//     (live numbers that are no longer stored)
//
// Note: .env.development and .env.production point to the same Firebase
// project, so this runs against the real data either way.
const { normalizeLanguage } = require("../src/config/languages");
const { STATUS } = require("../src/models/sessions");
const { STAT_KEYS } = require("../src/models/userStats");

const OLD_PLATFORM_FIELDS = [
  "activeSessions",
  "collaboratingUsers",
  "lastUpdated",
];

const isPositiveNumber = (value) =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

async function migrateSessions(db, FieldValue, { apply, cleanup }, report) {
  const snapshot = await db.collection("sessions").get();
  report.sessions.scanned = snapshot.size;

  for (const doc of snapshot.docs) {
    const d = doc.data();
    const update = {};
    const editorRef = doc.ref.collection("content").doc("editor");

    // isActive -> status / endedAt
    if (d.status !== STATUS.ACTIVE && d.status !== STATUS.ENDED) {
      const ended = d.isActive === false;
      update.status = ended ? STATUS.ENDED : STATUS.ACTIVE;
      if (!("endedAt" in d)) {
        // The old code did not record when a session ended; its last update
        // is the best guess.
        update.endedAt = ended ? (d.updatedAt ?? null) : null;
      }
      report.sessions.status++;
    }

    // language -> a supported id
    const language = normalizeLanguage(d.language) || "javascript";
    if (language !== d.language) {
      update.language = language;
      report.sessions.language++;
    }

    // code -> content/editor
    let editorExists = (await editorRef.get()).exists;
    if (typeof d.code === "string" && !editorExists) {
      report.sessions.codeMoved++;
      if (apply) {
        await editorRef.set({
          code: d.code,
          updatedAt: d.updatedAt ?? new Date(),
        });
        editorExists = true;
      }
    }

    if (cleanup) {
      if ("isActive" in d) update.isActive = FieldValue.delete();
      // Only delete the old code once the editor document holds a copy.
      if ("code" in d && editorExists) update.code = FieldValue.delete();
      if (update.isActive || update.code) report.sessions.cleaned++;
    }

    if (Object.keys(update).length > 0) {
      report.sessions.updated++;
      if (apply) await doc.ref.update(update);
    }
  }
}

async function migrateUserStats(db, FieldValue, { apply, cleanup }, report) {
  const snapshot = await db.collection("users").get();
  report.users.scanned = snapshot.size;

  for (const doc of snapshot.docs) {
    const metrics = doc.data().metrics;
    if (!metrics || typeof metrics !== "object") continue;

    const statsRef = db.collection("userStats").doc(doc.id);
    const deltas = {};
    for (const key of STAT_KEYS) {
      if (isPositiveNumber(metrics[key])) deltas[key] = metrics[key];
    }

    let imported = false;
    if (apply) {
      // Read and write in one transaction: if two runs overlap, only one of
      // them can add the old counters.
      imported = await db.runTransaction(async (tx) => {
        const stats = await tx.get(statsRef);
        if (stats.exists && stats.data().legacyImported === true) return false;
        const update = { legacyImported: true, updatedAt: new Date() };
        for (const [key, value] of Object.entries(deltas)) {
          update[key] = FieldValue.increment(value);
        }
        tx.set(statsRef, update, { merge: true });
        return true;
      });
    } else {
      const stats = await statsRef.get();
      imported = !(stats.exists && stats.data().legacyImported === true);
    }
    if (imported) report.users.imported++;

    if (cleanup) {
      const stats = await statsRef.get();
      const done = stats.exists && stats.data().legacyImported === true;
      // In a dry run the import above did not happen, so count what WOULD be
      // cleaned: anything already imported or about to be.
      if (done || (!apply && imported)) {
        report.users.cleaned++;
        if (apply) await doc.ref.update({ metrics: FieldValue.delete() });
      }
    }
  }
}

async function migratePlatformMetrics(
  db,
  FieldValue,
  { apply, cleanup },
  report,
) {
  if (!cleanup) return;
  const ref = db.collection("platformMetrics").doc("global");
  const doc = await ref.get();
  if (!doc.exists) return;

  const d = doc.data();
  const update = {};
  for (const field of OLD_PLATFORM_FIELDS) {
    if (field in d) update[field] = FieldValue.delete();
  }
  if (Object.keys(update).length === 0) return;

  report.platform.cleaned = Object.keys(update).length;
  if (apply) await ref.update(update);
}

// Exported so it can be tested against a fake database.
async function migrate(
  db,
  FieldValue,
  { apply = false, cleanup = false } = {},
) {
  const report = {
    mode: apply ? "apply" : "dry run",
    cleanup,
    sessions: {
      scanned: 0,
      updated: 0,
      status: 0,
      language: 0,
      codeMoved: 0,
      cleaned: 0,
    },
    users: { scanned: 0, imported: 0, cleaned: 0 },
    platform: { cleaned: 0 },
  };
  const opts = { apply, cleanup };
  await migrateSessions(db, FieldValue, opts, report);
  await migrateUserStats(db, FieldValue, opts, report);
  await migratePlatformMetrics(db, FieldValue, opts, report);
  return report;
}

const printReport = (r) => {
  const verb = r.mode === "apply" ? "" : "would be ";
  console.log(`\nMigration (${r.mode}${r.cleanup ? ", with cleanup" : ""})`);
  console.log(
    `Sessions: ${r.sessions.scanned} scanned, ${r.sessions.updated} ${verb}updated`,
  );
  console.log(`  status set from isActive:   ${r.sessions.status}`);
  console.log(`  language normalised:        ${r.sessions.language}`);
  console.log(`  code moved to content/editor: ${r.sessions.codeMoved}`);
  if (r.cleanup)
    console.log(`  old fields ${verb}deleted:     ${r.sessions.cleaned}`);
  console.log(`Users: ${r.users.scanned} scanned`);
  console.log(`  metrics ${verb}copied to userStats: ${r.users.imported}`);
  if (r.cleanup)
    console.log(`  old metrics ${verb}deleted: ${r.users.cleaned}`);
  if (r.cleanup)
    console.log(`Platform: ${r.platform.cleaned} old field(s) ${verb}deleted`);
  if (r.mode !== "apply")
    console.log("\nNothing was written. Add --apply to write.");
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const cleanup = args.includes("--cleanup");

  // Loaded here, not at the top, so tests can import migrate() without
  // Firebase credentials.
  const { db, FieldValue } = require("../src/config/firebase");

  migrate(db, FieldValue, { apply, cleanup })
    .then((report) => {
      printReport(report);
      process.exit(0);
    })
    .catch((error) => {
      console.error("Migration failed:", error);
      process.exit(1);
    });
}

module.exports = { migrate };
