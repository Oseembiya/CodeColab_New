import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  fetchSignInMethodsForEmail,
} from "firebase/auth";
import { doc, setDoc, getDoc, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import {
  auth,
  db,
  storage,
  googleProvider,
  githubProvider,
} from "../services/firebase";

const AuthContext = createContext();

// Create the Firestore profile document the first time a user
// signs in with a social provider (Google, GitHub). Does nothing if the
// profile already exists, so it is safe to call on every login.
const ensureUserProfile = async (user) => {
  const userRef = doc(db, "users", user.uid);
  const userDoc = await getDoc(userRef);
  if (userDoc.exists()) return;

  await setDoc(userRef, {
    // GitHub users with a private email have user.email === null.
    displayName: user.displayName || user.email?.split("@")[0] || "User",
    email: user.email,
    photoURL: user.photoURL,
    bio: "",
    joinDate: serverTimestamp(),
    settings: { theme: "dark" },
  });
};

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Listen for auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  // Create new user with email/password
  const signup = async (displayName, email, password, photoFile, bio) => {
    try {
      setError("");
      setSuccess("");
      setIsLoading(true);

      // Create user in Firebase Auth
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        email,
        password,
      );
      const user = userCredential.user;

      // If photo was provided, upload to storage
      let photoURL = null;
      if (photoFile) {
        // Create storage reference
        const storageRef = ref(storage, `profile_images/${user.uid}`);

        // Upload file
        await uploadBytesResumable(storageRef, photoFile);

        // Get download URL
        photoURL = await getDownloadURL(storageRef);
      }

      // Update user profile in Auth. photoURL only when there is one: Firebase
      // expects a string, and the Auth emulator rejects null outright.
      await updateProfile(
        user,
        photoURL ? { displayName, photoURL } : { displayName },
      );

      // Create user document in Firestore
      await setDoc(doc(db, "users", user.uid), {
        displayName,
        email,
        photoURL,
        bio: bio || "",
        joinDate: serverTimestamp(),
        settings: {
          theme: "dark",
        },
      });

      setSuccess("Account created successfully! logging you in.");
      setIsLoading(false);
      return user;
    } catch (err) {
      console.error("Signup error:", err.code, err.message);

      // Handle specific signup errors
      if (err.code === "auth/email-already-in-use") {
        setError(
          "An account with this email already exists. Please sign in instead.",
        );
      } else if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (err.code === "auth/weak-password") {
        setError("Password should be at least 6 characters long.");
      } else if (err.code === "auth/operation-not-allowed") {
        setError(
          "Email/password accounts are not enabled. Please contact support.",
        );
      } else {
        setError(err.message || "Failed to create account. Please try again.");
      }

      setIsLoading(false);
      throw err;
    }
  };

  // Sign in with email/password
  const login = async (email, password) => {
    try {
      setError("");
      setSuccess("");
      setIsLoading(true);

      // First check if this email exists but with a different sign-in method
      try {
        const methods = await fetchSignInMethodsForEmail(auth, email).catch(
          (e) => {
            console.error("Error fetching sign-in methods:", e);
            return [];
          },
        );

        // If the user has accounts but NOT with password
        if (methods && methods.length > 0 && !methods.includes("password")) {
          const providerNames = {
            "google.com": "Google",
            "github.com": "GitHub",
          };

          const providers = methods
            .map((m) => providerNames[m] || m)
            .join(", ");
          setError(
            `This email is linked to ${providers}. Please use that sign-in method instead.`,
          );
          setIsLoading(false);
          return null;
        }
      } catch {
        // The provider check is only a hint; continue with the normal login.
      }

      // Proceed with regular login
      const userCredential = await signInWithEmailAndPassword(
        auth,
        email,
        password,
      );
      setSuccess("Login successful!");
      setIsLoading(false);
      return userCredential.user;
    } catch (err) {
      console.error("Login error:", err.code, err.message);

      if (
        err.code === "auth/invalid-credential" ||
        err.code === "auth/user-not-found" ||
        err.code === "auth/wrong-password"
      ) {
        setError("Invalid email or password.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many failed logins. Try later or reset your password.");
      } else {
        setError(err.message || "Failed to sign in. Please try again.");
      }

      setIsLoading(false);
      throw err;
    }
  };

  // Sign in with Google
  const loginWithGoogle = async () => {
    try {
      setError("");
      setSuccess("");
      setIsLoading(true);

      // A popup returns the signed-in user directly (a redirect would
      // navigate away from the app before the next line could run).
      const result = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(result.user);

      setSuccess("Login successful!");
      setIsLoading(false);
      return result.user;
    } catch (err) {
      console.error("Google auth error:", err.code, err.message);

      // Handle specific Google errors
      if (err.code === "auth/account-exists-with-different-credential") {
        setError(
          "This email is already linked to another sign-in method. Please use that one.",
        );
      } else if (err.code === "auth/popup-closed-by-user") {
        setError("Sign-in was cancelled. Please try again.");
      } else if (err.code === "auth/popup-blocked") {
        setError("Popup blocked. Please allow popups for this site.");
      } else if (err.code === "auth/unauthorized-domain") {
        setError(
          "This domain is not authorized for OAuth operations. Check Firebase console settings.",
        );
        console.error(
          "Add this domain to Firebase console under Authentication > Settings > Authorized domains",
        );
      } else {
        setError(err.message || "Failed to sign in with Google");
      }

      setIsLoading(false);
      throw err;
    }
  };
  // Sign in with GitHub
  const loginWithGithub = async () => {
    try {
      setError("");
      setSuccess("");
      setIsLoading(true);

      // Configure GitHub provider to request proper scopes
      githubProvider.setCustomParameters({
        prompt: "select_account",
      });

      const result = await signInWithPopup(auth, githubProvider);
      await ensureUserProfile(result.user);

      setSuccess("Login successful!");
      setIsLoading(false);
      return result.user;
    } catch (err) {
      console.error("GitHub auth error:", err.code, err.message);

      // Handle specific GitHub errors
      if (err.code === "auth/account-exists-with-different-credential") {
        setError(
          "This email is already linked to Google. Please sign in with Google.",
        );
      } else if (err.code === "auth/popup-closed-by-user") {
        setError("Sign-in was cancelled. Please try again.");
      } else if (err.code === "auth/cancelled-popup-request") {
        // This is normal when multiple popups are attempted, don't show error
      } else if (err.code === "auth/popup-blocked") {
        setError("Popup blocked. Please allow popups for this site.");
      } else {
        setError(err.message || "Failed to sign in with GitHub");
      }

      setIsLoading(false);
      throw err;
    }
  };

  // Sign out
  const logout = async () => {
    setError("");
    setSuccess("");
    setIsLoading(true);
    try {
      await signOut(auth);
      setSuccess("Logged out successfully!");
      setIsLoading(false);
    } catch (err) {
      setError(err.message || "Failed to log out. Please try again.");
      setIsLoading(false);
    }
  };

  // Have Firebase email a link for choosing a new password. The answer is the
  // same whether or not the address has an account, so nobody can use this
  // form to find out who is registered.
  const resetPassword = async (email) => {
    setError("");
    setSuccess("");
    setIsLoading(true);
    try {
      await sendPasswordResetEmail(auth, email).catch((err) => {
        if (err.code !== "auth/user-not-found") throw err;
      });
      setSuccess(
        `If an account exists for ${email}, a reset link is on its way. Check your spam folder too.`,
      );
    } catch (err) {
      console.error("Password reset error:", err.code, err.message);
      if (err.code === "auth/invalid-email") {
        setError("Please enter a valid email address.");
      } else if (err.code === "auth/too-many-requests") {
        setError("Too many attempts. Please wait a while and try again.");
      } else if (err.code === "auth/network-request-failed") {
        setError("No connection. Check your internet and try again.");
      } else {
        setError("Could not send the reset email. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Clear messages function
  // useCallback keeps the same function between renders, so components can
  // list it as an effect dependency without re-running the effect each time.
  const clearMessages = useCallback(() => {
    setError("");
    setSuccess("");
  }, []);

  const value = {
    currentUser,
    signup,
    login,
    loginWithGoogle,
    loginWithGithub,
    logout,
    resetPassword,
    clearMessages,
    error,
    success,
    isLoading,
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
