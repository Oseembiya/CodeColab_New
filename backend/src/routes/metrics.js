// The signed-in user's activity stats: GET /api/metrics
//
// Read-only on purpose. The backend computes the stats itself from what
// users do (see models/userStats.js), so a client cannot inflate them.
// (There used to be POST /increment, which let the browser add any number.)
const express = require("express");
const { userStats } = require("../models");
const { authenticateUser } = require("../middleware/auth");

const router = express.Router();

router.use(authenticateUser);

router.get("/", async (req, res) => {
  try {
    const stats = await userStats.get(req.user.uid);
    res.status(200).json({
      status: "success",
      data: {
        totalSessions: stats.totalSessions,
        collaborations: stats.collaborations,
        linesOfCode: stats.linesOfCode,
        hoursSpent: stats.hoursSpent,
        lastUpdated: stats.updatedAt,
      },
    });
  } catch (error) {
    console.error("Error fetching user metrics:", error);
    res
      .status(500)
      .json({ status: "error", message: "Failed to fetch user metrics" });
  }
});

module.exports = router;
