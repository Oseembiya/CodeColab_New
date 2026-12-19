// Code execution: /api/code
// Runs code through the Judge0 API (hosted on RapidAPI). The RapidAPI key
// stays on the server; the browser only ever talks to this route.
const express = require("express");
const axios = require("axios");
const rateLimit = require("express-rate-limit");
const { LANGUAGES, normalizeLanguage } = require("../config/languages");

const router = express.Router();

const JUDGE0_API_URL =
  process.env.JUDGE0_API_URL || "https://judge0-ce.p.rapidapi.com";
const JUDGE0_HOST = new URL(JUDGE0_API_URL).host;

// Strip whitespace / non-printable characters that break the HTTP header.
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY
  ? process.env.RAPIDAPI_KEY.trim().replace(/[^\x20-\x7E]/g, "")
  : null;

const POLL_INTERVAL_MS = 1000;
const MAX_POLLS = 10;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// This route needs no login (the /demo editor uses it), so without a limit
// anyone could loop requests and use up the paid RapidAPI quota.
const executeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10, // runs per IP per minute
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Too many code runs. Please wait a minute and try again.",
  },
});

router.post("/execute", executeLimiter, async (req, res) => {
  if (!RAPIDAPI_KEY) {
    return res.status(500).json({
      status: "error",
      message: "Code execution is not configured (RAPIDAPI_KEY is missing)",
    });
  }

  const { code, language, stdin } = req.body || {};

  if (!code) {
    return res
      .status(400)
      .json({ status: "error", message: "No code provided" });
  }

  // Editor language -> Judge0 language id (shared list: config/languages.js)
  const languageId = LANGUAGES[normalizeLanguage(language)];
  if (!languageId) {
    return res.status(400).json({
      status: "error",
      message: `Unsupported language: ${language}`,
    });
  }

  const headers = {
    "X-RapidAPI-Key": RAPIDAPI_KEY,
    "X-RapidAPI-Host": JUDGE0_HOST,
    "Content-Type": "application/json",
  };

  try {
    const submission = await axios.post(
      `${JUDGE0_API_URL}/submissions`,
      { source_code: code, language_id: languageId, stdin: stdin || "" },
      { headers },
    );
    const { token } = submission.data;

    // Judge0 status ids 1 and 2 mean "In Queue" and "Processing".
    let result;
    let polls = 0;
    do {
      await sleep(POLL_INTERVAL_MS);
      result = await axios.get(`${JUDGE0_API_URL}/submissions/${token}`, {
        headers,
      });
      polls++;
    } while (result.data.status.id <= 2 && polls < MAX_POLLS);

    res.json(result.data);
  } catch (error) {
    console.error("Code execution error:", error.message);
    const status = error.response?.status || 500;
    res.status(status).json({
      status: "error",
      message: "Failed to execute code",
      details: error.response?.data?.message || error.message,
    });
  }
});

module.exports = router;
