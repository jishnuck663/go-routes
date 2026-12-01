// Shared helpers for the public site and the owner dashboard. Talks to the Worker API under /api/.

export const STYLES = ["Honeymoon", "Family", "Adventure", "Pilgrimage"];

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = "GET", body, headers = {} } = {}) {
  const options = { method, headers: { ...headers }, credentials: "same-origin" };
  if (method !== "GET") options.headers["x-go-routes"] = "1";
  if (body instanceof Blob) {
    options.body = body;
    options.headers["content-type"] = body.type;
  } else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers["content-type"] = "application/json";
  }
  // Reads (GET) are retried twice on network or server errors, so one brief hiccup doesn't hide
  // sign-in, chat or packages. Changes (POST/PUT/...) are never retried, so nothing is sent twice.
  const attempts = method === "GET" ? 3 : 1;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch("/api/" + path, options);
    } catch {
      if (attempt < attempts) { await wait(attempt); continue; }
      throw new ApiError(0, "You seem to be offline. Check your connection and try again.");
    }
    if (response.status >= 500 && attempt < attempts) { await wait(attempt); continue; }
    const data = (response.headers.get("content-type") || "").includes("application/json") ? await response.json() : null;
    if (!response.ok || !data) throw new ApiError(response.status, data?.error || "Something went wrong. Please try again.");
    return data;
  }
}

