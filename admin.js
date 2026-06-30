/* ============================================================
   VanRaksha — admin.js
   Gated by hardcoded admin email whitelist (see firebase.js
   ADMIN_EMAILS). Also enforced server-side via Firestore rules
   — never rely on client-side checks alone for security.
   ============================================================ */
import {
  auth, watchAuth, isAdmin, logout, loginWithEmail,
  fetchQuestions, addQuestion, updateQuestion, deleteQuestion,
  fetchCurrentAffairs, addCurrentAffair, updateCurrentAffair, deleteCurrentAffair,
  fetchCategories, addCategory
} from "./firebase.js";
import { el, clear, icon, toast, sanitizeText, isValidEmail } from "./utils.js";

let refs = {};
let editingQuestionId = null;
let editingAffairId = null;
let allQuestions = [];
let allAffairs = [];

document.addEventListener("DOMContentLoaded", init);

function init() {
  cacheRefs();
  wireEvents();

  watchAuth(async (user) => {
    if (!user || !isAdmin(user)) {
      showGate();
      return;
    }
    showAdminPanel(user);
    await Promise.all([loadQuestions(), loadAffairs()]);
    renderDashboardStats();
    renderQuestionsTable();
    renderAffairsTable();
  });
}

function cacheRefs() {
  refs = {
    gate: document.getElementById("admin-gate"),
    panel: document.getElementById("admin-panel"),
    gateForm: document.getElementById("gate-form"),
    gateError: document.getElementById("gate-error"),
    adminEmail: document.getElementById("admin-email-display"),
    logoutBtn: document.getElementById("admin-logout"),
    statTotalQ: document.getElementById("stat-total-questions"),
    statTotalA: document.getElementById("stat-total-affairs"),
    statTotalCats: document.getElementById("stat-total-categories"),
    qTableBody: document.getElementById("questions-table-body"),
    aTableBody: document.getElementById("affairs-table-body"),
    qForm: document.getElementById("question-form"),
    aForm: document.getElementById("affair-form"),
    qModal: document.getElementById("question-modal"),
    aModal: document.getElementById("affair-modal"),
    qAddBtn: document.getElementById("add-question-btn"),
    aAddBtn: document.getElementById("add-affair-btn"),
    tabs: document.querySelectorAll(".admin-tab")
  };
}

function wireEvents() {
  refs.gateForm?.addEventListener("submit", handleGateLogin);
  refs.logoutBtn?.addEventListener("click", () => logout());
  refs.qAddBtn?.addEventListener("click", () => openQuestionModal());
  refs.aAddBtn?.addEventListener("click", () => openAffairModal());
  refs.qForm?.addEventListener("submit", handleQuestionSubmit);
  refs.aForm?.addEventListener("submit", handleAffairSubmit);
  document.getElementById("question-modal-close")?.addEventListener("click", () => closeModal(refs.qModal));
  document.getElementById("affair-modal-close")?.addEventListener("click", () => closeModal(refs.aModal));
  document.getElementById("add-option-btn")?.addEventListener("click", addOptionField);

  refs.tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-section").forEach(s => s.classList.remove("active"));
      refs.tabs.forEach(t => t.classList.remove("active"));
      document.getElementById(tab.dataset.section)?.classList.add("active");
      tab.classList.add("active");
    });
  });
}

function showGate() {
  refs.gate?.classList.remove("hidden");
  refs.panel?.classList.add("hidden");
}
function showAdminPanel(user) {
  refs.gate?.classList.add("hidden");
  refs.panel?.classList.remove("hidden");
  if (refs.adminEmail) refs.adminEmail.textContent = user.email;
}

