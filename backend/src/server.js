// Server entry point: attaches Socket.IO to the Express app and starts
// listening.
//
// Configuration comes from environment variables. This file does not load any
// .env file itself; the npm script decides which one:
//   npm run dev / start:dev  -> .env.development (preloaded with -r dotenv/config)
//   npm run start:prod       -> .env.production
//   npm start (Render)       -> no file; Render sets the variables directly

const http = require("http");
const { Server } = require("socket.io");
const { app, FRONTEND_URL } = require("./app");
const { setupSocketHandlers } = require("./socket/handlers");

const PORT = process.env.PORT || 3001;

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: FRONTEND_URL,
    methods: ["GET", "POST", "OPTIONS"],
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  },
  transports: ["polling", "websocket"],
});

const sockets = setupSocketHandlers(io);
// Lets REST routes send real-time notifications: req.app.get("io").
app.set("io", io);

server.listen(PORT, () => {
  console.log(`CodeColab API listening on port ${PORT}`);
});

// Render sends SIGTERM on deploy; Ctrl+C sends SIGINT.
// Save what is still only in memory (pending code, stats) before exiting,
// but never wait longer than SHUTDOWN_TIMEOUT_MS.
const SHUTDOWN_TIMEOUT_MS = 8000;
let shuttingDown = false;

const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);

  const timeout = new Promise((resolve) =>
    setTimeout(resolve, SHUTDOWN_TIMEOUT_MS),
  );
  await Promise.race([sockets.stop(), timeout]);
  io.close(() => process.exit(0));
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
