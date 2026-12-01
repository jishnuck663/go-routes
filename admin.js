import { api, esc, photoUrl, durationLabel, priceLabel, getMe, signOut, wireMobileNav } from "./lib.js";

wireMobileNav();

const $ = selector => document.querySelector(selector);
const MAX_PHOTOS = 12;
const MAX_EDGE = 2000;

const editor = $("#editor");
const state = {
  user: null,
  packages: [],
  editing: null, // { id, isNew, published, photos: [{ path } | { file, url }] }
  dirty: false,
  busy: false
};

function show(view) {
  for (const id of ["view-message", "view-setup", "view-dashboard"]) $("#" + id).hidden = id !== view;
}

function showMessage(title, html) {
  $("#message-title").textContent = title;
  $("#message-body").innerHTML = html;
  show("view-message");
}

// ---- Access ------------------------------------------------------------------

async function route(user) {
  state.user = user;
  $("#account").innerHTML = user
    ? `<span class="signed-in-as">${esc(user.email)}</span><button type="button" class="link-button" id="sign-out">Sign out</button>`
    : "";
  // While the site has no owner, offer first-time setup instead of sign-in.
  if (!user?.isOwner && (await api("setup")).needsOwner) {
    if (user) $("#setup-form").elements.email.value = user.email;
    return show("view-setup");
  }
  // Everyone signs in on the website; customers are sent back to it.
  if (!user) return location.replace("index.html?signin=1");
  if (!user.isOwner) return location.replace("index.html");
  show("view-dashboard");
  await Promise.all([loadPackages(), loadEnquiries(), loadContact(), loadTeam(), loadPasswordHelp(), loadRecoveryStatus(), loadMailStatus()]);
}

$("#setup-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  $("#setup-status").textContent = "Creating the owner account…";
  try {
    const { user } = await api("setup", {
      method: "POST",
      body: { name: data.get("name").trim(), email: data.get("email").trim(), password: data.get("password") }
    });
    form.reset();
    $("#setup-status").textContent = "";
    await route(user);
  } catch (error) {
    $("#setup-status").textContent = error.message;
    if (error.status === 409) setTimeout(() => location.reload(), 2500);
  } finally {
    button.disabled = false;
  }
});

document.addEventListener("click", event => {
  if (event.target.closest("#sign-out")) {
    if (state.dirty && !confirm("You have unsaved changes. Sign out anyway?")) return;
    state.dirty = false;
    signOut().finally(() => location.replace("index.html"));
  }
});

// Called when an API request says the session has ended.
function sessionEnded() {
  state.dirty = false;
  alert("Your session has ended. Please sign in again.");
  location.reload();
}

// ---- Tabs --------------------------------------------------------------------

for (const tab of document.querySelectorAll("[role=tab]")) {
  tab.addEventListener("click", () => {
    for (const other of document.querySelectorAll("[role=tab]")) {
      const selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      $("#" + other.getAttribute("aria-controls")).hidden = !selected;
    }
  });
}

// ---- Package list ------------------------------------------------------------

async function loadPackages() {
  $("#list-status").textContent = "Loading packages…";
  let data;
  try {
    data = (await api("admin/packages")).packages;
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    $("#list-status").textContent = "Packages couldn’t load. Refresh the page to try again.";
    return;
  }
  state.packages = data;
  const drafts = data.filter(pkg => !pkg.published).length;
  $("#list-status").textContent = data.length
    ? `${data.length - drafts} published · ${drafts} ${drafts === 1 ? "draft" : "drafts"}`
    : "No packages yet. Create your first one.";
  $("#known-destinations").innerHTML = [...new Set(data.map(pkg => pkg.destination).filter(Boolean))]
    .map(place => `<option value="${esc(place)}">`).join("");
  $("#package-list").innerHTML = data.map(pkg => {
    const cover = photoUrl(pkg.photos[0]);
    const meta = [pkg.destination, durationLabel(pkg), pkg.style, priceLabel(pkg)].filter(Boolean).join(" · ");
    return `
      <article class="admin-row">
        ${cover ? `<img src="${esc(cover)}" alt="">` : `<div class="no-photo" aria-hidden="true">No photo</div>`}
        <div>
          <h2>${esc(pkg.name)}</h2>
          <p>${esc(meta || "Details not added yet")}</p>
          <p class="hint">Updated ${new Date(pkg.updated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
        </div>
        <span class="status-pill ${pkg.published ? "live" : ""}">${pkg.published ? "Published" : "Draft"}</span>
        <button type="button" class="outline" data-edit="${esc(pkg.id)}">Edit</button>
      </article>`;
  }).join("");
}

