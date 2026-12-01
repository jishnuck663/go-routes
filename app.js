import { api, esc, photoUrl, durationLabel, priceLabel, getMe, signOut, wireAccountForm, whatsappLink, customerHeader, wireAccountMenu, wireMobileNav, formatPhone } from "./lib.js";
import { samplePackages } from "./samples.js";

const $ = selector => document.querySelector(selector);
const siteDestinationPhotos = ["bali", "thailand", "maldives", "vietnam", "rajasthan", "kashmir", "varanasi"];

const destination = $("#destination");
const travelStyle = $("#travel-style");
const briefDestination = $("#brief-destination");
const details = $("#details");
const enquiry = $("#enquiry");
const signin = $("#signin");
const filterButtons = document.querySelectorAll("[data-filter]");
const savedButton = $("[data-saved]");
const packageHeading = $("#package-heading");
const activeDestination = $("#active-destination");
const clearDestination = $("#clear-destination");

const state = {
  online: false, // true when the API is reachable; false shows built-in samples without accounts
  packages: [],
  user: null,
  favourites: new Set(),
  savedOnly: false,
  selectedTrip: null,
  contact: {},
  preferences: {}, // saved to the customer's account: destination, style, travellers, phone
  pendingAction: null
};

const findTrip = id => state.packages.find(trip => trip.id === id);

function placePhoto(place) {
  const key = place.toLowerCase();
  if (siteDestinationPhotos.includes(key)) return "assets/" + key + ".jpg";
  const withPhoto = state.packages.find(trip => trip.destination === place && trip.photos.length);
  return withPhoto ? photoUrl(withPhoto.photos[0]) : "assets/hero.jpg";
}

const coverPhoto = trip => (trip.photos.length && photoUrl(trip.photos[0])) || placePhoto(trip.destination);

async function loadPackages() {
  try {
    state.packages = (await api("packages")).packages;
    state.online = true;
  } catch {
    state.packages = samplePackages;
    state.online = false;
  }
}

function renderDestinations() {
  const places = new Map();
  for (const trip of state.packages) {
    if (!places.has(trip.destination)) places.set(trip.destination, { region: trip.region, count: 0 });
    places.get(trip.destination).count++;
  }
  const card = ([place, { count }]) => `
    <a href="#packages" class="destination-card" data-browse data-place="${esc(place)}">
      <img src="${esc(placePhoto(place))}" alt="" loading="lazy">
      <span><strong>${esc(place)}</strong><small>${count} ${count === 1 ? "package" : "packages"}</small></span>
    </a>`;
  const entries = [...places];
  const international = entries.filter(([, info]) => info.region !== "India");
  const india = entries.filter(([, info]) => info.region === "India");
  $("#international-destinations").innerHTML = international.map(card).join("");
  $("#indian-destinations").innerHTML = india.map(card).join("");
  $("#international-destinations").parentElement.hidden = !international.length;
  $("#indian-destinations").parentElement.hidden = !india.length;

  const current = destination.value;
  destination.length = 1;
  briefDestination.length = 0;
  for (const place of places.keys()) {
    destination.add(new Option(place, place));
    briefDestination.add(new Option(place, place));
  }
  briefDestination.add(new Option("Help me decide", "Help me decide"));
  destination.value = places.has(current) ? current : "";
}

function favouriteButton(trip) {
  if (!state.online) return "";
  const saved = state.favourites.has(trip.id);
  return `<button type="button" class="fav" data-fav="${esc(trip.id)}" aria-pressed="${saved}"
    aria-label="${saved ? "Remove from saved" : "Save"}: ${esc(trip.name)}">${saved ? "♥" : "♡"}</button>`;
}

