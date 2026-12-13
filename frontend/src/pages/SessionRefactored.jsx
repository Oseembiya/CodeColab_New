import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useSession } from "../contexts/Session";
import { useSocket } from "../contexts/Socket";
import { useAuth } from "../contexts/Auth";
import ParticipantsList from "../components/ParticipantsList";
import {
  SessionHeader,
  EditorToolbar,
  EditorTools,
  CodeEditor,
  OutputPanel,
  ChallengeModal,
  ChallengeDetailsModal,
  SettingsPanel,
} from "../components/Session";
import ConfirmModal from "../components/ConfirmModal";
import "../styles/pages/Session.css";
import { toast } from "react-hot-toast";
import { API_BASE_URL } from "../utils/api";
import VideoChat from "../components/VideoChat";
import {
  isVideoChatActive,
  setVideoChatActive,
} from "../utils/videoChatState";

// Pre-defined coding challenges (static data, so it lives outside the component)
const predefinedChallenges = [
  {
    id: "1",
    title: "Reverse a String",
    description:
      "Write a function that reverses a string without using the built-in reverse() method.\n\nExample:\nInput: 'hello'\nOutput: 'olleh'",
    difficulty: "Easy",
    starterCode: "function reverseString(str) {\n  // Your code here\n  \n}",
  },
  {
    id: "2",
    title: "Find the Missing Number",
    description:
      "Given an array containing n distinct numbers taken from 0, 1, 2, ..., n, find the one that is missing from the array.\n\nExample:\nInput: [3,0,1]\nOutput: 2",
    difficulty: "Medium",
    starterCode:
      "function findMissingNumber(nums) {\n  // Your code here\n  \n}",
  },
  {
    id: "3",
    title: "Palindrome Check",
    description:
      "Write a function to check if a given string is a palindrome (reads the same forward and backward), ignoring case and non-alphanumeric characters.\n\nExample:\nInput: 'A man, a plan, a canal: Panama'\nOutput: true",
    difficulty: "Easy",
    starterCode: "function isPalindrome(str) {\n  // Your code here\n  \n}",
  },
  {
    id: "4",
    title: "Maximum Subarray Sum",
    description:
      "Find the contiguous subarray within an array of integers that has the largest sum.\n\nExample:\nInput: [-2,1,-3,4,-1,2,1,-5,4]\nOutput: 6 (subarray [4,-1,2,1])",
    difficulty: "Hard",
    starterCode: "function maxSubArray(nums) {\n  // Your code here\n  \n}",
  },
  {
    id: "5",
    title: "FizzBuzz",
    description:
      "Write a function that outputs an array from 1 to n where:\n- For multiples of 3, add 'Fizz' to the array\n- For multiples of 5, add 'Buzz' to the array\n- For multiples of both 3 and 5, add 'FizzBuzz'\n- Otherwise, add the number\n\nExample:\nInput: 15\nOutput: [1, 2, 'Fizz', 4, 'Buzz', 'Fizz', 7, 8, 'Fizz', 'Buzz', 11, 'Fizz', 13, 14, 'FizzBuzz']",
    difficulty: "Easy",
    starterCode: "function fizzBuzz(n) {\n  // Your code here\n  \n}",
  },
];

const DEFAULT_CODE = "// Start coding here\n\n";

// The local user as a participant entry, shown until the server's list arrives.
const selfParticipant = (user) => ({
  id: user?.uid || "local-user",
  name: user?.displayName || "You",
  isActive: true,
  audioEnabled: true,
  videoEnabled: true,
});

