import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FaEnvelope } from "react-icons/fa";
import { useAuth } from "../contexts/Auth";
import "../styles/pages/Login.css";

// "Forgot password?": asks for an email address and has Firebase send a reset
// link to it. The new password is chosen on Firebase's own page, which the
// link in the email opens.
const ResetPassword = () => {
  const { resetPassword, clearMessages, error, success, isLoading } = useAuth();
  // The login page passes on the address that was already typed there.
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || "");

  // Don't show messages left over from the login page
  useEffect(() => {
    clearMessages();
  }, [clearMessages]);

  const handleSubmit = (e) => {
    e.preventDefault();
    resetPassword(email.trim());
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="welcome-banner">
          <h1>Reset password</h1>
          <p>We will email you a link to choose a new one</p>
        </div>
        <div className="auth-card">
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
          {success && (
            <div className="success-message" role="status">
              {success}
            </div>
          )}
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="resetEmail">Email</label>
              <input
                type="email"
                id="resetEmail"
                name="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                placeholder="Your email"
              />
              <span className="input-icon">
                <FaEnvelope />
              </span>
            </div>

            <button type="submit" className="auth-button" disabled={isLoading}>
              {isLoading ? "Sending..." : "Send reset link"}
            </button>
            <Link to="/auth" className="back-to-login">
              Back to sign in
            </Link>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