$("#package-list").addEventListener("click", event => {
  const button = event.target.closest("[data-edit]");
  if (button) openEditor(state.packages.find(pkg => pkg.id === button.dataset.edit));
});

$("#new-package").addEventListener("click", () => openEditor(null));

// ---- Editor ------------------------------------------------------------------

function openEditor(pkg) {
  editor.reset();
  state.editing = {
    id: pkg?.id ?? crypto.randomUUID(),
    isNew: !pkg,
    published: pkg?.published ?? false,
    photos: (pkg?.photos ?? []).map(path => ({ path }))
  };
  if (pkg) {
    for (const field of ["name", "destination", "region", "description"]) editor.elements[field].value = pkg[field];
    editor.elements.style.value = pkg.style ?? "";
    editor.elements.price_from.value = pkg.price_from ?? "";
    editor.elements.itinerary.value = pkg.itinerary.join("\n");
  }
  state.dirty = false;
  setEditorMessage("");
  renderEditorChrome();
  renderPhotos();
  updateDuration();
  $("#package-list-view").hidden = true;
  editor.hidden = false;
  editor.elements.name.focus();
  scrollTo({ top: 0 });
}

function closeEditor() {
  if (state.dirty && !confirm("You have unsaved changes. Leave without saving?")) return;
  for (const photo of state.editing.photos) if (photo.file) URL.revokeObjectURL(photo.url);
  state.editing = null;
  state.dirty = false;
  editor.hidden = true;
  $("#package-list-view").hidden = false;
}

function renderEditorChrome() {
  const { isNew, published } = state.editing;
  $("#editor-title").textContent = isNew ? "New package" : editor.elements.name.value || "Edit package";
  $("#editor-status").textContent = isNew ? "Not saved" : published ? "Published" : "Draft";
  $("#editor-status").classList.toggle("live", published);
  $("#save-draft").textContent = published ? "Unpublish (move to drafts)" : "Save draft";
  $("#publish").textContent = published ? "Save changes" : "Publish";
  $("#delete-package").hidden = isNew;
}

function setEditorMessage(text, kind = "") {
  const message = $("#editor-message");
  message.textContent = text;
  message.dataset.kind = kind;
}

const itineraryLines = () => editor.elements.itinerary.value.split("\n").map(line => line.trim()).filter(Boolean);

function updateDuration() {
  const label = durationLabel({ itinerary: itineraryLines() });
  $("#duration-hint").textContent = label ? "Shown to customers as: " + label : "";
}

editor.addEventListener("input", event => {
  state.dirty = true;
  if (event.target.name === "itinerary") updateDuration();
});

$("#back-to-list").addEventListener("click", closeEditor);

addEventListener("beforeunload", event => {
  if (state.dirty) event.preventDefault();
});

// ---- Photos ------------------------------------------------------------------

function renderPhotos() {
  const { photos } = state.editing;
  $("#photo-grid").innerHTML = photos.length ? photos.map((photo, index) => `
    <figure class="photo-tile">
      <img src="${esc(photo.url || photoUrl(photo.path))}" alt="Photo ${index + 1}">
      <figcaption>
        ${index === 0 ? `<span class="status-pill live">Cover</span>` : `<button type="button" class="link-button" data-cover="${index}">Make cover</button>`}
        <button type="button" class="link-button danger" data-remove="${index}" aria-label="Remove photo ${index + 1}">Remove</button>
      </figcaption>
    </figure>`).join("") : `<p class="hint">No photos yet. Packages without photos use the destination photo.</p>`;
  $("#photo-input").disabled = photos.length >= MAX_PHOTOS;
}

