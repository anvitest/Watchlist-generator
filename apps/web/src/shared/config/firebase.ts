import { initializeApp } from "firebase/app";
import type { Auth, User } from "firebase/auth";
import type { Firestore } from "firebase/firestore/lite";
import { firebaseConfig, firebaseConfigured } from "./env";

// Initialize only Firebase core on page load; Auth and Firestore are loaded when needed.
export const firebaseApp = firebaseConfigured ? initializeApp(firebaseConfig) : null;
let authPromise: Promise<Auth> | undefined;
let firestorePromise: Promise<Firestore> | undefined;

export function getAuthClient(): Promise<Auth> {
  if (!firebaseApp) return Promise.reject(new Error("Firebase is not configured."));
  authPromise ??= import("firebase/auth").then(({ getAuth, connectAuthEmulator }) => {
    const client = getAuth(firebaseApp);
    if (import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true") {
      connectAuthEmulator(client, "http://127.0.0.1:9099", { disableWarnings: true });
    }
    return client;
  });
  return authPromise;
}

export function getFirestoreClient(): Promise<Firestore> {
  if (!firebaseApp) return Promise.reject(new Error("Firebase is not configured."));
  firestorePromise ??= import("firebase/firestore/lite").then(({ getFirestore, connectFirestoreEmulator }) => {
    const database = getFirestore(firebaseApp);
    if (import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true") {
      connectFirestoreEmulator(database, "127.0.0.1", 8080);
    }
    return database;
  });
  return firestorePromise;
}

export async function signInWithGoogle() {
  const [{ GoogleAuthProvider, signInWithPopup }, auth] = await Promise.all([import("firebase/auth"), getAuthClient()]);
  return signInWithPopup(auth, new GoogleAuthProvider());
}
export async function signOutUser() { const [{ signOut }, auth] = await Promise.all([import("firebase/auth"), getAuthClient()]); return signOut(auth); }
export async function reauthenticateGoogle(user: User) {
  const { GoogleAuthProvider, reauthenticateWithPopup } = await import("firebase/auth");
  return reauthenticateWithPopup(user, new GoogleAuthProvider());
}
