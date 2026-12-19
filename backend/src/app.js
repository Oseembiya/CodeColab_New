// Builds the Express application (routes + middleware) WITHOUT starting it.
//
// Keeping "build the app" separate from "listen on a port" (see server.js)
// means tests can import the app and send requests to it in memory, without
// opening a real port or starting background timers.
const express = require("express");
const cors = require("cors");

const sessionsRoutes = require("./routes/sessions");
const codeExecutionRoutes = require("./routes/codeExecution");
const metricsRoutes = require("./routes/metrics");
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

const app = express();

// Render (and the Netlify proxy) sit in front of this server, so the real
// client IP arrives in the X-Forwarded-For header. Trusting exactly one proxy
// hop makes req.ip correct, which the rate limiter in routes/codeExecution.js
// relies on. Never use `true` here: clients could then spoof their IP.
app.set("trust proxy", 1);

app.use(
  cors({
    origin: FRONTEND_URL,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
    optionsSuccessStatus: 200,
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Liveness checks (used by Render and for a quick manual check).
app.get("/", (req, res) => {
  res
    .status(200)
    .json({ status: "success", message: "CodeColab API is running" });
});

app.get("/health", (req, res) => {
  res.status(200).json({ status: "UP", timestamp: new Date().toISOString() });
});

// Feature routes
app.use("/api/sessions", sessionsRoutes);
app.use("/api/code", codeExecutionRoutes);
app.use("/api/metrics", metricsRoutes);

// Unknown routes get a JSON 404 instead of Express's HTML page.
app.use((req, res) => {
  res.status(404).json({ status: "error", message: "Not found" });
});

// Error handling middleware.
// Express recognises error handlers by their 4 parameters, so `next` must
// stay in the signature even though it is not called.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("Error:", err);
  res.status(err.status || 500).json({
    status: "error",
    message: err.status ? err.message : "Internal Server Error",
  });
});

module.exports = { app, FRONTEND_URL };