// Main Session Component
const SessionRefactored = () => {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const {
    currentSession,
    joinSession,
    leaveSession,
    updateSessionCode,
    getSessionCode,
    exitCollaboration,
    isSessionOwner,
  } = useSession();
  const { socket, connected, authenticate } = useSocket();

  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const isUnmountingRef = useRef(false);
  const sessionInitializedRef = useRef(null); // session id already initialised

  const [code, setCode] = useState("// Start coding here\n\n");
  const [language, setLanguage] = useState("javascript");
  // Latest language for socket listeners, which are registered once and would
  // otherwise keep seeing the language from when they were registered.
  const languageRef = useRef(language);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  const [theme, setTheme] = useState("vs-dark");
  const [output, setOutput] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [showEditorTools, setShowEditorTools] = useState(false);
  const [outputHeight, setOutputHeight] = useState(200);
  const [isOutputMinimized, setIsOutputMinimized] = useState(false);
  const [isOutputMaximized, setIsOutputMaximized] = useState(false);
  const [participants, setParticipants] = useState([]);
  const outputDragRef = useRef(null);
  const startDragYRef = useRef(null);
  const startHeightRef = useRef(null);

  // Challenge feature
  const [showChallengeDetailsModal, setShowChallengeDetailsModal] =
    useState(false);
  const [challenges, setAvailableChallenges] = useState([]);
  const [showChallengeModal, setShowChallengeModal] = useState(false);
  const [currentChallenge, setCurrentChallenge] = useState(null);
  const [showConfirmCloseModal, setShowConfirmCloseModal] = useState(false);
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);

  // Video chat feature
  const [showVideoChat, setShowVideoChat] = useState(false);

  // Check for active video chat on mount and when sessionId changes
  useEffect(() => {
    if (sessionId && sessionId !== "new") {
      // Check if video chat is active for this session
      setShowVideoChat(isVideoChatActive(sessionId));
    }
  }, [sessionId]);


  // The session id joined over REST. The socket room is joined only after
  // that, because the server lets only participants (in the database) in.
  const [joinedSessionId, setJoinedSessionId] = useState(null);

  // 1) Join the session over REST and load its code, once per session id.
  //    The effect may re-run when a context function changes identity; the
  //    sessionInitializedRef guard makes those re-runs do nothing.
  useEffect(() => {
    isUnmountingRef.current = false;

    const initSession = async () => {
      if (!sessionId || sessionInitializedRef.current === sessionId) return;
      sessionInitializedRef.current = sessionId;

      // Challenge code may already have been loaded from localStorage
      const alreadyLoadedCode =
        sessionStorage.getItem(`code_loaded_${sessionId}`) === "true";

      if (sessionId === "new") {
        // Standalone mode: no session to join
        if (!alreadyLoadedCode) {
          setCode(DEFAULT_CODE);
          setLanguage("javascript");
        }
        setParticipants([selfParticipant(currentUser)]);
        return;
      }

      try {
        const sessionData = await joinSession(sessionId);
        // Code kept in this tab (e.g. before opening the whiteboard) is newer
        // than the database copy, which is saved a couple of seconds late.
        const existingCode = getSessionCode(sessionId);

        if (alreadyLoadedCode) {
          if (sessionData) setLanguage(sessionData.language || "javascript");
        } else if (existingCode) {
          setCode(existingCode.code);
          setLanguage(existingCode.language || "javascript");
        } else if (sessionData) {
          setCode(sessionData.code || DEFAULT_CODE);
          setLanguage(sessionData.language || "javascript");
        }

        if (!isUnmountingRef.current) setJoinedSessionId(sessionId);
      } catch (error) {
        console.error("Failed to join session:", error);
        sessionInitializedRef.current = null;
        if (!isUnmountingRef.current) {
          // e.g. 403 private session without its code, 410 session ended
          toast.error(
            error.response?.data?.message || "Could not join this session"
          );
          navigate("/sessions");
        }
      }
    };

    initSession();

    return () => {
      isUnmountingRef.current = true;
    };
  }, [sessionId, currentUser, joinSession, getSessionCode, navigate]);

  // 2) Join the session's socket room. Re-runs after a reconnect (connected
  //    goes false -> true) because the server forgets rooms on disconnect.
  useEffect(() => {
    if (!socket || !connected || !currentUser) return;
    if (!sessionId || sessionId === "new" || joinedSessionId !== sessionId) {
      return;
    }

    // Show at least ourselves until the server sends the real list.
    setParticipants((prev) =>
      prev.length ? prev : [selfParticipant(currentUser)]
    );
    authenticate({
      sessionId,
      user: {
        displayName: currentUser.displayName || "Anonymous",
        photoURL: currentUser.photoURL,
      },
    });
  }, [socket, connected, currentUser, sessionId, joinedSessionId, authenticate]);

  // 3) Live updates from the room. The handlers are named so the cleanup
  //    removes exactly these listeners: socket.off("event") on its own would
  //    also remove every other component's listener for that event.
  useEffect(() => {
    if (!socket || !sessionId || sessionId === "new") return;

    const handleCodeUpdate = (data) => {
      if (data.sessionId !== sessionId) return;

      // During a challenge, only accept that challenge's starter code.
      const canUpdateCode =
        !currentChallenge ||
        (data.fromChallenge && data.challengeId === currentChallenge.id);
      if (!canUpdateCode) return;

      setCode(data.content);
      updateSessionCode(sessionId, data.content, languageRef.current);
      if (data.fromChallenge && currentChallenge) {
        localStorage.setItem(`challenge_code_${sessionId}`, data.content);
      }
    };

    const handleUsersUpdate = (users) => {
      const me = currentUser ? selfParticipant(currentUser) : null;
      if (!Array.isArray(users) || users.length === 0) {
        if (me) setParticipants([me]);
        return;
      }
      const includesMe = !me || users.some((u) => u.id === me.id);
      setParticipants(includesMe ? users : [...users, me]);
    };

    socket.on("code-update", handleCodeUpdate);
    socket.on("users-update", handleUsersUpdate);
    return () => {
      socket.off("code-update", handleCodeUpdate);
      socket.off("users-update", handleUsersUpdate);
    };
  }, [socket, sessionId, currentUser, currentChallenge, updateSessionCode]);

  // "Exit Collaboration". For the owner this ends the session for everyone,
  // so ask first; a participant just leaves (and keeps coding standalone).
  const handleExitCollaboration = () => {
    if (isSessionOwner(sessionId)) setShowEndSessionModal(true);
    else leaveCollaboration();
  };

  const leaveCollaboration = async () => {
    setShowEndSessionModal(false);
    const { left, isOwner } = await exitCollaboration(sessionId);
    if (!left) {
      toast.error("Could not end the session. Please try again.");
      return;
    }

    isUnmountingRef.current = true;
    if (isOwner) {
      toast.success("Session ended");
      navigate("/sessions"); // where its card now shows "Completed"
    } else {
      navigate("/session/new");
    }
  };

  // Handle editor mounting
  const handleEditorDidMount = (editor) => {
    editorRef.current = editor;
  };

  // Handle code changes. (Lines-of-code stats are counted by the server
  // from the "code-change" events, so nothing to track here.)
  const handleCodeChange = (value) => {
    setCode(value);

    // If there's an active challenge, update the saved code
    if (currentChallenge) {
      localStorage.setItem(`challenge_code_${sessionId}`, value);
    }

    // Store code in session context to persist between view switches
    if (sessionId && sessionId !== "new") {
      updateSessionCode(sessionId, value, language);
    }

    // Only send updates in collaborative mode
    if (socket && connected && sessionId !== "new") {
      socket.emit("code-change", {
        sessionId,
        content: value,
      });
    }
  };

  // Handle language change
  const handleLanguageChange = (e) => {
    const newLanguage = e.target.value;
    setLanguage(newLanguage);

    // Update language in session context
    if (sessionId && sessionId !== "new") {
      updateSessionCode(sessionId, code, newLanguage);
    }

    // Only notify others in collaborative mode
    if (socket && connected && sessionId !== "new") {
      socket.emit("language-change", { sessionId, language: newLanguage });
    }
  };

  // Run code simulation
  const handleRunCode = async () => {
    setIsRunning(true);
    setOutput("Running code...");

    try {
      const apiUrl = `${API_BASE_URL}/api/code/execute`;

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code,
          language,
          stdin: "", // Could add input field in UI
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("API error:", response.status, errorText);
        setOutput(`Server Error (${response.status}):\n${errorText}`);
        throw new Error(`API error: ${response.status} - ${errorText}`);
      }

      const result = await response.json();

      if (result.status && result.status.id !== 3) {
        // Not Accepted
        setOutput(
          `Error: ${result.status.description}\n${result.stderr || ""}`
        );
      } else {
        setOutput(result.stdout || "Code executed successfully (no output)");
      }
    } catch (error) {
      console.error("Error running code:", error);
      setOutput(`Failed to execute code: ${error.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  // Handle save
  const handleSave = () => {
    // Simulate saving
    alert("Code saved successfully!");
  };

  // Handle fullscreen toggle
  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  // Handle escape key to exit fullscreen
  useEffect(() => {
    const handleEscPress = (event) => {
      if (event.key === "Escape" && isFullscreen) {
        setIsFullscreen(false);
      }
    };

    window.addEventListener("keydown", handleEscPress);

    return () => {
      window.removeEventListener("keydown", handleEscPress);
    };
  }, [isFullscreen]);

  // Focus editor when entering fullscreen
  useEffect(() => {
    if (isFullscreen && editorRef.current) {
      setTimeout(() => {
        editorRef.current.focus();
      }, 100);
    }
  }, [isFullscreen]);

  // Editor tools functions
  const handleFormatCode = () => {
    if (editorRef.current) {
      editorRef.current.getAction("editor.action.formatDocument").run();
    }
  };

  const handleUndo = () => {
    if (editorRef.current) {
      editorRef.current.trigger("keyboard", "undo", null);
    }
  };

  const handleRedo = () => {
    if (editorRef.current) {
      editorRef.current.trigger("keyboard", "redo", null);
    }
  };

  const handleCopy = () => {
    if (editorRef.current) {
      const selection = editorRef.current.getSelection();
      const selectedText = editorRef.current
        .getModel()
        .getValueInRange(selection);
      navigator.clipboard.writeText(selectedText);
    }
  };

  const handlePaste = async () => {
    try {
      await navigator.clipboard.readText();
      if (editorRef.current) {
        editorRef.current.trigger("keyboard", "paste", null);
      }
    } catch (err) {
      console.error("Failed to paste:", err);
    }
  };

  const handleFind = () => {
    if (editorRef.current) {
      editorRef.current.trigger("keyboard", "actions.find", null);
    }
  };

  const handleFontSizeChange = (delta) => {
    const newSize = Math.max(8, Math.min(30, fontSize + delta));
    setFontSize(newSize);
  };

  const handleToggleTheme = () => {
    setTheme(theme === "vs-dark" ? "vs" : "vs-dark");
  };

  const handleUploadCode = () => {
    fileInputRef.current.click();
  };

  const handleFileChange = (event) => {
    const file = event.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        setCode(e.target.result);
      };
      reader.readAsText(file);
    }
  };

  const handleDownloadCode = () => {
    const blob = new Blob([code], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `codecolab-${sessionId.substring(0, 8)}.${getFileExtension(
      language
    )}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getFileExtension = (lang) => {
    const extensions = {
      javascript: "js",
      typescript: "ts",
      python: "py",
      java: "java",
      csharp: "cs",
    };
    return extensions[lang] || "txt";
  };

  const handleClearEditor = () => {
    if (window.confirm("Are you sure you want to clear the editor?")) {
      setCode("// Start coding here\n\n");
    }
  };

  // Handle output panel resize
  const handleOutputDragStart = (e) => {
    e.preventDefault();
    startDragYRef.current = e.clientY;
    startHeightRef.current = outputHeight;
    document.addEventListener("mousemove", handleOutputDrag);
    document.addEventListener("mouseup", handleOutputDragEnd);
    document.body.style.cursor = "ns-resize";
    document.body.classList.add("resizing");
  };

  const handleOutputDrag = (e) => {
    if (startDragYRef.current === null) return;

    requestAnimationFrame(() => {
      const deltaY = startDragYRef.current - e.clientY;
      const newHeight = Math.max(
        50,
        Math.min(600, startHeightRef.current + deltaY)
      );
      setOutputHeight(newHeight);
    });
  };

  const handleOutputDragEnd = () => {
    startDragYRef.current = null;
    document.removeEventListener("mousemove", handleOutputDrag);
    document.removeEventListener("mouseup", handleOutputDragEnd);
    document.body.style.cursor = "";
    document.body.classList.remove("resizing");
  };

  const toggleOutputMinimize = () => {
    if (isOutputMaximized) {
      setIsOutputMaximized(false);
    } else {
      setIsOutputMinimized(!isOutputMinimized);
    }
  };

  const toggleOutputMaximize = () => {
    if (isOutputMinimized) {
      setIsOutputMinimized(false);
    } else {
      setIsOutputMaximized(!isOutputMaximized);
    }
  };

  const copyOutputToClipboard = () => {
    navigator.clipboard.writeText(output);
  };

  const clearOutput = () => {
    setOutput("");
  };

  // Determine editor height based on output state
  const getEditorContainerClass = () => {
    if (isOutputMinimized) return "editor-container output-minimized";
    if (isOutputMaximized) return "editor-container output-maximized";
    return "editor-container";
  };

  // Load challenge from localStorage on mount - load FIRST, before other initialization
  useEffect(() => {
    if (sessionId) {
      // Check if we have a saved challenge for this session
      const savedChallenge = localStorage.getItem(`challenge_${sessionId}`);
      if (savedChallenge) {
        try {
          const parsedChallenge = JSON.parse(savedChallenge);
          setCurrentChallenge(parsedChallenge);

          // Also load the saved code if available
          const savedCode = localStorage.getItem(`challenge_code_${sessionId}`);
          if (savedCode) {
            console.log("Loading saved challenge code from localStorage");
            setCode(savedCode);
            // Set a flag to prevent other initialization from overwriting this code
            sessionStorage.setItem(`code_loaded_${sessionId}`, "true");
          } else if (parsedChallenge.starterCode) {
            // Fallback to starter code if no saved code exists
            console.log("Loading challenge starter code");
            setCode(parsedChallenge.starterCode);
            // Set a flag to prevent other initialization from overwriting this code
            sessionStorage.setItem(`code_loaded_${sessionId}`, "true");
          }

          // Load challenges list if empty
          if (challenges.length === 0) {
            setAvailableChallenges(predefinedChallenges);
          }
        } catch (error) {
          console.error("Error loading saved challenge:", error);
          localStorage.removeItem(`challenge_${sessionId}`);
          localStorage.removeItem(`challenge_code_${sessionId}`);
        }
      }
    }
  }, [sessionId, challenges.length]);

  // Challenge feature functions
  const handleChallengeButtonClick = () => {
    // Set challenges to predefined list if not already set
    if (challenges.length === 0) {
      setAvailableChallenges(predefinedChallenges);
    }
    setShowChallengeModal(true);
  };

  const handleSelectChallenge = () => {
    if (!currentChallenge) return;

    // Close modal
    setShowChallengeModal(false);

    // Insert the starter code into the editor if available
    if (currentChallenge.starterCode && editorRef.current) {
      // Insert the challenge code template
      setCode(currentChallenge.starterCode);

      // Save both challenge and code to localStorage with session ID
      localStorage.setItem(
        `challenge_${sessionId}`,
        JSON.stringify(currentChallenge)
      );
      localStorage.setItem(
        `challenge_code_${sessionId}`,
        currentChallenge.starterCode
      );

      // Set the session storage flag to prevent other init code from overwriting
      sessionStorage.setItem(`code_loaded_${sessionId}`, "true");

      // If in collaborative mode, share with others
      if (socket && connected && sessionId !== "new") {
        // Send code update with challenge metadata
        socket.emit("code-change", {
          sessionId,
          content: currentChallenge.starterCode,
          fromChallenge: true,
          challengeId: currentChallenge.id,
        });

        // Also notify others about the challenge
        socket.emit("challenge-selected", {
          sessionId,
          challenge: currentChallenge,
        });
      }
    }
  };

  const handleCloseChallenge = () => {
    setShowConfirmCloseModal(true);
  };

  const confirmCloseChallenge = () => {
    if (!socket || !currentChallenge) return;

    socket.emit("challenge-closed", { sessionId, challenge: currentChallenge });
    localStorage.removeItem(`challenge_${sessionId}`);
    setCurrentChallenge(null);
    setShowConfirmCloseModal(false);
    setShowChallengeDetailsModal(false);

    toast.success("Challenge closed successfully");
  };

  const cancelCloseChallenge = () => {
    setShowConfirmCloseModal(false);
  };

  // Listen for session-wide events from other participants.
  // Handlers are named so that cleanup removes only *these* listeners:
  // socket.off("event") with no handler would remove everyone's listeners.
  useEffect(() => {
    if (!socket || sessionId === "new") return;

    const handleChallengeSelected = (data) => {
      if (data.sessionId !== sessionId) return;
      setCurrentChallenge(data.challenge);

      // If there's starter code, update the editor
      if (data.challenge.starterCode) {
        setCode(data.challenge.starterCode);

        // Save both challenge and code to localStorage
        localStorage.setItem(
          `challenge_${sessionId}`,
          JSON.stringify(data.challenge)
        );
        localStorage.setItem(
          `challenge_code_${sessionId}`,
          data.challenge.starterCode
        );
      }
    };

    const handleChallengeClosed = (data) => {
      if (data.sessionId !== sessionId) return;
      setCurrentChallenge(null);
      localStorage.removeItem(`challenge_${sessionId}`);
      localStorage.removeItem(`challenge_code_${sessionId}`);
      sessionStorage.removeItem(`code_loaded_${sessionId}`);
    };

    const handleLanguageChange = (data) => {
      if (data.sessionId === sessionId && data.language) {
        setLanguage(data.language);
      }
    };

    // The owner ended the session: leave it and go back to the session list.
    // (The owner handles their own exit in leaveCollaboration.)
    const handleSessionEnded = (data) => {
      if (data.sessionId !== sessionId) return;
      if (data.endedBy === currentUser?.uid) return;
      toast(data.message || "This session has ended");
      isUnmountingRef.current = true;
      leaveSession(false);
      navigate("/sessions");
    };

    socket.on("challenge-selected", handleChallengeSelected);
    socket.on("challenge-closed", handleChallengeClosed);
    socket.on("language-change", handleLanguageChange);
    socket.on("session-ended", handleSessionEnded);

    return () => {
      socket.off("challenge-selected", handleChallengeSelected);
      socket.off("challenge-closed", handleChallengeClosed);
      socket.off("language-change", handleLanguageChange);
      socket.off("session-ended", handleSessionEnded);
    };
  }, [socket, sessionId, leaveSession, navigate, currentUser]);

  const toggleVideoChat = () => {
    const newState = !showVideoChat;
    setShowVideoChat(newState);
    if (newState) {
      setVideoChatActive(sessionId);
    }
  };

  const handleCloseVideoChat = () => {
    setShowVideoChat(false);
  };

  return (
    <div className="session-container">
      {/* Session Header */}
      <SessionHeader
        isFullscreen={isFullscreen}
        sessionId={sessionId}
        currentSession={currentSession}
        connected={connected}
        handleExitCollaboration={handleExitCollaboration}
        handleSave={handleSave}
        setShowSettings={setShowSettings}
        showSettings={showSettings}
      />

      {/* Main content area */}
      <div
        className={`session-content ${
          isFullscreen ? "fullscreen-content" : ""
        } ${sessionId === "new" ? "standalone-mode" : ""}`}
      >
        {/* Sidebar with participants - only show in collaborative mode */}
        {sessionId !== "new" && (
          <div className={`session-sidebar ${isFullscreen ? "hidden" : ""}`}>
            <ParticipantsList
              participants={participants}
              currentUserId={currentUser?.uid}
            />
          </div>
        )}

        {/* Editor area - adjust width when in standalone mode */}
        <div
          className={`editor-area ${isFullscreen ? "fullscreen-editor" : ""} ${
            sessionId === "new" ? "standalone-mode" : ""
          }`}
        >
          {/* Editor toolbar */}
          <EditorToolbar
            language={language}
            handleLanguageChange={handleLanguageChange}
            showEditorTools={showEditorTools}
            setShowEditorTools={setShowEditorTools}
            currentChallenge={currentChallenge}
            setShowChallengeDetailsModal={setShowChallengeDetailsModal}
            sessionId={sessionId}
            handleChallengeButtonClick={handleChallengeButtonClick}
            handleRunCode={handleRunCode}
            isRunning={isRunning}
            isFullscreen={isFullscreen}
            toggleFullscreen={toggleFullscreen}
            onToggleVideoChat={toggleVideoChat}
          />

          {/* Editor tools bar */}
          {showEditorTools && (
            <EditorTools
              handleFormatCode={handleFormatCode}
              handleUndo={handleUndo}
              handleRedo={handleRedo}
              handleCopy={handleCopy}
              handlePaste={handlePaste}
              handleFind={handleFind}
              handleFontSizeChange={handleFontSizeChange}
              fontSize={fontSize}
              handleToggleTheme={handleToggleTheme}
              theme={theme}
              handleUploadCode={handleUploadCode}
              fileInputRef={fileInputRef}
              handleFileChange={handleFileChange}
              handleDownloadCode={handleDownloadCode}
              handleClearEditor={handleClearEditor}
            />
          )}

          {/* Editor and output container */}
          <div className="editor-output-container">
            {/* Code editor */}
            <div className={getEditorContainerClass()}>
              <CodeEditor
                language={language}
                theme={theme}
                code={code}
                handleCodeChange={handleCodeChange}
                handleEditorDidMount={handleEditorDidMount}
                fontSize={fontSize}
              />
            </div>

            {/* Output panel */}
            {output && (
              <OutputPanel
                output={output}
                isOutputMinimized={isOutputMinimized}
                isOutputMaximized={isOutputMaximized}
                outputHeight={outputHeight}
                handleOutputDragStart={handleOutputDragStart}
                outputDragRef={outputDragRef}
                copyOutputToClipboard={copyOutputToClipboard}
                clearOutput={clearOutput}
                toggleOutputMinimize={toggleOutputMinimize}
                toggleOutputMaximize={toggleOutputMaximize}
                setOutput={setOutput}
              />
            )}
          </div>
        </div>

        {/* Settings panel */}
        {showSettings && (
          <SettingsPanel
            setShowSettings={setShowSettings}
            theme={theme}
            setTheme={setTheme}
            fontSize={fontSize}
            setFontSize={setFontSize}
            handleFontSizeChange={handleFontSizeChange}
          />
        )}

        {/* Challenge modal */}
        {showChallengeModal && (
          <ChallengeModal
            setShowChallengeModal={setShowChallengeModal}
            handleSelectChallenge={handleSelectChallenge}
            currentChallenge={currentChallenge}
            challenges={challenges}
            setCurrentChallenge={setCurrentChallenge}
          />
        )}

        {/* Challenge details modal */}
        {showChallengeDetailsModal && currentChallenge && (
          <ChallengeDetailsModal
            currentChallenge={currentChallenge}
            setShowChallengeDetailsModal={setShowChallengeDetailsModal}
            handleCloseChallenge={handleCloseChallenge}
          />
        )}

        {/* Confirm Close Challenge Modal */}
        {showConfirmCloseModal && (
          <ConfirmModal
            message="Are you sure you want to abandon this challenge? Your progress will be lost and all participants will no longer see this challenge."
            confirmLabel="Yes, Abandon Challenge"
            onConfirm={confirmCloseChallenge}
            onCancel={cancelCloseChallenge}
          />
        )}

        {/* Owner leaving = ending the session for everyone */}
        {showEndSessionModal && (
          <ConfirmModal
            title="End Session"
            message="You own this session. Leaving will end it for everyone: all participants will be sent back to Live Sessions and it will show as Completed."
            confirmLabel="End Session"
            onConfirm={leaveCollaboration}
            onCancel={() => setShowEndSessionModal(false)}
          />
        )}

        {/* Video chat component */}
        {showVideoChat && sessionId !== "new" && (
          <div
            className={`video-chat-wrapper ${
              isFullscreen ? "fullscreen-minimized" : ""
            }`}
          >
            <VideoChat
              sessionId={sessionId}
              participants={participants}
              onClose={handleCloseVideoChat}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default SessionRefactored;
