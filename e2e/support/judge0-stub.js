// A fake Judge0 API for the end-to-end tests, so running code never calls
// (or pays for) the real one. It answers the two requests the backend makes
// (routes/codeExecution.js):
//
//   POST /submissions           -> { token }
//   GET  /submissions/:token    -> a finished, successful run
//
// GET /last-submission returns what the backend sent last, so a test can
// check that the right language id was used.
const http = require("http");

const PORT = Number(process.env.JUDGE0_STUB_PORT || 3102);
let lastSubmission = null;

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health")
    return send(res, 200, { ok: true });

  if (req.method === "GET" && req.url === "/last-submission") {
    return send(res, 200, lastSubmission);
  }

  if (req.method === "POST" && req.url.startsWith("/submissions")) {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      lastSubmission = JSON.parse(body || "{}");
      send(res, 201, { token: "stub-token" });
    });
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/submissions/")) {
    return send(res, 200, {
      status: { id: 3, description: "Accepted" },
      stdout: "Hello from the Judge0 stub\n",
      stderr: null,
      compile_output: null,
    });
  }

  send(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Judge0 stub listening on http://127.0.0.1:${PORT}`);
});
