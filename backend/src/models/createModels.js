// Builds every model from a Firestore instance.
//
// Taking `db` and `FieldValue` as arguments (instead of importing the real
// Firebase connection) lets tests build the same models on an in-memory fake.
const { createSessionModel } = require("./sessions");
const { createUserStatsModel } = require("./userStats");
const { createPlatformMetricsModel } = require("./platformMetrics");

const createModels = ({ db, FieldValue }) => ({
  sessions: createSessionModel({ db, FieldValue }),
  userStats: createUserStatsModel({ db, FieldValue }),
  platformMetrics: createPlatformMetricsModel({ db, FieldValue }),
});

module.exports = { createModels };
