/* ============================================================
   VanRaksha — app.js (main entry for index.html)
   ============================================================ */
import {
  auth, db, watchAuth, loginWithGoogle, loginWithEmail, registerWithEmail,
  logout, isAdmin, fetchQuestions, fetchCurrentAffairs, fetchCategories,
  saveTestResult, fetchUserHistory, toggleBookmark, fetchBookmarks,
  fetchLeaderboard, upsertLeaderboardEntry, fetchAnnouncements,
  messaging, getToken, onMessage
} from "./firebase.js";
import * as store from "./storage.js";
import { el, clear, icon, toast, debounce, shuffle, paginate, isValidEmail, sanitizeText } from "./utils.js";

/* ── STATE ──────────────────────────────────────────────── */
let currentUser = null;
let allQuestions = [];
let allCurrentAffairs = [];
let categories = [];
let answered = store.getAnswered();
let bookmarks = new Set(store.getLocalBookmarks());
let currentCat = store.getLastCategory();
let currentNewsCat = "all";
let searchTerm = "";
let newsSearchTerm = "";
let timerInterval = null;
let timerSecondsLeft = 0;
let timerDuration = 0;
let timerRunning = false;
let resultPage = 1;
const RESULTS_PER_PAGE = 10;
let newsCursor = null;
let newsPage = 1;

const DEFAULT_CATEGORIES = [
  "forestry", "silviculture", "forest-management", "wildlife",
  "biodiversity", "ecology", "environment", "uttarakhand-gk",
  "current-affairs", "pyq"
];

/* ── DOM REFS (populated after DOMContentLoaded) ──────────*/
let refs = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  cacheRefs();
  applyTheme(store.getTheme());
  wireStaticEvents();
  renderSkeletons();

  watchAuth(async (user) => {
    currentUser = user;
    updateAuthUI();
    if (user) {
      bookmarks = new Set(await fetchBookmarks(user.uid).catch(() => Array.from(bookmarks)));
      store.setLocalBookmarks(Array.from(bookmarks));
      store.initAutoSync(() => store.flushSyncQueue({
        uid: user.uid,
        displayName: user.displayName || user.email,
        saveTestResult,
        toggleBookmark
      }));
    }
  });

  await loadCategories();
  await loadQuestions();
  await loadCurrentAffairs();
  await loadAnnouncements();

  renderCategoryTabs();
  renderQuiz();
  renderNews();
  renderResults();
}

function cacheRefs() {
  refs = {
    navScore: document.getElementById("nav-score"),
    navUserSlot: document.getElementById("nav-user-slot"),
    themeToggle: document.getElementById("theme-toggle"),
    tabs: document.querySelectorAll(".tab"),
    sections: document.querySelectorAll(".section"),
    quizContainer: document.getElementById("quiz-container"),
    mockCats: document.getElementById("mock-cats"),
    newsCats: document.getElementById("news-cats"),
    newsContainer: document.getElementById("news-container"),
    resultList: document.getElementById("result-list"),
    sTotal: document.getElementById("s-total"),
    sCorrect: document.getElementById("s-correct"),
    sWrong: document.getElementById("s-wrong"),
    prog: document.getElementById("prog"),
    progLabel: document.getElementById("prog-label"),
    progPct: document.getElementById("prog-pct"),
    rPct: document.getElementById("r-pct"),
    rCor: document.getElementById("r-cor"),
    rWrg: document.getElementById("r-wrg"),
    quizSearch: document.getElementById("quiz-search"),
    newsSearch: document.getElementById("news-search"),
    timerBar: document.getElementById("timer-bar"),
    timerDisplay: document.getElementById("timer-display"),
    timerStart: document.getElementById("timer-start"),
    timerSelect: document.getElementById("timer-select"),
    bookmarksContainer: document.getElementById("bookmarks-container"),
    leaderboardContainer: document.getElementById("leaderboard-container"),
    lbToggle: document.getElementById("lb-toggle"),
    dashboardContainer: document.getElementById("dashboard-container"),
    authModal: document.getElementById("auth-modal"),
    authForm: document.getElementById("auth-form"),
    announcementsBar: document.getElementById("announcements-bar")
  };
}