$("#photo-input").addEventListener("change", event => {
  const files = [...event.target.files];
  const room = MAX_PHOTOS - state.editing.photos.length;
  for (const file of files.slice(0, room)) state.editing.photos.push({ file, url: URL.createObjectURL(file) });
  if (files.length > room) setEditorMessage(`Only ${MAX_PHOTOS} photos are allowed, so ${files.length - room} weren’t added.`, "error");
  event.target.value = "";
  state.dirty = true;
  renderPhotos();
});

$("#photo-grid").addEventListener("click", event => {
  const { photos } = state.editing;
  const cover = event.target.closest("[data-cover]");
  const remove = event.target.closest("[data-remove]");
  if (cover) photos.unshift(...photos.splice(Number(cover.dataset.cover), 1));
  if (remove) {
    const [photo] = photos.splice(Number(remove.dataset.remove), 1);
    if (photo.file) URL.revokeObjectURL(photo.url);
  }
  if (cover || remove) {
    state.dirty = true;
    renderPhotos();
  }
});

// Phone photos are often larger than the 6 MB upload limit, so resize to a sensible web size.
async function prepareUpload(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1_500_000) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

// ---- Save, publish, delete ---------------------------------------------------

function missingForPublish(row) {
  const missing = [];
  if (!row.destination) missing.push(["destination", "a destination"]);
  if (!row.style) missing.push(["style", "a travel style"]);
  if (!row.description) missing.push(["description", "a description"]);
  if (!row.itinerary.length) missing.push(["itinerary", "at least one itinerary day"]);
  return missing;
}

async function save(publish) {
  if (state.busy) return;
  const editing = state.editing;
  const form = editor.elements;
  const row = {
    name: form.name.value.trim(),
    destination: form.destination.value.trim(),
    region: form.region.value,
    style: form.style.value || null,
    price_from: form.price_from.value ? Math.round(Number(form.price_from.value)) : null,
    description: form.description.value.trim(),
    itinerary: itineraryLines(),
    published: publish
  };

  if (!row.name) {
    setEditorMessage("Add a package name before saving.", "error");
    return form.name.focus();
  }
  if (publish) {
    const missing = missingForPublish(row);
    if (missing.length) {
      setEditorMessage("To publish, add " + missing.map(([, label]) => label).join(", ") + ". You can save it as a draft for now.", "error");
      return form[missing[0][0]].focus();
    }
  }

  state.busy = true;
  for (const button of editor.querySelectorAll(".editor-actions button")) button.disabled = true;
  try {
    const pending = editing.photos.filter(photo => photo.file);
    for (const [index, photo] of pending.entries()) {
      setEditorMessage(`Uploading photo ${index + 1} of ${pending.length}…`);
      const { path } = await api("admin/photos", { method: "POST", body: await prepareUpload(photo.file) });
      // Photos that did upload stay attached to the form, so trying again won't upload them twice.
      URL.revokeObjectURL(photo.url);
      Object.assign(photo, { path, file: undefined, url: undefined });
    }

    setEditorMessage("Saving…");
    row.photos = editing.photos.map(photo => photo.path);
    await api("admin/packages/" + editing.id, { method: "PUT", body: row });

    const wasPublished = editing.published;
    Object.assign(editing, { isNew: false, published: publish });
    state.dirty = false;
    await loadPackages();
    renderEditorChrome();
    renderPhotos();
    setEditorMessage(
      publish && !wasPublished ? "Published. It’s now visible on the website."
        : publish ? "Changes saved and live on the website."
        : wasPublished ? "Moved to drafts. Customers can no longer see it."
        : "Draft saved. Only you can see it.", "success");
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setEditorMessage(error.message, "error");
  } finally {
    state.busy = false;
    for (const button of editor.querySelectorAll(".editor-actions button")) button.disabled = false;
  }
}

$("#save-draft").addEventListener("click", () => save(false));
$("#publish").addEventListener("click", () => save(true));

