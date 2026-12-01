// Customer page: the signed-in customer's own enquiries and whether the team has replied.
import { api, esc, getMe, signOut } from "./lib.js";

const $ = selector => document.querySelector(selector);
const when = value => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const day = value => new Date(value).toLocaleDateString("en-IN", { dateStyle: "medium" });

let user = null;
try { user = await getMe(); } catch { /* treated as signed out */ }

if (!user) {
  location.replace("index.html?signin=enquiries");
} else if (user.isOwner) {
  location.replace("admin.html");
} else {
  $("#account").innerHTML = `
    <span class="signed-in-as">${esc(user.email)}</span>
    <button type="button" class="link-button" id="sign-out">Sign out</button>`;
  $("#sign-out").addEventListener("click", () => signOut().finally(() => location.replace("index.html")));

  try {
    const { enquiries } = await api("enquiries");
    $("#enquiry-status").textContent = enquiries.length
      ? `${enquiries.length} ${enquiries.length === 1 ? "enquiry" : "enquiries"}`
      : "You haven’t sent any enquiries yet. Choose a package and tap “Plan this trip”.";
    $("#enquiry-list").innerHTML = enquiries.map(item => `
      <article class="enquiry ${item.status}">
        <div class="enquiry-head">
          <h2>${esc(item.package_name || item.destination)}</h2>
          <span class="status-pill ${item.status === "replied" ? "live" : ""}">
            ${item.status === "replied" ? "Replied" : "Waiting for reply"}</span>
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
  } catch (error) {
    if (error.status === 401) location.replace("index.html?signin=enquiries");
    else $("#enquiry-status").textContent = "Your enquiries couldn’t load. Refresh the page to try again.";
  }
}