/* ── STATIC EVENT WIRING ──────────────────────────────────*/
function wireStaticEvents() {
  refs.tabs.forEach(tab => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab, tab));
  });

  if (refs.themeToggle) {
    refs.themeToggle.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      store.setTheme(next);
    });
  }

  if (refs.quizSearch) {
    refs.quizSearch.addEventListener("input", debounce((e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      renderQuiz();
    }, 250));
  }

  if (refs.newsSearch) {
    refs.newsSearch.addEventListener("input", debounce((e) => {
      newsSearchTerm = e.target.value.toLowerCase().trim();
      renderNews();
    }, 250));
  }

  if (refs.timerStart) {
    refs.timerStart.addEventListener("click", () => {
      if (timerRunning) stopTimer(); else startTimer();
    });
  }

  document.getElementById("google-login-btn")?.addEventListener("click", handleGoogleLogin);
  document.getElementById("auth-switch-link")?.addEventListener("click", toggleAuthMode);
  refs.authForm?.addEventListener("submit", handleAuthSubmit);
  document.getElementById("auth-close")?.addEventListener("click", closeAuthModal);

  refs.lbToggle?.querySelectorAll("button").forEach(btn => {
    btn.addEventListener("click", () => {
      refs.lbToggle.querySelectorAll("button").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderLeaderboard(btn.dataset.period);
    });
  });

  document.getElementById("notif-btn")?.addEventListener("click", requestNotificationPermission);
}

/* ── THEME ──────────────────────────────────────────────── */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
  if (refs.themeToggle) {
    clear(refs.themeToggle);
    refs.themeToggle.appendChild(icon(theme === "dark" ? "sun" : "moon"));
  }
}

/* ── DATA LOADING ───────────────────────────────────────── */
async function loadCategories() {
  try {
    categories = await fetchCategories();
    if (categories.length === 0) categories = DEFAULT_CATEGORIES.map(id => ({ id, name: titleCase(id) }));
  } catch {
    categories = DEFAULT_CATEGORIES.map(id => ({ id, name: titleCase(id) }));
  }
}

async function loadQuestions() {
  try {
    allQuestions = await fetchQuestions();
  } catch (err) {
    toast("Couldn't load questions — check your connection.", "error");
    allQuestions = [];
  }
}

async function loadCurrentAffairs() {
  try {
    const { items, lastDoc } = await fetchCurrentAffairs();
    allCurrentAffairs = items;
    newsCursor = lastDoc;
  } catch {
    allCurrentAffairs = [];
  }
}

async function loadAnnouncements() {
  if (!refs.announcementsBar) return;
  try {
    const items = await fetchAnnouncements(3);
    clear(refs.announcementsBar);
    items.forEach(a => {
      refs.announcementsBar.appendChild(
        el("div", { class: "news-card" }, [
          el("div", { class: "news-icon", style: "background:var(--purple-light)" }, [icon("speakerphone")]),
          el("div", { class: "news-body" }, [
            el("div", { class: "news-title" }, [sanitizeText(a.title)]),
            el("div", { class: "news-desc" }, [sanitizeText(a.description)])
          ])
        ])
      );
    });
  } catch { /* non-critical */ }
}

function titleCase(slug) {
  return slug.split("-").map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
}

/* ── SKELETONS ──────────────────────────────────────────── */
function renderSkeletons() {
  if (refs.quizContainer) {
    clear(refs.quizContainer);
    for (let i = 0; i < 3; i++) refs.quizContainer.appendChild(el("div", { class: "skeleton skel-card" }));
  }
  if (refs.newsContainer) {
    clear(refs.newsContainer);
    for (let i = 0; i < 3; i++) refs.newsContainer.appendChild(el("div", { class: "skeleton skel-card" }));
  }
}

/* ── CATEGORY TABS (dynamic, from Firestore) ──────────────*/
function renderCategoryTabs() {
  if (refs.mockCats) {
    clear(refs.mockCats);
    refs.mockCats.appendChild(catButton("all", "All", currentCat, (cat) => { currentCat = cat; store.setLastCategory(cat); renderQuiz(); }));
    categories.forEach(c => {
      refs.mockCats.appendChild(catButton(c.id, c.name || titleCase(c.id), currentCat, (cat) => { currentCat = cat; store.setLastCategory(cat); renderQuiz(); }));
    });
  }
  if (refs.newsCats) {
    clear(refs.newsCats);
    refs.newsCats.appendChild(catButton("all", "All", currentNewsCat, (cat) => { currentNewsCat = cat; renderNews(); }));
    ["national", "international", "economy", "science", "sports", "uttarakhand-gk"].forEach(c => {
      refs.newsCats.appendChild(catButton(c, titleCase(c), currentNewsCat, (cat) => { currentNewsCat = cat; renderNews(); }));
    });
  }
}