$("#delete-package").addEventListener("click", async () => {
  const name = editor.elements.name.value || "this package";
  if (!confirm(`Delete “${name}”? This can’t be undone.`)) return;
  try {
    await api("admin/packages/" + state.editing.id, { method: "DELETE" });
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    return setEditorMessage("The package couldn’t be deleted. Try again.", "error");
  }
  state.dirty = false;
  closeEditor();
  await loadPackages();
  $("#list-status").textContent = `Deleted “${name}”. ` + $("#list-status").textContent;
});

// ---- Enquiries ---------------------------------------------------------------

async function loadEnquiries() {
  let data;
  try {
    data = (await api("admin/enquiries")).enquiries;
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    $("#enquiry-status").textContent = "Enquiries couldn’t load. Refresh the page to try again.";
    return;
  }
  const fresh = data.filter(item => item.status === "new").length;
  $("#new-count").hidden = !fresh;
  $("#new-count").textContent = fresh;
  $("#enquiry-status").textContent = data.length ? `${fresh} new · ${data.length} total` : "No enquiries yet.";
  const when = value => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  $("#enquiry-list").innerHTML = data.map(item => {
    const phoneDigits = (item.phone || "").replace(/[^\d+]/g, "");
    return `
      <article class="enquiry ${item.status}">
        <div class="enquiry-head">
          <h2>${esc(item.name)}</h2>
          <span class="status-pill ${item.status === "new" ? "live" : ""}">${item.status === "new" ? "New" : "Replied"}</span>
        </div>
        <p class="hint">Sent ${when(item.created_at)}</p>
        <dl>
          <dt>Package</dt><dd>${esc(item.package_name || "No specific package")}</dd>
          <dt>Destination</dt><dd>${esc(item.destination)}</dd>
          <dt>Travel date</dt><dd>${item.travel_date ? esc(new Date(item.travel_date).toLocaleDateString("en-IN", { dateStyle: "medium" })) : "Flexible"}</dd>
          <dt>Travellers</dt><dd>${esc(item.travellers)}</dd>
          <dt>Email</dt><dd><a href="mailto:${esc(item.email)}">${esc(item.email)}</a></dd>
          ${item.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(phoneDigits)}">${esc(item.phone)}</a></dd>` : ""}
        </dl>
        ${item.notes ? `<p class="notes">${esc(item.notes)}</p>` : ""}
        <button type="button" class="outline" data-status="${esc(item.id)}" data-next="${item.status === "new" ? "replied" : "new"}">
          ${item.status === "new" ? "Mark as replied" : "Mark as new"}</button>
      </article>`;
  }).join("");
}

$("#enquiry-list").addEventListener("click", async event => {
  const button = event.target.closest("[data-status]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("admin/enquiries/" + button.dataset.status, { method: "PATCH", body: { status: button.dataset.next } });
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    button.disabled = false;
    $("#enquiry-status").textContent = "That change didn’t save. Try again.";
    return;
  }
  await loadEnquiries();
});

// ---- Contact details ---------------------------------------------------------

const contactForm = $("#contact-form");

function setMessage(element, text, kind = "") {
  element.textContent = text;
  element.dataset.kind = kind;
}

async function loadContact() {
  try {
    const { contact } = await api("site");
    for (const [key, value] of Object.entries(contact)) contactForm.elements[key].value = value;
  } catch {
    setMessage($("#contact-message"), "Contact details couldn’t load. Refresh the page to try again.", "error");
  }
}

contactForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = contactForm.querySelector("[type=submit]");
  button.disabled = true;
  setMessage($("#contact-message"), "Saving…");
  try {
    await api("admin/site", { method: "PUT", body: Object.fromEntries(new FormData(contactForm)) });
    setMessage($("#contact-message"), "Saved. The website now shows these details.", "success");
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#contact-message"), error.message, "error");
  } finally {
    button.disabled = false;
  }
});

// ---- Account & team ----------------------------------------------------------

$("#password-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  try {
    await api("account/password", { method: "POST", body: { current: data.get("current"), password: data.get("password") } });
    form.reset();
    setMessage($("#password-message"), "Password changed. Other devices have been signed out.", "success");
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#password-message"), error.message, "error");
  }
});

async function loadTeam() {
  let owners;
  try {
    owners = (await api("admin/team")).owners;
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#team-message"), "Owners couldn’t load. Refresh the page to try again.", "error");
    return;
  }
  $("#team-list").innerHTML = owners.map(owner => `
    <li>
      <span><strong>${esc(owner.name)}</strong><br><span class="hint">${esc(owner.email)}</span></span>
      ${owner.id === state.user.id
        ? `<span class="status-pill live">You</span>`
        : `<button type="button" class="link-button danger" data-remove-owner="${esc(owner.id)}" data-email="${esc(owner.email)}">Remove</button>`}
    </li>`).join("");
}

$("#team-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const email = new FormData(form).get("email").trim();
  try {
    await api("admin/team", { method: "POST", body: { email } });
    form.reset();
    setMessage($("#team-message"), `${email} is now an owner.`, "success");
    await loadTeam();
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#team-message"), error.message, "error");
  }
});

$("#team-list").addEventListener("click", async event => {
  const button = event.target.closest("[data-remove-owner]");
  if (!button) return;
  const email = button.dataset.email;
  if (!confirm(`Remove ${email} as an owner? Their account stays, but they can no longer manage the website.`)) return;
  try {
    await api("admin/team/" + button.dataset.removeOwner, { method: "DELETE" });
    setMessage($("#team-message"), `${email} is no longer an owner.`, "success");
    await loadTeam();
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#team-message"), error.message, "error");
  }
});

// ---- Forgot-password requests and reset links --------------------------------

const whenShort = value => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

async function loadPasswordHelp() {
  let requests;
  try {
    requests = (await api("admin/password-help")).requests;
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#help-message"), "Requests couldn’t load. Refresh the page to try again.", "error");
    return;
  }
  $("#help-count").hidden = !requests.length;
  $("#help-count").textContent = requests.length;
  $("#help-list").innerHTML = requests.length ? requests.map(item => `
    <li>
      <span><strong>${esc(item.name)}</strong>${item.is_owner ? ` <span class="status-pill">Owner</span>` : ""}<br>
        <span class="hint">${esc(item.email)} · asked ${whenShort(item.requested_at)}</span></span>
      <span class="help-actions">
        <button type="button" class="outline" data-reset-email="${esc(item.email)}">Create reset link</button>
        <button type="button" class="link-button danger" data-dismiss="${esc(item.user_id)}">Dismiss</button>
      </span>
    </li>`).join("") : `<li class="empty">No requests right now.</li>`;
}

async function createResetLink(email) {
  setMessage($("#help-message"), "Creating link…");
  let result;
  try {
    result = await api("admin/reset-links", { method: "POST", body: { email } });
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#help-message"), error.message, "error");
    return;
  }
  setMessage($("#help-message"), "");
  const message = `Hi ${result.name}! Here is your Go Routes link to choose a new password. It works once and expires in ${result.expiresHours} hours:\n${result.link}`;
  const whatsappTo = result.phone ? result.phone.replace(/[^\d]/g, "") : "";
  // Email is sent from the owner's own mailbox (free): the email app or Gmail opens with everything filled in.
  const subject = "Reset your Go Routes password";
  const body = message + "\n\nIf you didn’t ask for this, you can ignore this email.\n\nGo Routes";
  const mailto = `mailto:${encodeURIComponent(result.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const gmail = "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(result.email)
    + "&su=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  const box = $("#reset-link-result");
  box.innerHTML = `
    <p><strong>Reset link for ${esc(result.name)}</strong> (${esc(result.email)})</p>
    <input readonly value="${esc(result.link)}" aria-label="Reset link" id="reset-link-input">
    <div class="editor-actions">
      <a class="button whatsapp-send" target="_blank" rel="noopener"
         href="https://wa.me/${esc(whatsappTo)}?text=${esc(encodeURIComponent(message))}">Send on WhatsApp</a>
      <a class="button" href="${esc(mailto)}">Send by email</a>
      <a class="outline" target="_blank" rel="noopener" href="${esc(gmail)}">Open in Gmail</a>
      <button type="button" class="outline" id="copy-reset-link">Copy link</button>
    </div>
    <p class="hint">“Send by email” opens your email app, and “Open in Gmail” opens Gmail, with ${esc(result.email)},
      the subject and the link filled in. Just press Send.</p>
    <p class="hint">${result.phone ? `WhatsApp opens a chat with ${esc(result.phone)} (from their last enquiry).`
      : "WhatsApp will ask you to choose the customer’s chat."} The link works once and expires in ${result.expiresHours} hours.</p>`;
  box.hidden = false;
  $("#copy-reset-link").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(result.link);
      $("#copy-reset-link").textContent = "Copied";
    } catch {
      $("#reset-link-input").select();
    }
  });
  await loadPasswordHelp();
}

