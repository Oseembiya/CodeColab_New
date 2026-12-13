import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { useAuth } from "./Auth";
import { apiClient } from "../utils/api";

// The signed-in user's activity stats (sessions, collaborations, lines of
// code, hours). Read-only: the server counts them from what the user does,
// so the browser never sends numbers. Pages call refreshMetrics() when they
// open to show the latest values.

const EMPTY_METRICS = Object.freeze({
  totalSessions: 0,
  hoursSpent: 0,
  linesOfCode: 0,
  collaborations: 0,
});

const UserMetricsContext = createContext();

export const useUserMetrics = () => {
  const context = useContext(UserMetricsContext);
  if (!context) {
    throw new Error("UserMetrics must be used within a UserMetricsProvider");
  }
  return context;
};

export const UserMetricsProvider = ({ children }) => {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const { currentUser } = useAuth();
  const uid = currentUser?.uid ?? null;

  const refreshMetrics = useCallback(async () => {
    if (!uid) {
      setMetrics(null);
      setLoading(false);
      return;
    }

    try {
      const response = await apiClient.get("/api/metrics");
      if (response.data.status === "success") setMetrics(response.data.data);
    } catch (error) {
      console.error("Error fetching user metrics:", error);
      setMetrics((current) => current ?? EMPTY_METRICS);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  // Load when the user signs in (or changes).
  useEffect(() => {
    setLoading(true);
    refreshMetrics();
  }, [refreshMetrics]);

  const value = { metrics, loading, refreshMetrics };

  return (
    <UserMetricsContext.Provider value={value}>
      {children}
    </UserMetricsContext.Provider>
  );
};

export default UserMetricsContext;