function catButton(value, label, activeValue, onClick) {
  const btn = el("button", {
    class: `cat-btn ${value === activeValue ? "active" : ""}`,
    onclick: () => {
      document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      onClick(value);
    }
  }, [label]);
  return btn;
}

/* ── QUIZ RENDERING (randomized, XSS-safe, searchable) ────*/
let quizOrderCache = null;

function getFilteredQuestions() {
  let qs = currentCat === "all" ? allQuestions : allQuestions.filter(q => q.category === currentCat);
  if (searchTerm) {
    qs = qs.filter(q => (q.question || "").toLowerCase().includes(searchTerm) ||
      (q.category || "").toLowerCase().includes(searchTerm));
  }
  return qs;
}

function renderQuiz() {
  if (!refs.quizContainer) return;
  const qs = getFilteredQuestions();

  // randomize order once per filter context, stable during a session
  if (!quizOrderCache || quizOrderCache.cat !== currentCat || quizOrderCache.search !== searchTerm) {
    quizOrderCache = { cat: currentCat, search: searchTerm, order: shuffle(qs) };
  }
  const ordered = quizOrderCache.order;

  clear(refs.quizContainer);

  const done = Object.keys(answered).length;
  const totalAll = allQuestions.length || 1;
  const pct = Math.round(done / totalAll * 100);
  if (refs.prog) refs.prog.style.width = pct + "%";
  if (refs.progLabel) refs.progLabel.textContent = `${done} of ${totalAll} answered`;
  if (refs.progPct) refs.progPct.textContent = pct + "%";
  if (refs.sTotal) refs.sTotal.textContent = allQuestions.length;
  if (refs.sCorrect) refs.sCorrect.textContent = countCorrect();
  if (refs.sWrong) refs.sWrong.textContent = countWrong();
  if (refs.navScore) refs.navScore.textContent = `Score: ${countCorrect()} / ${done}`;

  if (ordered.length === 0) {
    refs.quizContainer.appendChild(emptyState("mood-empty", "No questions found for this filter."));
    return;
  }

  ordered.forEach((q, i) => refs.quizContainer.appendChild(renderQuestionCard(q, i)));
}

function countCorrect() {
  return allQuestions.filter(q => answered[q.id] !== undefined && answered[q.id] === q.answer).length;
}
function countWrong() {
  return allQuestions.filter(q => answered[q.id] !== undefined && answered[q.id] !== q.answer).length;
}

function renderQuestionCard(q, index) {
  const isAnswered = answered[q.id] !== undefined;
  const isBookmarked = bookmarks.has(q.id);

  const optionsWrap = el("div", { class: "options" });
  (q.options || []).forEach((optText, idx) => {
    let cls = "opt";
    if (isAnswered) {
      if (idx === q.answer) cls += " correct";
      else if (answered[q.id] === idx) cls += " wrong";
    }
    const btn = el("button", {
      class: cls,
      disabled: isAnswered,
      onclick: () => handleAnswer(q, idx)
    }, [
      el("span", { class: "opt-label" }, [String.fromCharCode(65 + idx)]),
      optText
    ]);
    optionsWrap.appendChild(btn);
  });

  const explanation = el("div", { class: `explanation ${isAnswered ? "show" : ""}` }, [
    el("div", { class: "exp-label" }, ["Explanation"]),
    q.explanation || ""
  ]);

  return el("div", { class: "q-card" }, [
    el("div", { class: "q-meta" }, [
      el("div", { class: "q-meta-left" }, [
        el("span", { class: "q-num" }, [`Q${index + 1} · ${q.category || "general"}`]),
        el("span", { class: `diff ${q.difficulty || "medium"}` }, [q.difficulty || "medium"])
      ]),
      el("button", {
        class: `bookmark-btn ${isBookmarked ? "active" : ""}`,
        title: "Bookmark for revision",
        onclick: () => handleBookmarkToggle(q.id)
      }, [icon(isBookmarked ? "bookmark-filled" : "bookmark")])
    ]),
    el("div", { class: "q-text" }, [q.question || ""]),
    optionsWrap,
    explanation
  ]);
}

