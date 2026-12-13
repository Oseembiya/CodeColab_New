// Remembers (in localStorage) which session had its video chat open, so the
// chat re-opens after a page refresh. Kept out of VideoChat.jsx so that file
// only exports a component (required for Vite hot reload to work).
export const VIDEO_CHAT_KEY = "codecolab_video_chat_active";

export const isVideoChatActive = (sessionId) =>
  localStorage.getItem(VIDEO_CHAT_KEY) === sessionId;

export const setVideoChatActive = (sessionId) => {
  if (sessionId && sessionId !== "new") {
    localStorage.setItem(VIDEO_CHAT_KEY, sessionId);
    return true;
  }
  return false;
};
