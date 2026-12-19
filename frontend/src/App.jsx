import { useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { SessionProvider } from "./contexts/Session";
import { SocketProvider } from "./contexts/Socket";
import { UserMetricsProvider } from "./contexts/UserMetrics";
import { useAuth } from "./contexts/Auth";
import { Toaster } from "react-hot-toast";
import Sidebar from "./components/layout/Sidebar";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import ResetPassword from "./pages/ResetPassword";
import Demo from "./pages/Demo";
import Profile from "./pages/Profile";
import Session from "./pages/Session";
import Whiteboard from "./pages/Whiteboard";
import StandaloneEditor from "./pages/StandaloneEditor";
import StandaloneWhiteboard from "./pages/StandaloneWhiteboard";
import LiveSessions from "./pages/LiveSessions";

// Protected route component
const ProtectedRoute = ({ children }) => {
  const { currentUser } = useAuth();

  if (!currentUser) {
    return <Navigate to="/auth" replace />;
  }
  return children;
};

// The opposite: pages that only make sense signed out
const GuestRoute = ({ children }) => {
  const { currentUser } = useAuth();

  if (currentUser) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

// Define protected routes configuration
const protectedRoutes = [
  { path: "/dashboard", element: <Dashboard /> },
  { path: "/profile", element: <Profile /> },
  { path: "/sessions", element: <LiveSessions /> },
  { path: "/session/:sessionId", element: <Session /> },
  { path: "/whiteboard/:sessionId", element: <Whiteboard /> },
];

// Define public routes (no authentication required)
const publicRoutes = [
  { path: "/standalone-editor", element: <StandaloneEditor /> },
  { path: "/standalone-whiteboard", element: <StandaloneWhiteboard /> },
];

// Old addresses, kept so bookmarks still work
const legacyRedirects = [
  { from: "/session/new", to: "/standalone-editor" },
  { from: "/whiteboard/new", to: "/standalone-whiteboard" },
];

function App() {
  const [isSidebarFolded, setIsSidebarFolded] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const { currentUser } = useAuth();

  // Function to update sidebar folded state
  const handleSidebarFold = (folded) => {
    setIsSidebarFolded(folded);
  };

  // Function to update sidebar open state
  const handleSidebarOpen = (open) => {
    setIsSidebarOpen(open);
  };

  return (
    <div
      className={`app-container ${isSidebarFolded ? "sidebar-folded" : ""} ${
        !isSidebarOpen ? "sidebar-closed" : ""
      } ${!currentUser ? "auth-only" : ""}`}
    >
      {/* Toast notifications */}
      <Toaster position="top-right" />

      <SocketProvider>
        <UserMetricsProvider>
          <SessionProvider>
            {/* Only show sidebar for authenticated users */}
            {currentUser && (
              <Sidebar
                onFoldChange={handleSidebarFold}
                onOpenChange={handleSidebarOpen}
              />
            )}

            <div className="main-content">
              <Routes>
                {/* Auth route - combines login and register */}
                <Route
                  path="/auth"
                  element={
                    <GuestRoute>
                      <Login />
                    </GuestRoute>
                  }
                />
                <Route
                  path="/reset-password"
                  element={
                    <GuestRoute>
                      <ResetPassword />
                    </GuestRoute>
                  }
                />

                {/* Root path redirect to dashboard */}
                <Route
                  path="/"
                  element={
                    currentUser ? (
                      <Navigate to="/dashboard" replace />
                    ) : (
                      <Navigate to="/auth" replace />
                    )
                  }
                />

                {/* Protected routes */}
                {protectedRoutes.map(({ path, element }) => (
                  <Route
                    key={path}
                    path={path}
                    element={<ProtectedRoute>{element}</ProtectedRoute>}
                  />
                ))}

                {/* Public routes (no auth required) */}
                {publicRoutes.map(({ path, element }) => (
                  <Route key={path} path={path} element={element} />
                ))}

                {/* Legacy redirects */}
                {legacyRedirects.map(({ from, to }) => (
                  <Route
                    key={from}
                    path={from}
                    element={<Navigate to={to} replace />}
                  />
                ))}

                {/* Demo route */}
                <Route path="/demo" element={<Demo />} />
              </Routes>
            </div>
          </SessionProvider>
        </UserMetricsProvider>
      </SocketProvider>
    </div>
  );
}

export default App;