function handleAnswer(q, idx) {
  if (answered[q.id] !== undefined) return;
  answered[q.id] = idx;
  store.setAnswered(answered);
  renderQuiz();
  renderResults();
}

function handleBookmarkToggle(questionId) {
  const wasBookmarked = bookmarks.has(questionId);
  if (wasBookmarked) bookmarks.delete(questionId); else bookmarks.add(questionId);
  store.toggleLocalBookmark(questionId);

  if (currentUser) {
    toggleBookmark(currentUser.uid, questionId, wasBookmarked).catch(() => {
      toast("Bookmark saved locally, will sync when online.", "info");
    });
  }
  renderQuiz();
  renderBookmarksTab();
}

function emptyState(iconName, message) {
  return el("div", { class: "empty" }, [icon(iconName), message]);
}

/* ── TIMER ──────────────────────────────────────────────── */
function startTimer() {
  const minutes = refs.timerSelect ? parseInt(refs.timerSelect.value, 10) : 15;
  timerDuration = minutes * 60;
  timerSecondsLeft = timerDuration;
  timerRunning = true;
  if (refs.timerStart) refs.timerStart.textContent = "Stop";
  if (refs.timerSelect) refs.timerSelect.disabled = true;

  timerInterval = setInterval(() => {
    timerSecondsLeft--;
    updateTimerDisplay();
    if (timerSecondsLeft <= 0) {
      clearInterval(timerInterval);
      timerRunning = false;
      autoSubmitTest();
    }
  }, 1000);
  updateTimerDisplay();
}

function stopTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  if (refs.timerStart) refs.timerStart.textContent = "Start";
  if (refs.timerSelect) refs.timerSelect.disabled = false;
}

function updateTimerDisplay() {
  if (!refs.timerDisplay) return;
  const m = Math.floor(timerSecondsLeft / 60).toString().padStart(2, "0");
  const s = (timerSecondsLeft % 60).toString().padStart(2, "0");
  refs.timerDisplay.textContent = `${m}:${s}`;
  refs.timerDisplay.className = "timer-display" +
    (timerSecondsLeft <= 30 ? " danger" : timerSecondsLeft <= 120 ? " warn" : "");
}

function autoSubmitTest() {
  toast("Time's up! Test auto-submitted.", "info");
  if (refs.timerStart) refs.timerStart.textContent = "Start";
  if (refs.timerSelect) refs.timerSelect.disabled = false;
  finalizeTestResult();
  switchTabById("results");
}

/* ── RESULTS / HISTORY ─────────────────────────────────── */
function finalizeTestResult() {
  const done = Object.keys(answered).length;
  if (done === 0) return;
  const correct = countCorrect();
  const wrong = countWrong();
  const accuracy = done > 0 ? Math.round((correct / done) * 100) : 0;

  const entry = {
    correct, wrong, attempted: done, total: allQuestions.length,
    accuracy, timeTakenSec: timerDuration - timerSecondsLeft,
    date: new Date().toISOString()
  };
  store.addLocalHistory(entry);

  if (currentUser) {
    saveTestResult(currentUser.uid, entry).catch(() => {});
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const weekKey = `${now.getFullYear()}-W${getWeekNumber(now)}`;
    const monthKey = now.toISOString().slice(0, 7);
    const name = currentUser.displayName || currentUser.email;
    upsertLeaderboardEntry(currentUser.uid, name, "daily", dayKey, correct).catch(() => {});
    upsertLeaderboardEntry(currentUser.uid, name, "weekly", weekKey, correct).catch(() => {});
    upsertLeaderboardEntry(currentUser.uid, name, "monthly", monthKey, correct).catch(() => {});
  }
}

function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
}

