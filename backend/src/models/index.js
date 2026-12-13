// The app's models, connected to the real Firestore database.
//   const { sessions, userStats, platformMetrics } = require("../models");
const firebase = require("../config/firebase");
const { createModels } = require("./createModels");

module.exports = createModels(firebase);
