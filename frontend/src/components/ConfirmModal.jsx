import { FaExclamationTriangle } from "react-icons/fa";

// A yes/no dialog for actions that affect other people (ending a session,
// abandoning a challenge). Clicking outside the dialog counts as "cancel".
const ConfirmModal = ({
  title = "Confirm Action",
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}) => {
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>
          <FaExclamationTriangle style={{ color: "#ff5252" }} /> {title}
        </h2>
        <p>{message}</p>
        <div className="modal-actions">
          <button className="cancel-button" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="submit-button"
            style={{ backgroundColor: "#ff5252" }}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