const wait = attempt => new Promise(resolve => setTimeout(resolve, attempt * 400));

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = value => String(value ?? "").replace(/[&<>"']/g, c => entities[c]);

export const whatsappLink = (number, text) =>
  "https://wa.me/" + number.replace(/[^\d]/g, "") + "?text=" + encodeURIComponent(text);

export const isSitePhoto = path => path.startsWith("assets/");
export const photoUrl = path => (!path ? "" : isSitePhoto(path) ? path : "/api/photos/" + path);

export function durationLabel(pkg) {
  const days = pkg.itinerary.length;
  if (!days) return "";
  return days === 1 ? "1 day" : `${days - 1} ${days === 2 ? "night" : "nights"} / ${days} days`;
}

export const priceLabel = pkg =>
  pkg.price_from ? "From ₹" + pkg.price_from.toLocaleString("en-IN") + " per person" : "";

export const getMe = async () => (await api("me")).user;
export const signIn = (email, password) => api("login", { method: "POST", body: { email, password } }).then(d => d.user);
export const register = (name, email, password) => api("register", { method: "POST", body: { name, email, password } }).then(d => d.user);
export const signOut = () => api("logout", { method: "POST" });

// Sign-in / create-account form shared by both pages. `form` contains name, email, password inputs
// and a [data-mode] toggle button; calls onSignedIn(user) on success.
export function wireAccountForm(form, status, onSignedIn) {
  let mode = "signin";
  const nameField = form.querySelector("[data-name-field]");
  const submit = form.querySelector("[type=submit]");
  const toggle = form.querySelector("[data-mode]");
  const setMode = next => {
    mode = next;
    nameField.hidden = mode === "signin";
    nameField.querySelector("input").required = mode === "register";
    form.elements.password.autocomplete = mode === "signin" ? "current-password" : "new-password";
    form.elements.password.minLength = mode === "register" ? 8 : 0;
    submit.textContent = mode === "signin" ? "Sign in" : "Create account";
    toggle.textContent = mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in";
    status.textContent = "";
  };
  toggle.addEventListener("click", () => setMode(mode === "signin" ? "register" : "signin"));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = new FormData(form);
    submit.disabled = true;
    status.textContent = mode === "signin" ? "Signing in…" : "Creating your account…";
    try {
      const user = mode === "signin"
        ? await signIn(data.get("email").trim(), data.get("password"))
        : await register(data.get("name").trim(), data.get("email").trim(), data.get("password"));
      form.reset();
      status.textContent = "";
      onSignedIn(user);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  setMode("signin");
  return { setMode };
}

// ---- Customer header: call button, saved heart, account menu (shared by the website and My account) ----

const PHONE_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>`;
const HEART_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.4.7-1.2 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z"/></svg>`;

// "+918129932841" → "+91 81299 32841" (Indian mobiles); other numbers are shown as entered.
export function formatPhone(number) {
  const value = String(number || "").trim();
  const digits = value.replace(/[^\d]/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 10 ? digits : "";
  return local && /^[6-9]/.test(local) ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : value;
}

export const telLink = number => "tel:" + String(number).replace(/[^\d+]/g, "");

// Returns the header HTML. `onSite` is true on the main website, where Saved filters the package list in place.
export function customerHeader(user, { saved = 0, phone = "", onSite = true } = {}) {
  const shown = formatPhone(phone);
  const call = phone
    ? `<a class="icon-button call-button" href="${esc(telLink(phone))}" title="Call us: ${esc(shown)}" aria-label="Call us on ${esc(shown)}">${PHONE_ICON}<span class="call-number">${esc(shown)}</span></a>`
    : "";
  if (!user) return `${call}<button type="button" class="link-button" data-signin>Sign in</button>`;
  const unread = user.unreadReplies || 0;
  const first = (user.name || user.email).trim().split(/\s+/)[0];
  const savedLabel = `Saved trips (${saved})`;
  const heart = onSite
    ? `<button type="button" class="icon-button heart-button" data-show-saved title="${savedLabel}" aria-label="${savedLabel}">${HEART_ICON}${saved ? `<span class="count">${saved}</span>` : ""}</button>`
    : `<a class="icon-button heart-button" href="#saved" title="${savedLabel}" aria-label="${savedLabel}">${HEART_ICON}${saved ? `<span class="count">${saved}</span>` : ""}</a>`;
  const page = onSite ? "enquiries.html" : "";
  return `${call}${heart}
    <div class="account-menu">
      <button type="button" class="account-button" aria-haspopup="true" aria-expanded="false" aria-controls="account-menu-list"
        aria-label="Account menu for ${esc(first)}${unread ? `, ${unread} new ${unread === 1 ? "reply" : "replies"}` : ""}">
        <span class="avatar" aria-hidden="true">${esc(first.charAt(0).toUpperCase())}</span>
        <span class="account-name">${esc(first)}</span><span class="caret" aria-hidden="true">▾</span>
        ${unread ? `<span class="unread-dot" aria-hidden="true"></span>` : ""}
      </button>
      <div class="account-menu-list" id="account-menu-list" hidden>
        <p class="menu-email">${esc(user.email)}</p>
        <a href="${page || "#"}">My account</a>
        ${onSite ? `<button type="button" data-show-saved>♥ Saved trips (${saved})</button>` : `<a href="#saved">♥ Saved trips (${saved})</a>`}
        <a href="${page}#history">Recently viewed</a>
        <a href="${page}#enquiries">My enquiries${unread ? ` <span class="badge">${unread} new</span>` : ""}</a>
        <a href="${page}#preferences">Preferences</a>
        <button type="button" data-signout>Sign out</button>
      </div>
    </div>`;
}

// Opens and closes the account menu (click, Escape, clicking elsewhere). Call once per page.
export function wireAccountMenu() {
  const close = (focus = false) => {
    const button = document.querySelector(".account-button");
    const list = document.querySelector(".account-menu-list");
    if (!list || list.hidden) return;
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus();
  };
  document.addEventListener("click", event => {
    const button = event.target.closest(".account-button");
    if (button) {
      const list = document.querySelector(".account-menu-list");
      list.hidden = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
      // Keyboard users (Enter/Space: detail 0) land on the first item; mouse users keep focus on the button.
      if (!list.hidden && event.detail === 0) list.querySelector("a,button")?.focus();
      return;
    }
    if (event.target.closest(".account-menu-list a, .account-menu-list button") || !event.target.closest(".account-menu")) close();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") close(true);
  });
}

// ---- Phone menu (☰): shows the main links on small screens. Call once per page. ----
export function wireMobileNav() {
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.querySelector("#main-nav");
  if (!toggle || !nav) return;
  const setOpen = (open, focusToggle = false) => {
    nav.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    if (focusToggle) toggle.focus();
  };
  toggle.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
  // Choosing a link closes the menu; so do Escape and tapping outside.
  nav.addEventListener("click", event => {
    if (event.target.closest("a,button")) setOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav.classList.contains("open")) setOpen(false, true);
  });
  document.addEventListener("click", event => {
    if (nav.classList.contains("open") && !event.target.closest("#main-nav, .menu-toggle")) setOpen(false);
  });
  // Rotating to a wide screen shouldn't leave the panel stuck open.
  matchMedia("(min-width: 701px)").addEventListener("change", event => { if (event.matches) setOpen(false); });
}