async function handleGateLogin(e) {
  e.preventDefault();
  const email = sanitizeText(document.getElementById("gate-email")?.value, 200);
  const password = document.getElementById("gate-password")?.value || "";
  if (refs.gateError) refs.gateError.classList.remove("show");

  if (!isValidEmail(email)) return gateError("Enter a valid email.");

  try {
    const user = await loginWithEmail(email, password);
    if (!isAdmin(user)) {
      await logout();
      return gateError("This account doesn't have admin access.");
    }
  } catch {
    gateError("Invalid credentials.");
  }
}
function gateError(msg) {
  if (refs.gateError) { refs.gateError.textContent = msg; refs.gateError.classList.add("show"); }
}

/* ── DATA LOADING ───────────────────────────────────────── */
async function loadQuestions() {
  allQuestions = await fetchQuestions().catch(() => []);
}
async function loadAffairs() {
  const { items } = await fetchCurrentAffairs(null, 200).catch(() => ({ items: [] }));
  allAffairs = items;
}

function renderDashboardStats() {
  if (refs.statTotalQ) refs.statTotalQ.textContent = allQuestions.length;
  if (refs.statTotalA) refs.statTotalA.textContent = allAffairs.length;
  const cats = new Set(allQuestions.map(q => q.category).filter(Boolean));
  if (refs.statTotalCats) refs.statTotalCats.textContent = cats.size;
}

/* ── QUESTIONS TABLE ────────────────────────────────────── */
function renderQuestionsTable() {
  if (!refs.qTableBody) return;
  clear(refs.qTableBody);
  if (allQuestions.length === 0) {
    refs.qTableBody.appendChild(el("tr", {}, [el("td", { colspan: "5" }, ["No questions yet."])]));
    return;
  }
  allQuestions.forEach(q => {
    refs.qTableBody.appendChild(
      el("tr", {}, [
        el("td", {}, [(q.question || "").slice(0, 60) + ((q.question || "").length > 60 ? "…" : "")]),
        el("td", {}, [q.category || "—"]),
        el("td", {}, [q.difficulty || "—"]),
        el("td", {}, [
          el("button", { class: "btn btn-sm", onclick: () => openQuestionModal(q) }, [icon("edit")]),
          el("button", { class: "btn btn-sm btn-danger", onclick: () => handleDeleteQuestion(q.id) }, [icon("trash")])
        ])
      ])
    );
  });
}

function openQuestionModal(question = null) {
  editingQuestionId = question?.id || null;
  document.getElementById("question-modal-title").textContent = question ? "Edit Question" : "Add Question";
  document.getElementById("q-text").value = question?.question || "";
  document.getElementById("q-category").value = question?.category || "";
  document.getElementById("q-difficulty").value = question?.difficulty || "medium";
  document.getElementById("q-explanation").value = question?.explanation || "";
  document.getElementById("q-answer").value = question?.answer ?? 0;

  const optionsWrap = document.getElementById("options-wrap");
  clear(optionsWrap);
  const opts = question?.options?.length ? question.options : ["", "", "", ""];
  opts.forEach((opt, i) => optionsWrap.appendChild(optionInput(opt, i)));

  refs.qModal.classList.remove("hidden");
}

function optionInput(value, index) {
  const input = el("input", { class: "form-input", value, placeholder: `Option ${index + 1}`, "data-opt-index": index });
  return el("div", { class: "form-group" }, [input]);
}

function addOptionField() {
  const wrap = document.getElementById("options-wrap");
  const count = wrap.children.length;
  wrap.appendChild(optionInput("", count));
}

