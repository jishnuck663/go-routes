import { supabase, configured, esc, resolvePhotos, durationLabel, priceLabel, sendSignInLink, checkOwner } from "./lib.js";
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
  packages: [],
  photo: path => path,
  user: null,
  isOwner: false,
  favourites: new Set(),
  savedOnly: false,
  selectedTrip: null
};

const findTrip = id => state.packages.find(trip => trip.id === id);

function placePhoto(place) {
  const key = place.toLowerCase();
  if (siteDestinationPhotos.includes(key)) return "assets/" + key + ".jpg";
  const withPhoto = state.packages.find(trip => trip.destination === place && trip.photos.length);
  return withPhoto ? state.photo(withPhoto.photos[0]) : "assets/hero.jpg";
}

const coverPhoto = trip => (trip.photos.length && state.photo(trip.photos[0])) || placePhoto(trip.destination);

async function loadPackages() {
  if (!configured) {
    state.packages = samplePackages;
    return;
  }
  const { data, error } = await supabase
    .from("travel_packages")
    .select("id,name,destination,region,style,price_from,description,itinerary,photos")
    .eq("published", true)
    .order("created_at");
  if (error) {
    $("#results").textContent = "Packages couldn’t load. Refresh the page to try again.";
    return;
  }
  state.packages = data;
  state.photo = await resolvePhotos(data.flatMap(trip => trip.photos));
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
  if (!configured) return "";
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
  const photos = trip.photos.map(state.photo).filter(Boolean);
  const gallery = photos.length > 1
    ? `<div class="gallery">${photos.map(url => `<img src="${esc(url)}" alt="" loading="lazy">`).join("")}</div>`
    : `<img class="detail-cover" src="${esc(coverPhoto(trip))}" alt="">`;
  $("#detail-content").innerHTML = `
    ${gallery}
    <p class="eyebrow">${esc(durationLabel(trip).toUpperCase())} · FROM KOCHI</p>
    <h2 id="details-title">${esc(trip.name)}</h2><p>${esc(trip.description)}</p>
    ${priceLabel(trip) ? `<p class="price">${esc(priceLabel(trip))}</p>` : ""}
    <h3>Day-by-day itinerary</h3>
    <ol>${trip.itinerary.map(day => `<li>${esc(day)}</li>`).join("")}</ol>
    <div class="detail-actions">
      <button type="button" class="button" data-plan="${esc(trip.id)}">Plan this trip</button>
      ${configured ? `<button type="button" class="outline" data-fav="${esc(trip.id)}" aria-pressed="${state.favourites.has(trip.id)}">
        ${state.favourites.has(trip.id) ? "♥ Saved" : "♡ Save"}</button>` : ""}
    </div>`;
  if (!details.open) details.showModal();
}

// ---- Accounts --------------------------------------------------------------

const PENDING_KEY = "go-routes-pending-action";

function requireSignIn(action, reason) {
  if (state.user) return true;
  // localStorage, because the emailed sign-in link may open in a new tab.
  localStorage.setItem(PENDING_KEY, JSON.stringify({ ...action, at: Date.now() }));
  openSignIn(reason);
  return false;
}

function openSignIn(reason = "Sign in to save packages and send enquiries.") {
  if (details.open) details.close();
  $("#signin-reason").textContent = reason + " We’ll email you a link, so there’s no password to remember.";
  $("#signin-status").textContent = "";
  signin.showModal();
}

function renderAccount() {
  const account = $("#account");
  if (!configured) return;
  if (!state.user) {
    account.innerHTML = `<button type="button" class="link-button" data-signin>Sign in</button>`;
    return;
  }
  account.innerHTML = `
    ${state.isOwner ? `<a href="admin.html" class="link-button">Manage packages</a>` : ""}
    <button type="button" class="link-button" data-show-saved>Saved (${state.favourites.size})</button>
    <button type="button" class="link-button" data-signout>Sign out</button>`;
}

async function loadFavourites() {
  state.favourites = new Set();
  if (!state.user) return;
  const { data } = await supabase.from("favourites").select("package_id");
  state.favourites = new Set((data || []).map(row => row.package_id));
}

