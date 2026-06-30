# VanRaksha — UKPSC ACF/FRO Exam Prep Platform

A production-ready educational web platform covering Forestry, Silviculture,
Wildlife, Ecology, Environment, Uttarakhand GK, and Current Affairs, built on
Firebase (Firestore, Auth) with an admin panel, leaderboard, PWA/offline
support, and offline-first sync.

## Folder structure

```
vanraksha/
├── index.html              # Main app (mock tests, current affairs, bookmarks, leaderboard, dashboard)
├── admin.html               # Admin panel (gated, hardcoded admin email whitelist)
├── manifest.json            # PWA manifest
├── service-worker.js        # App-shell offline caching
├── firestore.rules          # Firestore security rules — deploy these to your project
├── css/
│   └── styles.css           # All styling — preserves original QuizPrep design + dark mode
├── js/
│   ├── firebase.js          # Firebase init, auth, Firestore data access layer
│   ├── storage.js           # LocalStorage + offline-first sync queue
│   ├── utils.js              # XSS-safe DOM helpers, toast, debounce
│   ├── app.js                # Main app logic (quiz engine, timer, search, dark mode)
│   └── admin.js              # Admin CRUD logic
└── icons/
    ├── icon-192.png          # You need to add these — see "Icons" below
    └── icon-512.png
```

## 1. Firebase project setup

1. Go to [Firebase Console](https://console.firebase.google.com) → Create a new project.
2. Enable **Authentication** → Sign-in methods → enable **Email/Password** and **Google**.
3. Enable **Firestore Database** → Start in production mode (you'll deploy rules below).
4. Enable **Cloud Messaging** if you want push notifications (optional — requires a VAPID key).
5. Go to Project Settings → Your apps → Add a Web app → copy the `firebaseConfig` object.
6. Paste that config into `js/firebase.js`, replacing the placeholder `firebaseConfig` object.

## 2. Set your admin email

In **two places**, replace the placeholder admin email with your real one:

- `js/firebase.js` → `ADMIN_EMAILS` array
- `firestore.rules` → `isAdmin()` function's email list

These must match exactly, since the rules file is the actual security
enforcement — the JS check is only for UI convenience.

## 3. Deploy Firestore rules

Install the Firebase CLI if you haven't:

```bash
npm install -g firebase-tools
firebase login
firebase init firestore   # select your project, accept default file names
```

Then copy `firestore.rules` content into the generated `firestore.rules` file
in your Firebase project folder, and deploy:

```bash
firebase deploy --only firestore:rules
```

## 4. Seed initial data

You can add your first questions and current affairs either:
- Manually via `admin.html` once you've created your admin account, or
- Via the Firestore Console → Firestore Database → Start collection, using
  the document shapes below.

**questions** collection document shape:
```json
{
  "question": "Which article guarantees Right to Equality?",
  "options": ["Article 12", "Article 14", "Article 19", "Article 21"],
  "answer": 1,
  "explanation": "Article 14 guarantees equality before the law...",
  "category": "polity",
  "difficulty": "easy",
  "createdAt": "<server timestamp>"
}
```

**current_affairs** collection document shape:
```json
{
  "title": "ISRO Completes Final RLV Test",
  "description": "ISRO's RLV-TD concluded its third landing experiment...",
  "category": "science",
  "date": "June 2026",
  "imageUrl": "",
  "createdAt": "<server timestamp>"
}
```

## 5. Icons

Add two PNG icons to the `icons/` folder for the PWA manifest:
- `icon-192.png` (192×192px)
- `icon-512.png` (512×512px)

A simple tree/forest icon matching the brand works well — any square PNG
will do for testing.

## 6. Create your admin account

1. Open `index.html`, sign up with the email you whitelisted as admin.
2. Navigate to `admin.html` and log in with the same credentials.
3. Add your first questions and current affairs.

## 7. GitHub Pages deployment

```bash
cd vanraksha
git init
git add .
git commit -m "Initial VanRaksha platform"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/vanraksha.git
git push -u origin main
```

Then in your GitHub repo: **Settings → Pages → Source: Deploy from branch →
main / (root)**. Your site will be live at
`https://YOUR_USERNAME.github.io/vanraksha/`.

**Important:** in Firebase Console → Authentication → Settings → Authorized
domains, add your GitHub Pages domain (e.g. `YOUR_USERNAME.github.io`) or
Google Sign-In will fail with an unauthorized-domain error.

## Notes on what's local-only vs. cloud-synced

- **Quiz answers in the current session** live in `localStorage` for instant
  responsiveness and are not synced to the cloud (they reset each attempt by
  design, since questions are randomized fresh every time).
- **Test results, bookmarks** save to `localStorage` immediately, then sync
  to Firestore in the background (on `online` events and every 60s) per the
  offline-first design — this means a logged-in user who goes offline mid-test
  won't lose their score; it syncs once they're back online.
- **Firestore's own IndexedDB persistence** (enabled in `firebase.js`) caches
  questions/current-affairs reads so the app shows previously-loaded content
  even with no connection at all.

## What you'll need to verify before going live

- Firestore composite indexes: the leaderboard query (`where period ==` +
  `orderBy score`) and current affairs query (`where category ==` +
  `orderBy date`) require composite indexes. Firestore will show a direct
  link to auto-create these the first time each query runs in the console —
  click through them in the dev console error messages.
- Test the Firestore rules using the Firebase Emulator Suite or the Rules
  Playground in console before relying on them in production.
- The Cloud Messaging VAPID key (for push notifications) is commented out in
  `app.js` — get it from Firebase Console → Project Settings → Cloud
  Messaging → Web configuration, and uncomment that line if you want push
  notifications working.
