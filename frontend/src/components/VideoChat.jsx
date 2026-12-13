import { useEffect, useRef, useState } from "react";
import Peer from "peerjs";
import { useSocket } from "../contexts/Socket";
import { VIDEO_CHAT_KEY } from "../utils/videoChatState";
import { useAuth } from "../contexts/Auth";
import {
  FaMicrophone,
  FaMicrophoneSlash,
  FaVideo,
  FaVideoSlash,
  FaExpand,
  FaCompress,
} from "react-icons/fa";
import { IoClose } from "react-icons/io5";
import "../styles/components/VideoChat.css";

// Store whether local PeerJS server was already checked
let localPeerJSServerChecked = false;
let localPeerJSServerAvailable = false;


const VideoChat = ({ sessionId, participants, onClose }) => {
  const { socket, connected } = useSocket();
  const { currentUser } = useAuth();
  const [peers, setPeers] = useState({});
  const [streams, setStreams] = useState({});
  // Latest peers for socket handlers, which are registered once per connection.
  const peersRef = useRef(peers);
  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(null);
  const [connecting, setConnecting] = useState(true);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const myStream = useRef(null);
  const myPeer = useRef(null);
  const myPeerId = useRef(null);
  const videoRefs = useRef({});
  const activeConnections = useRef(new Set());

  // Save video chat state to localStorage on mount
  useEffect(() => {
    if (sessionId && sessionId !== "new") {
      // Store active video chat session id in localStorage
      localStorage.setItem(VIDEO_CHAT_KEY, sessionId);

      // Clean up on unmount
      return () => {
        // Only remove if this is the current active session
        // This prevents a new session from removing the localStorage value
        // when the component is unmounting during navigation
        if (localStorage.getItem(VIDEO_CHAT_KEY) === sessionId) {
          // Don't remove when switching views - check the URL to determine
          // if we're still in the same session just different view
          const currentPath = window.location.pathname;
          const isStillInSession =
            currentPath.includes(`/session/${sessionId}`) ||
            currentPath.includes(`/whiteboard/${sessionId}`);

          if (!isStillInSession) {
            localStorage.removeItem(VIDEO_CHAT_KEY);
          }
        }
      };
    }
  }, [sessionId]);

  // Initialize peer connection
  useEffect(() => {
    if (!sessionId || !currentUser || !socket || !connected) return;

    // Copy the ref's value so the cleanup below clears this exact Set.
    const connections = activeConnections.current;
    let reconnectTimer = null;
    // Socket listeners added by initPeer, kept so the cleanup can remove
    // exactly these (socket.off(event) alone would remove everyone's).
    const socketHandlers = {};
    const listen = (event, handler) => {
      socketHandlers[event] = handler;
      socket.on(event, handler);
    };

    const initPeer = async () => {
      try {
        setConnecting(true);

        // Clean up any existing peer connection
        if (myPeer.current) {
          myPeer.current.destroy();
          // Clear active connections tracking
          activeConnections.current.clear();
        }

        // Configure PeerJS with reliable options
        const peerOptions = {
          debug: 1, // Reduce log level (0-3)
          config: {
            iceServers: [
              { urls: "stun:stun.l.google.com:19302" },
              { urls: "stun:stun1.l.google.com:19302" },
              { urls: "stun:stun2.l.google.com:19302" },
            ],
            sdpSemantics: "unified-plan",
          },
        };

        // Development only: use a local PeerJS server on :9000 if one is running.
        // (In production the browser would block this http:// request anyway.)
        if (import.meta.env.DEV && !localPeerJSServerChecked) {
          try {
            await fetch("http://localhost:9000", {
              signal: AbortSignal.timeout(1000),
            });
            localPeerJSServerAvailable = true;
            console.log("Local PeerJS server available");
          } catch (e) {
            localPeerJSServerAvailable = false;
            console.log(
              "Local PeerJS server not available, using cloud server"
            );
          } finally {
            localPeerJSServerChecked = true;
          }
        }

        // Use local server if available, otherwise use cloud server
        if (localPeerJSServerAvailable) {
          peerOptions.host = "localhost";
          peerOptions.port = 9000;
          peerOptions.path = "/peerjs";
          peerOptions.secure = false;
        }

        // Create new peer with unique ID based on user ID and session
        const randomId = Math.random().toString(36).substring(2, 8);
        const peer = new Peer(
          `${currentUser.uid}-${sessionId}-${randomId}`,
          peerOptions
        );
        myPeer.current = peer;

        // Handle peer open event (successfully connected to signaling server)
        peer.on("open", (id) => {
          console.log("My peer ID is:", id);
          myPeerId.current = id;
          setConnecting(false);
          setError(null);

          // Notify other users about my peer ID
          socket.emit("peer-joined", {
            sessionId,
            peerId: id,
            userId: currentUser.uid,
          });

          // Request current participants to connect
          socket.emit("request-peer-connections", {
            sessionId,
            userId: currentUser.uid,
            peerId: id,
          });
        });

        // Handle peer connection errors
        peer.on("error", (err) => {
          console.error("PeerJS error:", err);

          // Handle specific error types
          if (err.type === "peer-unavailable") {
            // Peer unavailable, they may have left
          } else if (
            err.type === "network" ||
            err.type === "disconnected" ||
            err.type === "server-error"
          ) {
            setError(
              `Connection error: ${err.type}. Attempting to reconnect...`
            );

            // Clear any existing reconnect timers
            if (reconnectTimer) clearTimeout(reconnectTimer);

            // Set a reconnect timer with exponential backoff
            const backoffTime = Math.min(
              1000 * Math.pow(2, reconnectAttempt),
              30000
            );
            reconnectTimer = setTimeout(() => {
              setReconnectAttempt((prev) => prev + 1);
            }, backoffTime);
          } else {
            setError(`Connection error: ${err.type}`);
          }
        });

        // Setup media streams
        await setupMediaStream();

        // Handle incoming calls
        peer.on("call", async (call) => {
          // Extract userId from peer ID by taking only the first segment
          const callerId = call.peer.split("-")[0];

          // Check if we already have a connection with this user
          const peerKey = call.peer;
          if (activeConnections.current.has(callerId)) {
            return;
          }

          // Ensure we have a media stream before answering
          if (!myStream.current) {
            try {
              await setupMediaStream();
            } catch (err) {
              console.error("Failed to setup media for incoming call:", err);
            }
          }

          // Mark as connected to this user
          activeConnections.current.add(callerId);

          // Answer the call with our stream
          if (myStream.current) {
            call.answer(myStream.current);
          } else {
            call.answer(); // Answer with no stream
          }

          // Handle incoming stream
          call.on("stream", (remoteStream) => {
            // Only add the stream if we don't already have one for this user.
            // Checking inside the updater always sees the latest state.
            setStreams((prev) =>
              prev[callerId] ? prev : { ...prev, [callerId]: remoteStream }
            );
          });

          // Handle call close
          call.on("close", () => {
            // Remove from active connections
            activeConnections.current.delete(callerId);

            setStreams((prev) => {
              const newStreams = { ...prev };
              delete newStreams[callerId];
              return newStreams;
            });
          });

          // Save the call reference
          setPeers((prev) => ({ ...prev, [peerKey]: call }));
        });

        // Listen for peer events from socket
        listen("peer-joined", (data) => {
          if (data.userId !== currentUser.uid && data.sessionId === sessionId) {
            connectToPeer(data.peerId, data.userId);
          }
        });

        listen("request-peer-connections", (data) => {
          if (
            data.userId !== currentUser.uid &&
            data.sessionId === sessionId &&
            myPeer.current
          ) {
            connectToPeer(data.peerId, data.userId);
          }
        });

        // Clean up peers when users leave
        listen("peer-left", (data) => {
          if (data.sessionId === sessionId) {
            // Remove from active connections
            activeConnections.current.delete(data.userId);

            // Close any active peer connections to this user
            for (const [peerKey, call] of Object.entries(peersRef.current)) {
              if (peerKey.startsWith(data.userId + "-")) {
                call.close();
                setPeers((prev) => {
                  const newPeers = { ...prev };
                  delete newPeers[peerKey];
                  return newPeers;
                });
              }
            }

            // Remove streams
            setStreams((prev) => {
              const newStreams = { ...prev };
              delete newStreams[data.userId];
              return newStreams;
            });
          }
        });
      } catch (err) {
        console.error("Error initializing peer:", err);
        setError(`Setup error: ${err.message}`);
        setConnecting(false);
      }
    };

    const setupMediaStream = async () => {
      try {
        // Get local media stream
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        myStream.current = stream;
        setStreams((prev) => ({ ...prev, [currentUser.uid]: stream }));
        return true;
      } catch (mediaError) {
        console.error("Media access error:", mediaError);
        setError(`Could not access camera/microphone: ${mediaError.message}`);

        // Try fallback to just audio if video fails
        try {
          const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: true,
          });
          myStream.current = audioOnlyStream;
          setStreams((prev) => ({
            ...prev,
            [currentUser.uid]: audioOnlyStream,
          }));
          setIsVideoEnabled(false);
          return true;
        } catch (audioError) {
          console.error("Audio-only fallback failed:", audioError);
          setError("Could not access audio. Please check your permissions.");
          return false;
        }
      }
    };

    // Initialize peer when component mounts
    initPeer();

    // Reinitialize peer when reconnect attempt changes
    if (reconnectAttempt > 0) {
      console.log(`Reconnection attempt #${reconnectAttempt}`);
      initPeer();
    }

    return () => {
      // Clean up
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }

      if (myStream.current) {
        myStream.current.getTracks().forEach((track) => track.stop());
      }

      if (myPeer.current) {
        myPeer.current.destroy();
      }

      if (socket) {
        for (const [event, handler] of Object.entries(socketHandlers)) {
          socket.off(event, handler);
        }

        // Notify others that I'm leaving
        if (myPeerId.current) {
          socket.emit("peer-left", {
            sessionId,
            peerId: myPeerId.current,
            userId: currentUser.uid,
          });
        }
      }

      // Clear connection tracking
      connections.clear();
    };
  }, [sessionId, currentUser, socket, connected, reconnectAttempt]);

  // Connect to another peer
  const connectToPeer = (peerId, userId) => {
    if (!myPeer.current || !myStream.current) {
      return;
    }

    // Don't reconnect if already connected to this user
    if (activeConnections.current.has(userId)) {
      return;
    }

    try {
      // Mark as connected to this user
      activeConnections.current.add(userId);

      const call = myPeer.current.call(peerId, myStream.current);

      call.on("stream", (remoteStream) => {
        // Only add the stream if we don't already have one for this user.
        setStreams((prev) =>
          prev[userId] ? prev : { ...prev, [userId]: remoteStream }
        );
      });

      call.on("error", (err) => {
        console.error("Call error:", err);
        // Remove from active connections on error
        activeConnections.current.delete(userId);
      });

      call.on("close", () => {
        activeConnections.current.delete(userId);

        setStreams((prev) => {
          const newStreams = { ...prev };
          delete newStreams[userId];
          return newStreams;
        });
      });

      setPeers((prev) => ({ ...prev, [peerId]: call }));
    } catch (err) {
      console.error("Error calling peer:", err);
      // Remove from active connections on error
      activeConnections.current.delete(userId);
    }
  };

  // Toggle audio
  const toggleAudio = () => {
    if (myStream.current) {
      const audioTracks = myStream.current.getAudioTracks();
      if (audioTracks.length > 0) {
        audioTracks.forEach((track) => {
          track.enabled = !isAudioEnabled;
        });
        setIsAudioEnabled(!isAudioEnabled);
      }
    }
  };

  // Toggle video
  const toggleVideo = () => {
    if (myStream.current) {
      const videoTracks = myStream.current.getVideoTracks();
      if (videoTracks.length > 0) {
        videoTracks.forEach((track) => {
          track.enabled = !isVideoEnabled;
        });
        setIsVideoEnabled(!isVideoEnabled);
      }
    }
  };

  // Toggle expanded view
  const toggleExpand = () => {
    setExpanded(!expanded);
  };

  // Handle video setup
  const handleVideoRef = (element, userId) => {
    if (element && streams[userId]) {
      // Only set srcObject if it has changed
      if (element.srcObject !== streams[userId]) {
        element.srcObject = streams[userId];
        // Use play() with promise handling to avoid errors
        element.play().catch((e) => {
          // Don't log AbortError as it's expected when components unmount
          if (e.name !== "AbortError") {
            console.error("Error playing video:", e);
          }
        });
      }
      videoRefs.current[userId] = element;
    }
  };

  // Find participant name by user ID
  const getParticipantName = (userId) => {
    const participant = participants.find((p) => p.id === userId);
    return participant?.name || "Unknown";
  };

  // Count participants
  const participantCount = Object.keys(streams).length;

  return (
    <div className={`video-chat-container ${expanded ? "expanded" : ""}`}>
      <div className="video-chat-header">
        <h3>
          Video Chat {participantCount > 0 ? `(${participantCount})` : ""}
        </h3>
        <div className="video-chat-controls">
          <button
            onClick={toggleExpand}
            className="control-button"
            title={expanded ? "Minimize" : "Expand"}
          >
            {expanded ? <FaCompress /> : <FaExpand />}
          </button>
          <button
            onClick={onClose}
            className="control-button close"
            title="Close"
          >
            <IoClose />
          </button>
        </div>
      </div>

      {error && (
        <div className="video-chat-error">
          <p>{error}</p>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      {connecting && (
        <div className="video-chat-connecting">
          <p>Connecting to peers...</p>
          <div className="connecting-spinner"></div>
        </div>
      )}

      <div className="videos-grid">
        {Object.entries(streams).length > 0 ? (
          Object.keys(streams).map((userId) => (
            <div
              key={userId}
              className={`video-item ${
                userId === currentUser.uid ? "my-video" : ""
              }`}
            >
              <video
                ref={(el) => handleVideoRef(el, userId)}
                muted={userId === currentUser.uid}
                autoPlay
                playsInline
              />
              <div className="video-chat-participant-info">
                <span className="video-chat-participant-name">
                  {getParticipantName(userId)}
                </span>
                {userId === currentUser.uid && (
                  <div className="media-indicators">
                    {!isAudioEnabled && (
                      <FaMicrophoneSlash className="media-off" />
                    )}
                    {!isVideoEnabled && <FaVideoSlash className="media-off" />}
                  </div>
                )}
              </div>
            </div>
          ))
        ) : connecting ? (
          <div className="empty-state">
            <p>Initializing video connection...</p>
          </div>
        ) : (
          <div className="no-streams">
            <p>No video streams available</p>
            <p className="subtext">
              You&apos;ll see participants here when they join
            </p>
            {reconnectAttempt > 0 && (
              <button
                onClick={() => setReconnectAttempt((prev) => prev + 1)}
                className="reconnect-button"
              >
                Retry Connection
              </button>
            )}
          </div>
        )}
      </div>

      <div className="video-controls">
        <button
          onClick={toggleAudio}
          className={`control-btn ${!isAudioEnabled ? "disabled" : ""}`}
          title={isAudioEnabled ? "Mute microphone" : "Unmute microphone"}
        >
          {isAudioEnabled ? <FaMicrophone /> : <FaMicrophoneSlash />}
        </button>
        <button
          onClick={toggleVideo}
          className={`control-btn ${!isVideoEnabled ? "disabled" : ""}`}
          title={isVideoEnabled ? "Turn off camera" : "Turn on camera"}
        >
          {isVideoEnabled ? <FaVideo /> : <FaVideoSlash />}
        </button>
      </div>
    </div>
  );
};

export default VideoChat;