async function onUserChange(user) {
  if (user?.id === state.user?.id && state.ready) return;
  state.user = user;
  state.ready = true;
  if (!user) state.savedOnly = false;
  await loadFavourites();
  state.isOwner = await checkOwner(user);
  renderAccount();
  renderTrips();
  if (user) resumePendingAction();
}

function resumePendingAction() {
  const raw = localStorage.getItem(PENDING_KEY);
  localStorage.removeItem(PENDING_KEY);
  if (!raw) return;
  const action = JSON.parse(raw);
  if (Date.now() - action.at > 60 * 60 * 1000) return;
  if (action.type === "favourite") toggleFavourite(action.id, true);
  if (action.type === "enquire") openEnquiry(findTrip(action.id) || null);
}

async function toggleFavourite(id, forceSave = false) {
  if (!findTrip(id)) return;
  if (!requireSignIn({ type: "favourite", id }, "Sign in to save packages you like.")) return;
  const saved = state.favourites.has(id);
  if (saved && forceSave) return;
  const { error } = saved
    ? await supabase.from("favourites").delete().eq("package_id", id).eq("user_id", state.user.id)
    : await supabase.from("favourites").insert({ package_id: id });
  if (error && error.code !== "23505") {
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
  if (configured && !requireSignIn({ type: "enquire", id: trip?.id ?? null }, "Sign in to send an enquiry.")) return;
  if (details.open) details.close();
  state.selectedTrip = trip;
  briefDestination.value = trip?.destination || destination.value || "Help me decide";
  $("#enquiry-title").textContent = trip ? trip.name : "Plan your trip";
  $("#enquiry-intro").textContent = configured
    ? `Tell us about your trip and we’ll reply to ${state.user.email} with a quote.`
    : "Download your trip brief to share with your travel agent.";
  for (const field of document.querySelectorAll("[data-online]")) {
    field.hidden = !configured;
    field.querySelector("input").disabled = !configured;
  }
  $("#brief-submit").textContent = configured ? "Send enquiry" : "Download trip brief";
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
  const { error } = await supabase.from("enquiries").insert({
    package_id: trip?.id ?? null,
    destination: data.get("destination"),
    name: data.get("name").trim(),
    phone: data.get("phone").trim() || null,
    travel_date: data.get("date") || null,
    travellers: Number(data.get("travellers")),
    notes: data.get("notes").trim() || null
  });
  submit.disabled = false;
  if (error) {
    $("#brief-status").textContent = "Your enquiry didn’t send. Check your details and try again.";
    return;
  }
  form.reset();
  submit.disabled = true;
  $("#brief-status").textContent = "Thanks! Your enquiry has been sent. We’ll be in touch soon.";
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
  if (button.hasAttribute("data-signout")) supabase.auth.signOut();
});

clearDestination.addEventListener("click", () => {
  destination.value = "";
  renderTrips();
  packageHeading.focus({ preventScroll: true });
});

$("#finder").addEventListener("submit", event => {
  event.preventDefault();
  state.savedOnly = false;
  renderTrips();
  packageHeading.focus({ preventScroll: true });
  $("#packages").scrollIntoView();
});

$("#brief").addEventListener("submit", event => {
  event.preventDefault();
  if (configured) sendEnquiry(event.currentTarget);
  else downloadBrief(event.currentTarget);
});

$("#signin-form").addEventListener("submit", async event => {
  event.preventDefault();
  const email = new FormData(event.currentTarget).get("email").trim();
  $("#signin-status").textContent = "Sending…";
  const { error } = await sendSignInLink(email);
  $("#signin-status").textContent = error
    ? "We couldn’t send the link. Check the email address and try again."
    : `Check ${email} for your sign-in link. You can close this tab once you’ve opened it.`;
});

// ---- Start -----------------------------------------------------------------

await loadPackages();
renderDestinations();
renderTrips();

if (configured) {
  // Supabase recommends not awaiting other Supabase calls inside this callback.
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => onUserChange(session?.user ?? null), 0);
  });
}