function renderTrips() {
  const place = destination.value;
  const style = travelStyle.value;
  const matching = state.packages.filter(trip =>
    (!place || trip.destination === place) &&
    (!style || trip.style === style) &&
    (!state.savedOnly || state.favourites.has(trip.id)));
  for (const button of filterButtons) {
    button.setAttribute("aria-pressed", String(!state.savedOnly && button.dataset.filter === style));
  }
  savedButton.hidden = !state.user;
  savedButton.setAttribute("aria-pressed", String(state.savedOnly));
  savedButton.textContent = `♥ Saved (${state.favourites.size})`;
  packageHeading.textContent = state.savedOnly ? "Your saved packages"
    : place === "Bali" && style === "Honeymoon" ? "Bali couple packages"
    : place ? place + " tour packages" : "Tour packages";
  activeDestination.hidden = !place;
  clearDestination.textContent = place + " ×";
  clearDestination.setAttribute("aria-label", "Clear " + place + " destination filter");
  const count = matching.length;
  $("#results").textContent = count
    ? count + (count === 1 ? " trip" : " trips") + (place ? " in " + place : "")
    : state.savedOnly ? "You haven’t saved any packages yet. Tap ♡ on a package to save it."
    : "No trips match these filters. Try another destination or travel style.";
  $("#package-grid").innerHTML = matching.map(trip => `
    <article class="package-card">
      <div class="card-photo"><img src="${esc(coverPhoto(trip))}" alt="" loading="lazy">${favouriteButton(trip)}</div>
      <div class="card-copy">
        <p>${esc([trip.destination, durationLabel(trip), trip.style].filter(Boolean).join(" · "))}</p>
        <h3>${esc(trip.name)}</h3><p>${esc(trip.description)}</p>
        ${priceLabel(trip) ? `<p class="price">${esc(priceLabel(trip))}</p>` : ""}
        <button type="button" class="outline" data-trip="${esc(trip.id)}">View itinerary</button>
      </div>
    </article>`).join("");
}

function showDetails(trip) {
  const photos = trip.photos.map(photoUrl).filter(Boolean);
  const gallery = photos.length > 1
    ? `<div class="gallery">${photos.map(url => `<img src="${esc(url)}" alt="" loading="lazy">`).join("")}</div>`
    : `<img class="detail-cover" src="${esc(coverPhoto(trip))}" alt="">`;
  const saved = state.favourites.has(trip.id);
  $("#detail-content").innerHTML = `
    ${gallery}
    <p class="eyebrow">${esc(durationLabel(trip).toUpperCase())} · FROM KOCHI</p>
    <h2 id="details-title">${esc(trip.name)}</h2><p>${esc(trip.description)}</p>
    ${priceLabel(trip) ? `<p class="price">${esc(priceLabel(trip))}</p>` : ""}
    <h3>Day-by-day itinerary</h3>
    <ol>${trip.itinerary.map(day => `<li>${esc(day)}</li>`).join("")}</ol>
    <div class="detail-actions">
      <button type="button" class="button" data-plan="${esc(trip.id)}">Plan this trip</button>
      ${state.contact.whatsapp ? `<a class="outline whatsapp-link" target="_blank" rel="noopener"
        href="${esc(whatsappLink(state.contact.whatsapp, `Hi Go Routes! I'm interested in "${trip.name}" (${durationLabel(trip)}). Could you share more details and a quote?`))}">WhatsApp us about this trip</a>` : ""}
      ${state.online ? `<button type="button" class="outline" data-fav="${esc(trip.id)}" aria-pressed="${saved}">
        ${saved ? "♥ Saved" : "♡ Save"}</button>` : ""}
    </div>`;
  if (!details.open) details.showModal();
  recordView(trip);
}

// Travel history: remembered on the account so "My account" shows it on any device.
function recordView(trip) {
  if (!state.online || !state.user || state.user.isOwner) return;
  api("history/" + encodeURIComponent(trip.id), { method: "PUT" }).catch(() => { /* history is optional */ });
}

// ---- Accounts --------------------------------------------------------------

function requireSignIn(action, reason) {
  if (state.user) return true;
  state.pendingAction = action;
  openSignIn(reason);
  return false;
}

function openSignIn(reason = "Sign in to save packages and send enquiries.") {
  if (details.open) details.close();
  accountForm.setMode("signin");
  showForgot(false);
  $("#signin-reason").textContent = reason + " New here? Creating an account takes a few seconds.";
  signin.showModal();
}

// ---- Forgot password (no email: the team sends a reset link, or owners use a recovery code) ----

function showForgot(open) {
  $("#forgot-panel").hidden = !open;
  $("#signin-form").hidden = open;
  $("#forgot-open").hidden = open;
  $("#signin-reason").hidden = open;
  $("#signin-title").textContent = open ? "Forgot password" : "Sign in";
  if (open) {
    for (const id of ["#forgot-status", "#recover-status"]) $(id).textContent = "";
    $("#forgot-whatsapp").hidden = true;
    $("#forgot-form").elements.email.value = $("#signin-form").elements.email.value;
    $("#forgot-form").elements.email.focus();
  }
}

$("#forgot-open").addEventListener("click", () => showForgot(true));
$("#forgot-back").addEventListener("click", () => showForgot(false));