function renderResults() {
  if (!refs.resultList) return;
  const done = Object.keys(answered).length;
  const correct = countCorrect();
  const wrong = countWrong();

  if (refs.rPct) refs.rPct.textContent = done === 0 ? "0%" : Math.round(correct / done * 100) + "%";
  if (refs.rCor) refs.rCor.textContent = correct;
  if (refs.rWrg) refs.rWrg.textContent = wrong;

  clear(refs.resultList);
  if (done === 0) {
    refs.resultList.appendChild(emptyState("chart-bar", "Answer questions to see your results here."));
    return;
  }

  const answeredQs = allQuestions.filter(q => answered[q.id] !== undefined);
  const pageItems = paginate(answeredQs, resultPage, RESULTS_PER_PAGE);

  pageItems.forEach(q => {
    const ua = answered[q.id];
    const ok = ua === q.answer;
    refs.resultList.appendChild(
      el("div", { class: "result-item" }, [
        el("div", { class: `result-verdict ${ok ? "verdict-correct" : "verdict-wrong"}` }, [
          icon(ok ? "circle-check" : "circle-x"),
          `${ok ? "Correct" : "Wrong"} — ${q.category || "general"}`
        ]),
        el("div", { class: "result-q" }, [q.question || ""]),
        el("div", { class: "result-ans" }, [
          "Your answer: ",
          el("strong", { style: `color:${ok ? "var(--green)" : "var(--red)"}` }, [q.options?.[ua] ?? ""]),
          !ok ? el("span", {}, [" · Correct: ", el("strong", { style: "color:var(--green)" }, [q.options?.[q.answer] ?? ""])]) : null
        ])
      ])
    );
  });

  renderPagination(answeredQs.length);
}

function renderPagination(totalItems) {
  const existing = document.getElementById("results-pagination");
  if (existing) existing.remove();
  const totalPages = Math.ceil(totalItems / RESULTS_PER_PAGE);
  if (totalPages <= 1) return;

  const wrap = el("div", { class: "pagination", id: "results-pagination" });
  for (let p = 1; p <= totalPages; p++) {
    wrap.appendChild(el("button", {
      class: p === resultPage ? "active" : "",
      onclick: () => { resultPage = p; renderResults(); }
    }, [String(p)]));
  }
  refs.resultList.parentElement.appendChild(wrap);
}

/* ── CURRENT AFFAIRS RENDERING ─────────────────────────── */
function renderNews() {
  if (!refs.newsContainer) return;
  let items = currentNewsCat === "all"
    ? allCurrentAffairs
    : allCurrentAffairs.filter(n => n.category === currentNewsCat);

  if (newsSearchTerm) {
    items = items.filter(n => (n.title || "").toLowerCase().includes(newsSearchTerm) ||
      (n.description || "").toLowerCase().includes(newsSearchTerm));
  }

  clear(refs.newsContainer);
  if (items.length === 0) {
    refs.newsContainer.appendChild(emptyState("news-off", "No current affairs found."));
    return;
  }

  items.forEach(n => {
    const iconNode = n.imageUrl
      ? el("img", { src: n.imageUrl, alt: "" })
      : icon("news");
    refs.newsContainer.appendChild(
      el("div", { class: "news-card" }, [
        el("div", { class: "news-icon" }, [iconNode]),
        el("div", { class: "news-body" }, [
          el("span", { class: "news-tag" }, [titleCase(n.category || "general")]),
          el("div", { class: "news-title" }, [n.title || ""]),
          el("div", { class: "news-desc" }, [n.description || ""]),
          el("div", { class: "news-date" }, [n.date || ""])
        ])
      ])
    );
  });
}

/* ── BOOKMARKS TAB ──────────────────────────────────────── */
function renderBookmarksTab() {
  if (!refs.bookmarksContainer) return;
  clear(refs.bookmarksContainer);
  const bookmarkedQs = allQuestions.filter(q => bookmarks.has(q.id));
  if (bookmarkedQs.length === 0) {
    refs.bookmarksContainer.appendChild(emptyState("bookmark", "No bookmarked questions yet. Tap the star icon on any question to save it for revision."));
    return;
  }
  bookmarkedQs.forEach((q, i) => refs.bookmarksContainer.appendChild(renderQuestionCard(q, i)));
}

