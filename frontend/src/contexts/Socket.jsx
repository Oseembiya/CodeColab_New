import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  useRef,
} from "react";
import { io } from "socket.io-client";
import { useAuth } from "./Auth";
import { auth } from "../services/firebase";
import { API_BASE_URL } from "../utils/api";

const SocketContext = createContext();

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error("useSocket must be used within a SocketProvider");
  }
  return context;
};

// Sends the signed-in user's Firebase ID token in the connection handshake.
// Socket.IO calls this on every (re)connect, so an expired token (they last
// one hour) is refreshed automatically. Anonymous sockets send no token.
const sendAuthToken = async (callback) => {
  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
    callback({ token });
  } catch (error) {
    console.warn("Could not get auth token for socket:", error);
    callback({ token: null });
  }
};

export const SocketProvider = ({ children }) => {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? null;

  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const authenticatedRef = useRef(false);

  // One connection per signed-in identity. The server verifies who we are
  // once, during the handshake, so signing in or out opens a new connection.
  useEffect(() => {
    const socketInstance = io(API_BASE_URL, {
      auth: sendAuthToken,
      // Long-polling only: avoids WebSocket problems on the hosting platform.
      transports: ["polling"],
      upgrade: false,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 20000,
      withCredentials: true,
    });

    const handleConnect = () => {
      setConnected(true);
      authenticatedRef.current = false;
    };
    const handleDisconnect = () => setConnected(false);
    const handleConnectError = (error) => {
      setConnected(false);
      console.warn("Socket connection failed:", error.message);
    };
    const handleJoinedSession = () => {
      authenticatedRef.current = true;
    };
    // Errors the server reports about an event we sent (e.g. "not a participant").
    const handleServerError = (data) => {
      console.warn("Socket server error:", data?.message);
    };

    socketInstance.on("connect", handleConnect);
    socketInstance.on("disconnect", handleDisconnect);
    socketInstance.on("connect_error", handleConnectError);
    socketInstance.on("joined-session", handleJoinedSession);
    socketInstance.on("error", handleServerError);

    setSocket(socketInstance);

    return () => {
      socketInstance.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [uid]);

  // These helpers are wrapped in useCallback so they keep the same identity
  // between renders. Components list them in effect dependencies; a new
  // function on every render would make those effects re-run every time.

  // Join a session's room and register presence. Safe to call more than once:
  // the server ignores repeat joins from the same connection.
  const authenticate = useCallback(
    (data) => {
      if (!socket || !connected) return;
      socket.emit("authenticate", data);
    },
    [socket, connected],
  );

  const isAuthenticated = useCallback(() => authenticatedRef.current, []);

  const requestUsersList = useCallback(
    (sessionId) => {
      if (!socket || !connected) return false;
      socket.emit("get-users", { sessionId });
      return true;
    },
    [socket, connected],
  );

  // Ask the server which socket a user is connected on (or null).
  const findUserSocketId = useCallback(
    (userId) => {
      if (!socket) return null;
      return new Promise((resolve) => {
        socket.emit("find-user-socket", { userId }, (response) => {
          resolve(response?.socketId || null);
        });
      });
    },
    [socket],
  );

  const value = {
    socket,
    connected,
    authenticate,
    requestUsersList,
    isAuthenticated,
    authenticatedRef,
    findUserSocketId,
  };

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
};
