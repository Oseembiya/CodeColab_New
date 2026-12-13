import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
} from "react";
import { useAuth } from "./Auth";
import { useSocket } from "./Socket";
import { apiClient, publicApiClient } from "../utils/api";

const SessionContext = createContext();

export const useSession = () => {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return context;
};

export const SessionProvider = ({ children }) => {
  const [sessions, setSessions] = useState([]); // User's personal sessions
  const [publicSessions, setPublicSessions] = useState([]); // Public sessions, active and ended
  const [currentSession, setCurrentSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [publicSessionsLoading, setPublicSessionsLoading] = useState(true);
  // Add session code state to store code content between view switches
  const [sessionCodeState, setSessionCodeState] = useState({});
  const { currentUser } = useAuth();
  const { socket } = useSocket();

  // Keep a session's code in memory (survives switching to the whiteboard).
  // useCallback: it only uses the state setter, so it never needs to change,
  // which lets socket listeners depend on it without re-subscribing.
  const updateSessionCode = useCallback(
    (sessionId, code, language = "javascript") => {
      if (!sessionId || sessionId === "new") return;

      setSessionCodeState((prevState) => ({
        ...prevState,
        [sessionId]: {
          code,
          language,
          lastUpdated: new Date(),
        },
      }));
    },
    []
  );

  // Code kept from earlier in this tab, or null if there is none. Returning
  // null (not a placeholder) lets callers fall back to the code saved in the
  // database.
  const getSessionCode = (sessionId) =>
    (sessionId && sessionCodeState[sessionId]) || null;

  // Show a session as ended in both lists (so its card says "Completed").
  const markSessionEnded = useCallback((sessionId) => {
    const markEnded = (list) =>
      list.map((s) =>
        s.id === sessionId ? { ...s, status: "ended" } : s
      );
    setSessions(markEnded);
    setPublicSessions(markEnded);
  }, []);

  // Live card updates: the server announces ended sessions (public ones to
  // everyone, private ones only to their participants).
  useEffect(() => {
    if (!socket) return;
    const handleStatusChanged = ({ sessionId, status }) => {
      if (status === "ended") markSessionEnded(sessionId);
    };
    socket.on("session-status-changed", handleStatusChanged);
    return () => socket.off("session-status-changed", handleStatusChanged);
  }, [socket, markSessionEnded]);

  // Fetch user's sessions
  useEffect(() => {
    const fetchSessions = async () => {
      if (!currentUser) {
        setSessions([]);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const response = await apiClient.get("/api/sessions");

        if (response.data.status === "success") {
          setSessions(response.data.data);
        }
      } catch (error) {
        console.error("Error fetching sessions:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchSessions();
  }, [currentUser]);

  // Fetch public sessions for the Live Sessions page (private ones are joined by code)
  useEffect(() => {
    const fetchAllSessions = async () => {
      try {
        setPublicSessionsLoading(true);
        const response = await publicApiClient.get("/api/sessions/public");

        if (response.data.status === "success") {
          setPublicSessions(response.data.data);
        } else {
          console.error("Server returned error status:", response.data);
        }
      } catch (error) {
        console.error("Error fetching all sessions:", error);
        if (error.response) {
          console.error("Response status:", error.response.status);
          console.error("Response data:", error.response.data);
        } else if (error.request) {
          console.error("No response received:", error.request);
        } else {
          console.error("Error details:", error.message);
        }
      } finally {
        setPublicSessionsLoading(false);
      }
    };

    fetchAllSessions();

    // Set up an interval to refresh sessions periodically
    const intervalId = setInterval(fetchAllSessions, 30000); // every 30 seconds

    return () => clearInterval(intervalId);
  }, []);

  // Create a new session
  const createSession = async (sessionData) => {
    if (!currentUser) {
      throw new Error("You must be logged in to create a session");
    }

    try {
      const response = await apiClient.post("/api/sessions", {
        title: sessionData.title,
        language: sessionData.language,
        description: sessionData.description,
        isPublic: sessionData.isPublic,
        status: sessionData.status || "active",
      });

      if (response.data.status === "success") {
        // Add the new session to the sessions list
        setSessions((prevSessions) => [...prevSessions, response.data.data]);

        // Add to all sessions list too
        setPublicSessions((prevSessions) => [
          ...prevSessions,
          response.data.data,
        ]);

        return response.data.data.id;
      }
    } catch (error) {
      console.error("Error creating session:", error);
      throw error;
    }
  };

  // Join an existing session. `code` is only needed to join a private
  // session you are not in yet.
  const joinSession = async (sessionId, code) => {
    // If sessionId is 'new', this is standalone mode - we don't create or join any session
    if (sessionId === "new") {
      // We don't need to create or track a standalone session
      // In standalone mode, the components manage their state locally
      return null;
    }

    if (!currentUser) {
      throw new Error("You must be logged in to join a session");
    }

    try {
      const response = await apiClient.post(
        `/api/sessions/${sessionId}/join`,
        code ? { code } : {}
      );

      if (response.data.status === "success") {
        // Set current session
        setCurrentSession(response.data.data);

        // Add session to user's sessions if not already there.
        // (The server counts the "collaborations" stat when someone joins.)
        if (!sessions.some((session) => session.id === sessionId)) {
          setSessions((prevSessions) => [...prevSessions, response.data.data]);
        }

        return response.data.data;
      }
    } catch (error) {
      console.error("Error joining session:", error);
      throw error;
    }
  };

  // Leave the current session
  const leaveSession = async (clearChallenges = true) => {
    // Only update state if there is a current session to leave
    if (currentSession) {
      const sessionId = currentSession.id;
      setCurrentSession(null);

      // Optionally clear challenges from localStorage
      if (clearChallenges) {
        try {
          // Remove any stored challenges for this session
          localStorage.removeItem(`challenge_${sessionId}`);
          localStorage.removeItem(`challenge_code_${sessionId}`);
        } catch (error) {
          console.error("Error clearing challenge data:", error);
        }
      }
    }
  };

  // Refresh the sessions list (useful for manual refresh)
  const refreshSessions = async () => {
    if (!currentUser) return;

    setLoading(true);
    try {
      const response = await apiClient.get("/api/sessions");

      if (response.data.status === "success") {
        setSessions(response.data.data);
      }
    } catch (error) {
      console.error("Error refreshing sessions:", error);
    } finally {
      setLoading(false);
    }
  };

  // Refresh all sessions
  const refreshAllSessions = async () => {
    setPublicSessionsLoading(true);
    try {
      const response = await publicApiClient.get("/api/sessions/public");

      if (response.data.status === "success") {
        setPublicSessions(response.data.data);
      }
    } catch (error) {
      console.error("Error refreshing all sessions:", error);
    } finally {
      setPublicSessionsLoading(false);
    }
  };

  // Check if we're in standalone mode
  const isStandaloneMode = (sessionId) => {
    return sessionId === "new";
  };

  // Check if the current user is the session owner
  const isSessionOwner = (sessionId) => {
    if (!currentUser || !sessionId || sessionId === "new") return false;

    // The session we are in has the full data; otherwise use the list.
    const session =
      currentSession?.id === sessionId
        ? currentSession
        : sessions.find((s) => s.id === sessionId);
    return session?.createdBy === currentUser.uid;
  };

  // End a session (mark as inactive)
  const endSession = async (sessionId) => {
    if (!currentUser || !sessionId || sessionId === "new") return false;

    try {
      const response = await apiClient.post(
        `/api/sessions/${sessionId}/end`,
        {}
      );

      if (response.data.status === "success") {
        markSessionEnded(sessionId);
        return true;
      }
      return false;
    } catch (error) {
      console.error("Error ending session:", error);
      return false;
    }
  };

  // "Exit Collaboration" (editor and whiteboard). The owner ends the session
  // for everyone first; if that fails nothing else happens, so the owner can
  // try again. Returns { left, isOwner } so the page knows where to go.
  const exitCollaboration = async (sessionId) => {
    const isOwner = isSessionOwner(sessionId);
    if (isOwner && !(await endSession(sessionId))) {
      return { left: false, isOwner };
    }

    socket?.emit("leave-session", { sessionId });
    // An ended session's challenge data is no longer needed; a participant
    // who only steps out keeps theirs.
    leaveSession(isOwner);
    return { left: true, isOwner };
  };

  const value = {
    sessions,
    publicSessions, // public sessions (active and ended), for Live Sessions
    currentSession,
    loading,
    allSessionsLoading: publicSessionsLoading, // Renamed for clarity
    createSession,
    joinSession,
    leaveSession,
    refreshSessions,
    refreshAllSessions,
    isStandaloneMode,
    isSessionOwner,
    endSession,
    exitCollaboration,
    // Add the new code state functions
    updateSessionCode,
    getSessionCode,
    sessionCodeState,
  };

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
};

export default SessionContext;