/* ── LEADERBOARD ────────────────────────────────────────── */
async function renderLeaderboard(period = "daily") {
  if (!refs.leaderboardContainer) return;
  clear(refs.leaderboardContainer);
  refs.leaderboardContainer.appendChild(el("div", { class: "skeleton skel-card" }));
  try {
    const entries = await fetchLeaderboard(period);
    clear(refs.leaderboardContainer);
    if (entries.length === 0) {
      refs.leaderboardContainer.appendChild(emptyState("trophy", "No leaderboard entries yet. Complete a test to appear here!"));
      return;
    }
    entries.forEach((entry, i) => {
      const rank = i + 1;
      const rankClass = rank === 1 ? "gold" : rank === 2 ? "silver" : rank === 3 ? "bronze" : "";
      refs.leaderboardContainer.appendChild(
        el("div", { class: "lb-row" }, [
          el("div", { class: `lb-rank ${rankClass}` }, [String(rank)]),
          el("div", { class: "lb-name" }, [entry.displayName || "Anonymous"]),
          el("div", { class: "lb-score" }, [`${entry.score} pts`])
        ])
      );
    });
  } catch {
    clear(refs.leaderboardContainer);
    refs.leaderboardContainer.appendChild(emptyState("wifi-off", "Couldn't load leaderboard. Check your connection."));
  }
}

/* ── DASHBOARD / WEAK AREA ANALYSIS ────────────────────── */
async function renderDashboard() {
  if (!refs.dashboardContainer) return;
  clear(refs.dashboardContainer);

  const history = currentUser ? await fetchUserHistory(currentUser.uid).catch(() => store.getLocalHistory()) : store.getLocalHistory();

  const catStats = {};
  allQuestions.forEach(q => {
    if (answered[q.id] === undefined) return;
    const cat = q.category || "general";
    catStats[cat] = catStats[cat] || { correct: 0, total: 0 };
    catStats[cat].total++;
    if (answered[q.id] === q.answer) catStats[cat].correct++;
  });

  const weakSection = el("div", {}, [
    el("h3", { style: "font-size:14px;margin-bottom:10px;color:var(--gray-700)" }, ["Weak Area Analysis"])
  ]);
  const catEntries = Object.entries(catStats);
  if (catEntries.length === 0) {
    weakSection.appendChild(emptyState("chart-bar", "Attempt some questions to see your weak areas."));
  } else {
    catEntries
      .sort((a, b) => (a[1].correct / a[1].total) - (b[1].correct / b[1].total))
      .forEach(([cat, stat]) => {
        const pct = Math.round((stat.correct / stat.total) * 100);
        const color = pct >= 70 ? "var(--green)" : pct >= 40 ? "var(--amber)" : "var(--red)";
        weakSection.appendChild(
          el("div", { class: "weak-row" }, [
            el("span", { style: "font-size:13px;width:120px" }, [titleCase(cat)]),
            el("div", { class: "weak-bar-bg" }, [
              el("div", { class: "weak-bar-fill", style: `width:${pct}%;background:${color}` })
            ]),
            el("span", { style: `font-size:12px;font-weight:600;color:${color}` }, [`${pct}%`])
          ])
        );
      });
  }
  refs.dashboardContainer.appendChild(weakSection);

  const histSection = el("div", { style: "margin-top:24px" }, [
    el("h3", { style: "font-size:14px;margin-bottom:10px;color:var(--gray-700)" }, ["Recent Tests"])
  ]);
  if (history.length === 0) {
    histSection.appendChild(emptyState("history", "No test history yet."));
  } else {
    history.slice(0, 10).forEach(h => {
      histSection.appendChild(
        el("div", { class: "result-item" }, [
          el("div", { class: "result-verdict verdict-correct" }, [`${h.accuracy}% accuracy`]),
          el("div", { class: "result-ans" }, [`${h.correct} correct, ${h.wrong} wrong out of ${h.attempted} — ${new Date(h.date).toLocaleDateString()}`])
        ])
      );
    });
  }
  refs.dashboardContainer.appendChild(histSection);
}

/* ── TAB SWITCHING ──────────────────────────────────────── */
function switchTab(id, btn) {
  refs.sections.forEach(s => s.classList.remove("active"));
  refs.tabs.forEach(t => t.classList.remove("active"));
  document.getElementById(id)?.classList.add("active");
  btn.classList.add("active");
  routeTabRender(id);
}

function switchTabById(id) {
  const btn = Array.from(refs.tabs).find(t => t.dataset.tab === id);
  if (btn) switchTab(id, btn);
}

function routeTabRender(id) {
  if (id === "results") renderResults();
  if (id === "bookmarks") renderBookmarksTab();
  if (id === "leaderboard") renderLeaderboard(document.querySelector(".lb-toggle button.active")?.dataset.period || "daily");
  if (id === "dashboard") renderDashboard();
}

/* ── AUTH UI ────────────────────────────────────────────── */
let authMode = "login";