$("#forgot-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = form.elements.email.value.trim();
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  $("#forgot-status").textContent = "Sending…";
  try {
    await api("password-help", { method: "POST", body: { email } });
    $("#forgot-status").textContent = state.mail
      ? `If ${email} has an account, we’ve emailed it a reset link. Check your inbox (and spam folder). It can take a minute.`
      : `Thanks. If ${email} has an account, the Go Routes team will send you a reset link.`;
    if (state.contact.whatsapp) {
      $("#forgot-whatsapp").href = whatsappLink(state.contact.whatsapp,
        `Hi Go Routes! I forgot my password for ${email}. Could you send me a reset link?`);
      $("#forgot-whatsapp").hidden = false;
    }
  } catch (error) {
    $("#forgot-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// Signing in after a password reset or recovery: owners go to the dashboard, customers stay here.
async function afterPasswordReset(user, dialog) {
  if (user.isOwner) {
    location.href = "admin.html";
    return;
  }
  dialog.close();
  await setUser(user);
}

$("#recover-form").addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  $("#recover-status").textContent = "Checking…";
  try {
    const { user } = await api("recover", {
      method: "POST",
      body: { email: data.get("email").trim(), code: data.get("code"), password: data.get("password") }
    });
    $("#recover-status").textContent = "Password changed.";
    await afterPasswordReset(user, signin);
  } catch (error) {
    $("#recover-status").textContent = error.message;
  }
});

const resetDialog = $("#reset-dialog");
let resetToken = null;

$("#reset-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  $("#reset-status").textContent = "Saving…";
  try {
    const { user } = await api("password-reset", {
      method: "POST",
      body: { token: resetToken, password: form.elements.password.value }
    });
    form.reset();
    $("#reset-status").textContent = "";
    await afterPasswordReset(user, resetDialog);
  } catch (error) {
    $("#reset-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function renderAccount() {
  const account = $("#account");
  if (!state.online) {
    account.innerHTML = "";
    return;
  }
  if (state.user?.isOwner) {
    account.innerHTML = `<a href="admin.html" class="link-button">Owner dashboard</a>
       <button type="button" class="link-button" data-signout>Sign out</button>`;
    return;
  }
  account.innerHTML = customerHeader(state.user, {
    saved: state.favourites.size,
    phone: state.contact.phone || state.contact.whatsapp || ""
  });
}
wireAccountMenu();
wireMobileNav();

async function loadFavourites() {
  state.favourites = new Set();
  if (!state.user) return;
  try {
    state.favourites = new Set((await api("favourites")).favourites);
  } catch { /* favourites are optional; keep browsing working */ }
}

async function loadPreferences() {
  state.preferences = {};
  if (!state.user || state.user.isOwner) return;
  try {
    state.preferences = (await api("preferences")).preferences;
  } catch { /* preferences are optional */ }
}

// Start the finder from the customer's saved destination and style, unless they already picked something.
function applyPreferences() {
  const { destination: place, style } = state.preferences;
  if (destination.value || travelStyle.value || state.savedOnly) return;
  if (place && [...destination.options].some(option => option.value === place)) destination.value = place;
  if (style) travelStyle.value = style;
}

async function savePreferences(changes) {
  if (!state.online || !state.user || state.user.isOwner) return;
  const next = { ...state.preferences, ...changes };
  if (JSON.stringify(next) === JSON.stringify(state.preferences)) return;
  state.preferences = next;
  try {
    state.preferences = (await api("preferences", { method: "PUT", body: next })).preferences;
  } catch { /* keep browsing working */ }
}

async function setUser(user) {
  // Sign-in returns the basic account; /api/me adds the unread-reply count for the account menu.
  if (user && !user.isOwner && user.unreadReplies === undefined) {
    try { user = (await getMe()) || user; } catch { /* the dot is optional */ }
  }
  state.user = user;
  if (!user) state.savedOnly = false;
  await Promise.all([loadFavourites(), loadPreferences()]);
  renderAccount();
  renderTrips();
}

// One sign-in for everyone: owners go to their dashboard, customers stay on the website.
const accountForm = wireAccountForm($("#signin-form"), $("#signin-status"), async user => {
  if (user.isOwner) {
    location.href = "admin.html";
    return;
  }
  signin.close();
  await setUser(user);
  const action = state.pendingAction;
  state.pendingAction = null;
  if (action?.type === "go") location.href = action.url;
  if (action?.type === "favourite") toggleFavourite(action.id, true);
  if (action?.type === "enquire") openEnquiry(findTrip(action.id) || null);
});

signin.addEventListener("close", () => {
  if (!state.user) state.pendingAction = null;
});

async function toggleFavourite(id, forceSave = false) {
  if (!findTrip(id)) return;
  if (!requireSignIn({ type: "favourite", id }, "Sign in to save packages you like.")) return;
  const saved = state.favourites.has(id);
  if (saved && forceSave) return;
  try {
    await api("favourites/" + encodeURIComponent(id), { method: saved ? "DELETE" : "PUT" });
  } catch (error) {
    if (error.status === 401) return setUser(null).then(() => requireSignIn({ type: "favourite", id }, "Please sign in again."));
    alert("We couldn’t update your saved packages. Please try again.");
    return;
  }
  if (saved) state.favourites.delete(id); else state.favourites.add(id);
  renderAccount();
  renderTrips();
  if (details.open) showDetails(findTrip(id));
}

// ---- Enquiries -------------------------------------------------------------

function openEnquiry(trip) {
  if (state.online && !requireSignIn({ type: "enquire", id: trip?.id ?? null }, "Sign in to send an enquiry.")) return;
  if (details.open) details.close();
  state.selectedTrip = trip;
  const saved = state.preferences;
  const preferred = [...briefDestination.options].some(option => option.value === saved.destination) ? saved.destination : "";
  briefDestination.value = trip?.destination || destination.value || preferred || "Help me decide";
  $("#enquiry-title").textContent = trip ? trip.name : "Plan your trip";
  $("#enquiry-intro").textContent = state.online
    ? `Tell us about your trip and we’ll reply to ${state.user.email} with a quote.`
    : "Download your trip brief to share with your travel agent.";
  for (const field of document.querySelectorAll("[data-online]")) {
    field.hidden = !state.online;
    field.querySelector("input").disabled = !state.online;
  }
  const fields = $("#brief").elements;
  if (state.online && !fields.name.value) fields.name.value = state.user.name || "";
  if (state.online && !fields.phone.value && saved.phone) fields.phone.value = saved.phone;
  if (saved.travellers && fields.travellers.value === fields.travellers.defaultValue) fields.travellers.value = saved.travellers;
  $("#brief-submit").textContent = state.online ? "Send enquiry" : "Download trip brief";
  $("#brief-submit").disabled = false;
  $("#brief-status").textContent = "";
  enquiry.showModal();
}

async function sendEnquiry(form) {
  const data = new FormData(form);
  const submit = $("#brief-submit");
  submit.disabled = true;
  $("#brief-status").textContent = "Sending…";
  const trip = state.selectedTrip?.destination === data.get("destination") ? state.selectedTrip : null;
  try {
    await api("enquiries", {
      method: "POST",
      body: {
        package_id: trip?.id ?? null,
        destination: data.get("destination"),
        name: data.get("name").trim(),
        phone: data.get("phone").trim(),
        travel_date: data.get("date") || null,
        travellers: Number(data.get("travellers")),
        notes: data.get("notes").trim()
      }
    });
  } catch (error) {
    submit.disabled = false;
    $("#brief-status").textContent = error.status === 401
      ? "Your session has ended. Please sign in again."
      : error.message;
    return;
  }
  savePreferences({ phone: data.get("phone").trim() || state.preferences.phone || "", travellers: Number(data.get("travellers")) });
  form.reset();
  submit.disabled = true; // re-enabled when the form is opened again, to avoid double sends
  $("#brief-status").innerHTML = `Thanks! Your enquiry has been sent. We’ll be in touch soon.
    <a href="enquiries.html#enquiries">See your enquiries</a>`;
}

function downloadBrief(form) {
  const data = new FormData(form);
  const lines = [
    "Go Routes | Trip brief",
    "Departure city: Kochi, India",
    "Destination: " + data.get("destination"),
    "Preferred date: " + (data.get("date") || "Flexible"),
    "Travellers: " + data.get("travellers")
  ];
  if (state.selectedTrip) lines.push("Sample itinerary: " + state.selectedTrip.name);
  if (data.get("notes").trim()) lines.push("", "Trip preferences", data.get("notes").trim());
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "go-routes-trip-brief.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("#brief-status").textContent = "Your trip brief is ready to share.";
}

// ---- Events ----------------------------------------------------------------

briefDestination.addEventListener("change", () => {
  if (state.selectedTrip?.destination !== briefDestination.value) state.selectedTrip = null;
});

document.addEventListener("click", event => {
  const browse = event.target.closest("[data-browse]");
  if (browse) {
    destination.value = browse.dataset.place || "";
    travelStyle.value = browse.dataset.style || "";
    state.savedOnly = false;
    renderTrips();
    packageHeading.focus({ preventScroll: true });
    return;
  }

  const button = event.target.closest("button");
  if (!button) return;

  if (button.hasAttribute("data-enquire")) openEnquiry(null);
  if (button.hasAttribute("data-filter")) {
    travelStyle.value = button.dataset.filter;
    state.savedOnly = false;
    renderTrips();
  }
  if (button.hasAttribute("data-saved") || button.hasAttribute("data-show-saved")) {
    state.savedOnly = button.hasAttribute("data-show-saved") || !state.savedOnly;
    if (state.savedOnly) destination.value = travelStyle.value = "";
    renderTrips();
    if (button.hasAttribute("data-show-saved")) $("#packages").scrollIntoView();
  }
  if (button.dataset.trip) showDetails(findTrip(button.dataset.trip));
  if (button.dataset.plan) openEnquiry(findTrip(button.dataset.plan));
  if (button.dataset.fav) toggleFavourite(button.dataset.fav);
  if (button.hasAttribute("data-signin")) openSignIn();
  if (button.hasAttribute("data-signout")) signOut().finally(() => setUser(null));
});

clearDestination.addEventListener("click", () => {
  destination.value = "";
  renderTrips();
  packageHeading.focus({ preventScroll: true });
});

$("#finder").addEventListener("submit", event => {
  event.preventDefault();
  state.savedOnly = false;
  savePreferences({ destination: destination.value, style: travelStyle.value });
  renderTrips();
  packageHeading.focus({ preventScroll: true });
  $("#packages").scrollIntoView();
});

$("#brief").addEventListener("submit", event => {
  event.preventDefault();
  if (state.online) sendEnquiry(event.currentTarget);
  else downloadBrief(event.currentTarget);
});

// ---- Contact details (edited by the owner in the dashboard) ------------------

const digits = number => number.replace(/[^\d+]/g, "");

function renderContact(contact) {
  state.contact = contact;
  renderAccount(); // shows the call button in the header
  const { phone, whatsapp, email, address, hours } = contact;
  if (!phone && !whatsapp && !email && !address) return;
  const actions = [
    phone && `<a class="outline" href="tel:${esc(digits(phone))}">📞 Call ${esc(formatPhone(phone))}</a>`,
    whatsapp && `<a class="outline" href="https://wa.me/${esc(digits(whatsapp).replace("+", ""))}" target="_blank" rel="noopener">WhatsApp us</a>`,
    email && `<a class="outline" href="mailto:${esc(email)}">Email us</a>`
  ].filter(Boolean).join("");
  $("#contact").innerHTML = `
    <h3>Talk to us</h3>
    ${actions ? `<div class="contact-actions">${actions}</div>` : ""}
    ${address ? `<p>${esc(address).replace(/\n/g, "<br>")}</p>` : ""}
    ${hours ? `<p>${esc(hours)}</p>` : ""}`;
  $("#contact").hidden = false;
  $("#footer-contact").innerHTML = [
    phone && `<a href="tel:${esc(digits(phone))}">${esc(formatPhone(phone))}</a>`,
    email && `<a href="mailto:${esc(email)}">${esc(email)}</a>`,
    address && `<span>${esc(address.replace(/\s*\n\s*/g, ", "))}</span>`
  ].filter(Boolean).join("");
  $("#footer-contact").hidden = false;
}

// ---- Start -----------------------------------------------------------------

await loadPackages();
renderDestinations();
renderTrips();
if (state.online) {
  api("site").then(({ contact, mail }) => {
    state.mail = Boolean(mail);
    renderContact(contact);
  }).catch(() => { /* contact details are optional */ });
  let user = null;
  try { user = await getMe(); } catch { /* treat as signed out */ }
  await setUser(user);
  if (!location.hash || location.hash === "#packages") {
    applyPreferences();
    renderTrips();
  }

  // Other pages send signed-out visitors here: ?signin=1 opens sign-in, ?signin=enquiries also returns them afterwards.
  const params = new URLSearchParams(location.search);
  // Reset link from the team: /?reset=<token>
  const reset = params.get("reset");
  if (reset) {
    history.replaceState(null, "", location.pathname + location.hash);
    resetToken = reset;
    resetDialog.showModal();
  }
  // "My account" links to a trip with ?trip=<id>
  const tripLink = findTrip(params.get("trip") || "");
  if (tripLink) {
    history.replaceState(null, "", location.pathname + location.hash);
    showDetails(tripLink);
  }
  const signinFor = params.get("signin");
  if (signinFor !== null) {
    history.replaceState(null, "", location.pathname + location.hash);
    if (user?.isOwner) location.replace("admin.html");
    else if (user && signinFor === "enquiries") location.replace("enquiries.html");
    else if (!user) {
      if (signinFor === "enquiries") state.pendingAction = { type: "go", url: "enquiries.html" };
      openSignIn(signinFor === "enquiries" ? "Sign in to see your account." : "Sign in to your account.");
    }
  }
}