async function handleQuestionSubmit(e) {
  e.preventDefault();
  const question = sanitizeText(document.getElementById("q-text").value, 1000);
  const category = sanitizeText(document.getElementById("q-category").value, 100);
  const difficulty = document.getElementById("q-difficulty").value;
  const explanation = sanitizeText(document.getElementById("q-explanation").value, 2000);
  const answer = parseInt(document.getElementById("q-answer").value, 10);
  const options = Array.from(document.querySelectorAll("#options-wrap input"))
    .map(input => sanitizeText(input.value, 300))
    .filter(v => v.length > 0);

  if (!question || options.length < 2) {
    return toast("Provide a question and at least 2 options.", "error");
  }
  if (isNaN(answer) || answer < 0 || answer >= options.length) {
    return toast("Correct answer index is out of range.", "error");
  }

  const data = { question, category, difficulty, explanation, options, answer };

  try {
    if (editingQuestionId) {
      await updateQuestion(editingQuestionId, data);
      toast("Question updated.");
    } else {
      await addQuestion(data);
      toast("Question added.");
    }
    closeModal(refs.qModal);
    await loadQuestions();
    renderQuestionsTable();
    renderDashboardStats();
  } catch {
    toast("Failed to save question.", "error");
  }
}

async function handleDeleteQuestion(id) {
  if (!confirm("Delete this question permanently?")) return;
  try {
    await deleteQuestion(id);
    toast("Question deleted.");
    await loadQuestions();
    renderQuestionsTable();
    renderDashboardStats();
  } catch {
    toast("Failed to delete question.", "error");
  }
}

/* ── CURRENT AFFAIRS TABLE ──────────────────────────────── */
function renderAffairsTable() {
  if (!refs.aTableBody) return;
  clear(refs.aTableBody);
  if (allAffairs.length === 0) {
    refs.aTableBody.appendChild(el("tr", {}, [el("td", { colspan: "4" }, ["No current affairs yet."])]));
    return;
  }
  allAffairs.forEach(a => {
    refs.aTableBody.appendChild(
      el("tr", {}, [
        el("td", {}, [(a.title || "").slice(0, 60)]),
        el("td", {}, [a.category || "—"]),
        el("td", {}, [a.date || "—"]),
        el("td", {}, [
          el("button", { class: "btn btn-sm", onclick: () => openAffairModal(a) }, [icon("edit")]),
          el("button", { class: "btn btn-sm btn-danger", onclick: () => handleDeleteAffair(a.id) }, [icon("trash")])
        ])
      ])
    );
  });
}

function openAffairModal(affair = null) {
  editingAffairId = affair?.id || null;
  document.getElementById("affair-modal-title").textContent = affair ? "Edit Current Affair" : "Add Current Affair";
  document.getElementById("a-title").value = affair?.title || "";
  document.getElementById("a-description").value = affair?.description || "";
  document.getElementById("a-category").value = affair?.category || "";
  document.getElementById("a-date").value = affair?.date || "";
  document.getElementById("a-image").value = affair?.imageUrl || "";
  refs.aModal.classList.remove("hidden");
}

async function handleAffairSubmit(e) {
  e.preventDefault();
  const title = sanitizeText(document.getElementById("a-title").value, 300);
  const description = sanitizeText(document.getElementById("a-description").value, 2000);
  const category = sanitizeText(document.getElementById("a-category").value, 100);
  const date = sanitizeText(document.getElementById("a-date").value, 50);
  const imageUrl = sanitizeText(document.getElementById("a-image").value, 500);

  if (!title || !description) return toast("Title and description are required.", "error");

  const data = { title, description, category, date, imageUrl };

  try {
    if (editingAffairId) {
      await updateCurrentAffair(editingAffairId, data);
      toast("Current affair updated.");
    } else {
      await addCurrentAffair(data);
      toast("Current affair added.");
    }
    closeModal(refs.aModal);
    await loadAffairs();
    renderAffairsTable();
    renderDashboardStats();
  } catch {
    toast("Failed to save current affair.", "error");
  }
}

async function handleDeleteAffair(id) {
  if (!confirm("Delete this current affair permanently?")) return;
  try {
    await deleteCurrentAffair(id);
    toast("Deleted.");
    await loadAffairs();
    renderAffairsTable();
    renderDashboardStats();
  } catch {
    toast("Failed to delete.", "error");
  }
}

function closeModal(modal) {
  modal?.classList.add("hidden");
}
