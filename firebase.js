/* ============================================================
   VanRaksha — firebase.js
   Initializes Firebase, exposes auth + Firestore helpers.
   Offline-first: Firestore persistence enabled, writes queue
   locally and sync automatically when back online.
   ============================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, GoogleAuthProvider,
  signInWithPopup, updateProfile
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, enableIndexedDbPersistence, collection, doc, getDoc,
  getDocs, addDoc, updateDoc, deleteDoc, query, where, orderBy,
  limit, startAfter, setDoc, serverTimestamp, increment, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";

/* ── CONFIG ─────────────────────────────────────────────────
   Replace with your actual Firebase project config.
   Get this from Firebase Console > Project Settings > Your apps
   ──────────────────────────────────────────────────────────── */
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

/* List of admin emails — must match Firestore rules whitelist */
export const ADMIN_EMAILS = [
  "your-admin-email@gmail.com"
];

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Offline persistence — queues writes locally, syncs in background
enableIndexedDbPersistence(db).catch((err) => {
  if (err.code === "failed-precondition") {
    console.warn("Persistence unavailable: multiple tabs open.");
  } else if (err.code === "unimplemented") {
    console.warn("Persistence unavailable: browser not supported.");
  }
});

let messaging = null;
try { messaging = getMessaging(app); } catch (e) { /* unsupported browser */ }
export { messaging, getToken, onMessage };

/* ── AUTH ───────────────────────────────────────────────── */
export function watchAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  const result = await signInWithPopup(auth, provider);
  await ensureUserDoc(result.user);
  return result.user;
}

export async function loginWithEmail(email, password) {
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

export async function registerWithEmail(email, password, displayName) {
  const result = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName) await updateProfile(result.user, { displayName });
  await ensureUserDoc(result.user, displayName);
  return result.user;
}

export async function logout() {
  return signOut(auth);
}

export function isAdmin(user) {
  return !!user && ADMIN_EMAILS.includes((user.email || "").toLowerCase());
}

async function ensureUserDoc(user, displayName) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      uid: user.uid,
      email: user.email,
      displayName: displayName || user.displayName || user.email.split("@")[0],
      photoURL: user.photoURL || null,
      role: ADMIN_EMAILS.includes((user.email || "").toLowerCase()) ? "admin" : "student",
      createdAt: serverTimestamp(),
      stats: { totalTests: 0, totalCorrect: 0, totalAnswered: 0 }
    });
  }
}

/* ── QUESTIONS ──────────────────────────────────────────── */
export async function fetchQuestions(category = null) {
  const col = collection(db, "questions");
  const q = category && category !== "all"
    ? query(col, where("category", "==", category))
    : query(col);
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function addQuestion(data) {
  return addDoc(collection(db, "questions"), { ...data, createdAt: serverTimestamp() });
}

export async function updateQuestion(id, data) {
  return updateDoc(doc(db, "questions", id), data);
}

export async function deleteQuestion(id) {
  return deleteDoc(doc(db, "questions", id));
}

/* ── CURRENT AFFAIRS ───────────────────────────────────────*/
export async function fetchCurrentAffairs(category = null, pageSize = 20, cursor = null) {
  const col = collection(db, "current_affairs");
  let constraints = [orderBy("date", "desc"), limit(pageSize)];
  if (category && category !== "all") constraints.unshift(where("category", "==", category));
  if (cursor) constraints.push(startAfter(cursor));
  const snap = await getDocs(query(col, ...constraints));
  return {
    items: snap.docs.map(d => ({ id: d.id, ...d.data() })),
    lastDoc: snap.docs[snap.docs.length - 1] || null
  };
}

export async function addCurrentAffair(data) {
  return addDoc(collection(db, "current_affairs"), { ...data, createdAt: serverTimestamp() });
}

export async function updateCurrentAffair(id, data) {
  return updateDoc(doc(db, "current_affairs", id), data);
}

export async function deleteCurrentAffair(id) {
  return deleteDoc(doc(db, "current_affairs", id));
}

/* ── CATEGORIES ─────────────────────────────────────────── */
export async function fetchCategories() {
  const snap = await getDocs(collection(db, "categories"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function addCategory(data) {
  return addDoc(collection(db, "categories"), data);
}

/* ── TEST RESULTS / HISTORY ────────────────────────────────*/
export async function saveTestResult(uid, result) {
  await addDoc(collection(db, "test_results"), {
    uid, ...result, createdAt: serverTimestamp()
  });
  await updateDoc(doc(db, "users", uid), {
    "stats.totalTests": increment(1),
    "stats.totalCorrect": increment(result.correct),
    "stats.totalAnswered": increment(result.attempted)
  }).catch(() => {});
}

export async function fetchUserHistory(uid, max = 50) {
  const q = query(
    collection(db, "test_results"),
    where("uid", "==", uid),
    orderBy("createdAt", "desc"),
    limit(max)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/* ── BOOKMARKS ──────────────────────────────────────────── */
export async function toggleBookmark(uid, questionId, isBookmarked) {
  const ref = doc(db, "bookmarks", `${uid}_${questionId}`);
  if (isBookmarked) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, { uid, questionId, createdAt: serverTimestamp() });
  }
}

export async function fetchBookmarks(uid) {
  const q = query(collection(db, "bookmarks"), where("uid", "==", uid));
  const snap = await getDocs(q);
  return snap.docs.map(d => d.data().questionId);
}

/* ── LEADERBOARD ────────────────────────────────────────── */
export async function fetchLeaderboard(period = "daily", max = 20) {
  // period field expected on leaderboard docs: 'daily' | 'weekly' | 'monthly'
  const q = query(
    collection(db, "leaderboard"),
    where("period", "==", period),
    orderBy("score", "desc"),
    limit(max)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function upsertLeaderboardEntry(uid, displayName, period, periodKey, score) {
  const ref = doc(db, "leaderboard", `${period}_${periodKey}_${uid}`);
  const snap = await getDoc(ref);
  if (!snap.exists() || (snap.data().score || 0) < score) {
    await setDoc(ref, {
      uid, displayName, period, periodKey, score, updatedAt: serverTimestamp()
    });
  }
}

/* ── ANNOUNCEMENTS ──────────────────────────────────────── */
export async function fetchAnnouncements(max = 10) {
  const q = query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export { serverTimestamp, onSnapshot };
