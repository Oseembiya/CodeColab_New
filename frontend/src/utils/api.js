// Shared HTTP clients for talking to the CodeColab backend.
//
// Use these instead of calling axios/fetch directly, so that the backend URL
// and the auth header are decided in one place.
//
//   import { apiClient, publicApiClient } from "../utils/api";
//   const res = await apiClient.get("/api/sessions");
import axios from "axios";
import { auth } from "../services/firebase";

// Backend origin (no trailing /api: callers pass the full path, e.g. "/api/sessions").
// VITE_API_URL comes from .env.development (npm run dev) or .env.production
// (npm run build); the fallbacks only apply if the variable is missing.
export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? "http://localhost:3001"
    : "https://codecolab-852p.onrender.com");

// For endpoints that need no login, e.g. GET /api/sessions/public.
export const publicApiClient = axios.create({ baseURL: API_BASE_URL });

// For endpoints protected by the backend's authenticateUser middleware.
export const apiClient = axios.create({ baseURL: API_BASE_URL });

// Before every request, attach the signed-in user's Firebase ID token.
// getIdToken() returns a cached token and refreshes it when it has expired
// (tokens last 1 hour), so callers never handle tokens themselves.
apiClient.interceptors.request.use(async (config) => {
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default apiClient;
