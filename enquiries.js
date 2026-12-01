// Customer "My account" page: saved trips, travel history, enquiries and preferences.
// Everything is stored on the account (not in this browser), so it's the same on every device.
import { api, esc, getMe, signOut, photoUrl, durationLabel, customerHeader, wireAccountMenu, wireMobileNav } from "./lib.js";

const $ = selector => document.querySelector(selector);
const when = value => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const day = value => new Date(value).toLocaleDateString("en-IN", { dateStyle: "medium" });

wireMobileNav();

let user = null;
try { user = await getMe(); } catch { /* treated as signed out */ }

const state = { packages: new Map(), favourites: [], history: [], phone: "" };

function renderHeader() {
  $("#account").innerHTML = customerHeader(user, { saved: state.favourites.length, phone: state.phone, onSite: false });
}

const coverPhoto = trip => (trip.photos.length && photoUrl(trip.photos[0])) || "assets/hero.jpg";
const tripLink = trip => "index.html?trip=" + encodeURIComponent(trip.id);

function miniTrip(trip, extra) {
  return `
    <article class="mini-trip">
      <a href="${esc(tripLink(trip))}" tabindex="-1" aria-hidden="true"><img src="${esc(coverPhoto(trip))}" alt="" loading="lazy"></a>
      <div>
        <p class="hint">${esc([trip.destination, durationLabel(trip), trip.style].filter(Boolean).join(" · "))}</p>
        <h3><a href="${esc(tripLink(trip))}">${esc(trip.name)}</a></h3>
        ${extra}
      </div>
    </article>`;
}

function renderSaved() {
  renderHeader();
  const trips = state.favourites.map(id => state.packages.get(id)).filter(Boolean);
  $("#saved-empty").hidden = trips.length > 0;
  $("#saved-list").innerHTML = trips.map(trip => miniTrip(trip, `
    <div class="row"><a class="link-button" href="${esc(tripLink(trip))}">View trip</a>
    <button type="button" class="link-button" data-unsave="${esc(trip.id)}" aria-label="Remove ${esc(trip.name)} from saved">♥ Remove</button></div>`)).join("");
}

function renderHistory() {
  const items = state.history.filter(item => state.packages.has(item.package_id));
  $("#history-empty").hidden = items.length > 0;
  $("#history-clear").hidden = !items.length;
  $("#history-list").innerHTML = items.map(item => miniTrip(state.packages.get(item.package_id),
    `<p class="hint">Viewed ${esc(when(item.viewed_at))}</p>`)).join("");
}

function renderEnquiries(enquiries) {
  $("#enquiry-status").textContent = enquiries.length
    ? `${enquiries.length} ${enquiries.length === 1 ? "enquiry" : "enquiries"}`
    : "You haven’t sent any enquiries yet. Choose a package and tap “Plan this trip”.";
  $("#enquiry-list").innerHTML = enquiries.map(item => `
    <article class="enquiry ${item.status}">
      <div class="enquiry-head">
        <h3>${esc(item.package_name || item.destination)}</h3>
        <span class="status-pill ${item.status === "replied" ? "live" : ""}">
          ${item.status === "replied" ? (item.seen ? "Replied" : "New reply") : "Waiting for reply"}</span>
      </div>
      <p class="hint">Sent ${when(item.created_at)}</p>
      <dl>
        <dt>Destination</dt><dd>${esc(item.destination)}</dd>
        <dt>Travel date</dt><dd>${item.travel_date ? esc(day(item.travel_date)) : "Flexible"}</dd>
        <dt>Travellers</dt><dd>${esc(item.travellers)}</dd>
      </dl>
      ${item.notes ? `<p class="notes">${esc(item.notes)}</p>` : ""}
      <p class="hint">${item.status === "replied"
        ? `We’ve replied to ${esc(user.email)}. Check your email, or your phone if you shared a number.`
        : "We’ll reply by email, or by phone if you shared a number."}</p>
    </article>`).join("");
}

function renderPreferences(preferences) {
  const form = $("#preferences-form");
  const places = [...new Set([...state.packages.values()].map(trip => trip.destination))];
  const select = $("#pref-destination");
  select.length = 1;
  for (const place of places) select.add(new Option(place, place));
  if (preferences.destination && !places.includes(preferences.destination)) {
    select.add(new Option(preferences.destination, preferences.destination));
  }
  form.elements.destination.value = preferences.destination || "";
  form.elements.style.value = preferences.style || "";
  form.elements.travellers.value = preferences.travellers || "";
  form.elements.phone.value = preferences.phone || "";
}

function signedOut() {
  location.replace("index.html?signin=enquiries");
}

if (!user) {
  signedOut();
} else if (user.isOwner) {
  location.replace("admin.html");
} else {
  renderHeader();
  wireAccountMenu();
  document.addEventListener("click", event => {
    if (event.target.closest("[data-signout]")) signOut().finally(() => location.replace("index.html"));
  });
  api("site").then(({ contact }) => {
    state.phone = contact.phone || contact.whatsapp || "";
    renderHeader();
  }).catch(() => { /* the call button is optional */ });
  if (user.name) $("#account-title").textContent = `Hi, ${user.name.split(" ")[0]}`;

  try {
    const [packages, favourites, history, enquiries, preferences] = await Promise.all([
      api("packages"), api("favourites"), api("history"), api("enquiries"), api("preferences")
    ]);
    for (const trip of packages.packages) state.packages.set(trip.id, trip);
    state.favourites = favourites.favourites;
    state.history = history.history;
    $("#account-status").hidden = true;
    renderSaved();
    renderHistory();
    renderEnquiries(enquiries.enquiries);
    // Seeing the list counts as reading the replies: clear the dot on the account menu.
    if (user.unreadReplies) {
      api("enquiries/seen", { method: "POST" }).then(() => {
        user.unreadReplies = 0;
        renderHeader();
      }).catch(() => {});
    }
    renderPreferences(preferences.preferences);
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  } catch (error) {
    if (error.status === 401) signedOut();
    else $("#account-status").textContent = "Your account couldn’t load. Refresh the page to try again.";
  }

  document.addEventListener("click", async event => {
    const unsave = event.target.closest("[data-unsave]");
    if (unsave) {
      unsave.disabled = true;
      try {
        await api("favourites/" + encodeURIComponent(unsave.dataset.unsave), { method: "DELETE" });
        state.favourites = state.favourites.filter(id => id !== unsave.dataset.unsave);
        renderSaved();
      } catch (error) {
        if (error.status === 401) return signedOut();
        unsave.disabled = false;
        alert("We couldn’t update your saved trips. Please try again.");
      }
    }
  });

  $("#history-clear").addEventListener("click", async () => {
    if (!confirm("Clear the trips you’ve viewed?")) return;
    try {
      await api("history", { method: "DELETE" });
      state.history = [];
      renderHistory();
    } catch (error) {
      if (error.status === 401) return signedOut();
      alert("We couldn’t clear your history. Please try again.");
    }
  });

  $("#preferences-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    $("#preferences-status").textContent = "Saving…";
    try {
      const { preferences } = await api("preferences", {
        method: "PUT",
        body: {
          destination: form.elements.destination.value,
          style: form.elements.style.value,
          travellers: form.elements.travellers.value ? Number(form.elements.travellers.value) : null,
          phone: form.elements.phone.value.trim()
        }
      });
      renderPreferences(preferences);
      $("#preferences-status").textContent = "Saved. Your next trip search starts from these.";
    } catch (error) {
      if (error.status === 401) return signedOut();
      $("#preferences-status").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}