$("#help-list").addEventListener("click", async event => {
  const create = event.target.closest("[data-reset-email]");
  const dismiss = event.target.closest("[data-dismiss]");
  if (create) await createResetLink(create.dataset.resetEmail);
  if (dismiss) {
    try {
      await api("admin/password-help/" + dismiss.dataset.dismiss, { method: "DELETE" });
    } catch (error) {
      if (error.status === 401) return sessionEnded();
    }
    await loadPasswordHelp();
  }
});

$("#reset-link-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  await createResetLink(form.elements.email.value.trim());
  form.reset();
});

// ---- Automatic emails --------------------------------------------------------

async function loadMailStatus() {
  try {
    const { mail } = await api("site");
    $("#mail-status").textContent = mail
      ? "✅ Set up. Reset links, enquiry alerts and confirmations are sent automatically."
      : "⚠️ Not set up yet. Reset links are sent by you from “Forgot-password requests”. Your developer can set this up (README → Automatic emails).";
    $("#mail-test").hidden = !mail;
  } catch { /* shown as not loaded */ }
}

$("#mail-test").addEventListener("click", async () => {
  const button = $("#mail-test");
  button.disabled = true;
  setMessage($("#mail-message"), "Sending…");
  try {
    const { to } = await api("admin/test-email", { method: "POST" });
    setMessage($("#mail-message"), `Sent to ${to}. Check the inbox (and spam folder).`, "success");
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    setMessage($("#mail-message"), error.message, "error");
  } finally {
    button.disabled = false;
  }
});

