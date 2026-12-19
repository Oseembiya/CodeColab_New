import { Link } from "react-router-dom";
import { FaSave, FaCog, FaPencilAlt } from "react-icons/fa";

const SessionHeader = ({
  isFullscreen,
  sessionId,
  currentSession,
  connected,
  handleExitCollaboration,
  handleSave,
  setShowSettings,
  showSettings,
}) => {
  // Get the title to display
  const getDisplayTitle = () => {
    // Check if currentSession exists and has a name/title property
    let sessionTitle = "Session: " + sessionId.substring(0, 8);

    if (currentSession) {
      const displayName = currentSession.name || currentSession.title;

      if (displayName) {
        if (displayName.startsWith("@")) {
          sessionTitle = displayName;
        } else {
          sessionTitle = `Session: ${displayName}`;
        }
      }
    }

    return sessionTitle;
  };

  return (
    <div className={`session-header ${isFullscreen ? "hidden" : ""}`}>
      <div className="header-left">
        <h1>{getDisplayTitle()}</h1>
        <div className="connection-status">
          <span
            className={`status-indicator ${connected ? "connected" : "disconnected"}`}
          ></span>
          {connected ? "Connected" : "Disconnected"}
        </div>
      </div>

      <div className="header-right">
        <button
          className="exit-collab-button"
          onClick={handleExitCollaboration}
          title="Exit collaboration and work in standalone mode"
        >
          Exit Collaboration
        </button>
        <Link to={`/whiteboard/${sessionId}`} className="whiteboard-link">
          <FaPencilAlt /> Whiteboard
        </Link>
        <button className="save-button" onClick={handleSave}>
          <FaSave /> Save
        </button>
        <button
          className="icon-button"
          onClick={() => setShowSettings(!showSettings)}
        >
          <FaCog />
        </button>
      </div>
    </div>
  );
};

export default SessionHeader;