function updateAuthUI() {
  if (!refs.navUserSlot) return;
  clear(refs.navUserSlot);
  if (currentUser) {
    const avatar = el("div", { class: "nav-user-avatar", title: currentUser.email, onclick: handleLogout },
      [currentUser.photoURL ? el("img", { src: currentUser.photoURL, alt: "" }) : (currentUser.displayName || currentUser.email)[0].toUpperCase()]);
    refs.navUserSlot.appendChild(avatar);
    if (isAdmin(currentUser)) {
      refs.navUserSlot.appendChild(el("a", { href: "admin.html", class: "nav-icon-btn", title: "Admin panel" }, [icon("settings")]));
    }
  } else {
    refs.navUserSlot.appendChild(el("button", { class: "btn btn-primary btn-sm", onclick: () => openAuthModal("login") }, ["Log in"]));
  }
}

function openAuthModal(mode) {
  authMode = mode;
  refs.authModal?.classList.remove("hidden");
  updateAuthModalMode();
}
function closeAuthModal() {
  refs.authModal?.classList.add("hidden");
}
function toggleAuthMode(e) {
  e.preventDefault();
  authMode = authMode === "login" ? "register" : "login";
  updateAuthModalMode();
}
function updateAuthModalMode() {
  const title = document.getElementById("auth-modal-title");
  const submitBtn = document.getElementById("auth-submit-btn");
  const switchText = document.getElementById("auth-switch-text");
  const switchLink = document.getElementById("auth-switch-link");
  const nameGroup = document.getElementById("name-field-group");
  if (title) title.textContent = authMode === "login" ? "Log in to VanRaksha" : "Create your account";
  if (submitBtn) submitBtn.textContent = authMode === "login" ? "Log in" : "Sign up";
  if (switchText) switchText.textContent = authMode === "login" ? "Don't have an account?" : "Already have an account?";
  if (switchLink) switchLink.textContent = authMode === "login" ? "Sign up" : "Log in";
  if (nameGroup) nameGroup.style.display = authMode === "register" ? "block" : "none";
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const email = sanitizeText(document.getElementById("auth-email")?.value, 200);
  const password = document.getElementById("auth-password")?.value || "";
  const name = sanitizeText(document.getElementById("auth-name")?.value, 100);
  const errorEl = document.getElementById("auth-error");
  if (errorEl) errorEl.classList.remove("show");

  if (!isValidEmail(email)) return showAuthError("Enter a valid email address.");
  if (password.length < 6) return showAuthError("Password must be at least 6 characters.");

  try {
    if (authMode === "login") {
      await loginWithEmail(email, password);
    } else {
      await registerWithEmail(email, password, name);
    }
    closeAuthModal();
    toast("Welcome to VanRaksha!");
  } catch (err) {
    showAuthError(friendlyAuthError(err));
  }
}

async function handleGoogleLogin() {
  try {
    await loginWithGoogle();
    closeAuthModal();
    toast("Welcome to VanRaksha!");
  } catch (err) {
    toast("Google sign-in failed. Try again.", "error");
  }
}

async function handleLogout() {
  await logout();
  toast("Logged out.");
  updateAuthUI();
}

function showAuthError(msg) {
  const errorEl = document.getElementById("auth-error");
  if (errorEl) { errorEl.textContent = msg; errorEl.classList.add("show"); }
}

function friendlyAuthError(err) {
  const map = {
    "auth/user-not-found": "No account found with that email.",
    "auth/wrong-password": "Incorrect password.",
    "auth/email-already-in-use": "An account already exists with that email.",
    "auth/weak-password": "Password is too weak."
  };
  return map[err.code] || "Something went wrong. Please try again.";
}

/* ── NOTIFICATIONS (FCM) ───────────────────────────────── */
async function requestNotificationPermission() {
  if (!messaging) return toast("Notifications aren't supported in this browser.", "error");
  try {
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      toast("Notifications enabled.");
      // Token retrieval requires a VAPID key from Firebase Console > Cloud Messaging
      // const token = await getToken(messaging, { vapidKey: "YOUR_VAPID_KEY" });
    } else {
      toast("Notification permission denied.", "error");
    }
  } catch {
    toast("Couldn't enable notifications.", "error");
  }
}

/* ── PWA: SERVICE WORKER REGISTRATION ─────────────────────*/
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}