// ---- Recovery code -----------------------------------------------------------

async function loadRecoveryStatus() {
  try {
    const { set } = await api("account/recovery-code");
    $("#recovery-status").textContent = set
      ? "✅ You have a recovery code. Creating a new one replaces it."
      : "⚠️ You don’t have a recovery code yet.";
    $("#recovery-create").textContent = set ? "Create a new recovery code" : "Create recovery code";
    $("#recovery-banner").hidden = set;
  } catch (error) {
    if (error.status === 401) sessionEnded();
  }
}

$("#recovery-create").addEventListener("click", async () => {
  if (!$("#recovery-code").hidden && !confirm("Create a new code? The one shown now will stop working.")) return;
  try {
    const { code } = await api("account/recovery-code", { method: "POST" });
    $("#recovery-code").innerHTML = `
      <p>Your recovery code (shown only now):</p>
      <p class="recovery-code">${esc(code)}</p>
      <p class="hint">Write it down or print this page and keep it safe. It works once.</p>`;
    $("#recovery-code").hidden = false;
    await loadRecoveryStatus();
  } catch (error) {
    if (error.status === 401) return sessionEnded();
    $("#recovery-status").textContent = error.message;
  }
});

$("#recovery-banner-go").addEventListener("click", () => {
  $("#tab-account").click();
  $("#recovery-create").focus();
});

// ---- Start -------------------------------------------------------------------

try {
  await route(await getMe());
} catch {
  showMessage("Can’t reach the server", `
    <p>The package database isn’t available right now. If you’re running the site locally with a plain file server,
    use <code>npx wrangler dev</code> instead so the API is available. See <code>README.md</code>.</p>`);
}
