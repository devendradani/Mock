/* ============================================================
   VanRaksha — utils.js
   XSS-safe DOM builders, toast notifications, debounce.
   Rule: never use innerHTML with dynamic/user-sourced content.
   ============================================================ */

/* ── XSS-SAFE ELEMENT BUILDER ─────────────────────────────
   el('div', {class:'foo', onclick: fn}, ['text', childEl])
   Text strings are inserted via textContent — never parsed as HTML.
*/
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === "class") {
      node.className = val;
    } else if (key === "html") {
      // Explicit escape hatch — only ever use with trusted, static strings (e.g. icon markup)
      node.innerHTML = val;
    } else if (val !== false && val !== null && val !== undefined) {
      node.setAttribute(key, val === true ? "" : val);
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" || typeof child === "number"
      ? document.createTextNode(String(child))
      : child);
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function icon(name, extraClass = "") {
  return el("i", { class: `ti ti-${name} ${extraClass}`.trim() });
}

/* ── TOAST ──────────────────────────────────────────────── */
let toastContainer = null;
function ensureToastContainer() {
  if (!toastContainer) {
    toastContainer = el("div", { class: "toast-container", id: "toast-container" });
    document.body.appendChild(toastContainer);
  }
  return toastContainer;
}

export function toast(message, type = "info", duration = 3000) {
  const container = ensureToastContainer();
  const node = el("div", { class: `toast ${type === "error" ? "error" : ""}` }, [message]);
  container.appendChild(node);
  setTimeout(() => node.remove(), duration);
}

/* ── DEBOUNCE ───────────────────────────────────────────── */
export function debounce(fn, wait = 250) {
  let timeout;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => fn(...args), wait);
  };
}

/* ── ARRAY HELPERS ──────────────────────────────────────── */
export function shuffle(array) {
  const arr = array.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function paginate(array, page, pageSize) {
  const start = (page - 1) * pageSize;
  return array.slice(start, start + pageSize);
}

/* ── BASIC INPUT VALIDATION ────────────────────────────── */
export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
export function sanitizeText(str, maxLen = 2000) {
  return String(str || "").trim().slice(0, maxLen);
}
