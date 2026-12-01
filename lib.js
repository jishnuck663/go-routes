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
