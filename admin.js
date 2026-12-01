import { supabase, configured, esc, resolvePhotos, durationLabel, priceLabel, sendSignInLink, checkOwner, isSitePhoto, BUCKET } from "./lib.js";

const $ = selector => document.querySelector(selector);
const MAX_PHOTOS = 12;
const MAX_EDGE = 2000;

const editor = $("#editor");
const state = {
  user: null,
  packages: [],
  photo: path => path,
  editing: null, // { id, isNew, published, photos: [{ path } | { file, url }], removed: [] }
  dirty: false,
  busy: false
};

function show(view) {
  for (const id of ["view-message", "view-signin", "view-dashboard"]) $("#" + id).hidden = id !== view;
}

function showMessage(title, html) {
  $("#message-title").textContent = title;
  $("#message-body").innerHTML = html;
  show("view-message");
}

// ---- Access ------------------------------------------------------------------

async function route(user) {
  if (user?.id === state.user?.id && state.routed) return;
  state.user = user;
  state.routed = true;
  $("#account").innerHTML = user
    ? `<span class="signed-in-as">${esc(user.email)}</span><button type="button" class="link-button" id="sign-out">Sign out</button>`
    : "";
  if (!user) return show("view-signin");
  if (!(await checkOwner(user))) {
    return showMessage("This account can’t manage packages", `
      <p>You’re signed in as <strong>${esc(user.email)}</strong>, which isn’t an owner account.</p>
      <p>To make it one, run this in the Supabase SQL editor, then refresh this page:</p>
      <pre><code>insert into public.package_owners (user_id)
values ('${esc(user.id)}');</code></pre>`);
  }
  show("view-dashboard");
  await Promise.all([loadPackages(), loadEnquiries()]);
}

$("#signin-form").addEventListener("submit", async event => {
  event.preventDefault();
  const email = new FormData(event.currentTarget).get("email").trim();
  $("#signin-status").textContent = "Sending…";
  const { error } = await sendSignInLink(email);
  $("#signin-status").textContent = error
    ? "We couldn’t send the link. Check the email address and try again."
    : `Check ${email} for your sign-in link.`;
});

document.addEventListener("click", event => {
  if (event.target.closest("#sign-out")) supabase.auth.signOut();
});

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
  const { data, error } = await supabase.from("travel_packages").select("*").order("updated_at", { ascending: false });
  if (error) {
    $("#list-status").textContent = "Packages couldn’t load. Refresh the page to try again.";
    return;
  }
  state.packages = data;
  state.photo = await resolvePhotos(data.flatMap(pkg => pkg.photos));
  const drafts = data.filter(pkg => !pkg.published).length;
  $("#list-status").textContent = data.length
    ? `${data.length - drafts} published · ${drafts} ${drafts === 1 ? "draft" : "drafts"}`
    : "No packages yet. Create your first one.";
  $("#known-destinations").innerHTML = [...new Set(data.map(pkg => pkg.destination).filter(Boolean))]
    .map(place => `<option value="${esc(place)}">`).join("");
  $("#package-list").innerHTML = data.map(pkg => {
    const cover = pkg.photos.length ? state.photo(pkg.photos[0]) : "";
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
    photos: (pkg?.photos ?? []).map(path => ({ path })),
    removed: []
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
      <img src="${esc(photo.url || state.photo(photo.path))}" alt="Photo ${index + 1}">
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
  const { photos, removed } = state.editing;
  const cover = event.target.closest("[data-cover]");
  const remove = event.target.closest("[data-remove]");
  if (cover) photos.unshift(...photos.splice(Number(cover.dataset.cover), 1));
  if (remove) {
    const [photo] = photos.splice(Number(remove.dataset.remove), 1);
    if (photo.path) removed.push(photo.path);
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
  if (scale === 1 && file.size < 1_500_000) return { blob: file, type: file.type, ext: file.type.split("/")[1].replace("jpeg", "jpg") };
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return { blob, type: "image/jpeg", ext: "jpg" };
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
    id: editing.id,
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
  let uploaded = 0;
  try {
    const newCount = editing.photos.filter(photo => photo.file).length;
    for (const photo of editing.photos.filter(photo => photo.file)) {
      setEditorMessage(`Uploading photo ${uploaded + 1} of ${newCount}…`);
      const { blob, type, ext } = await prepareUpload(photo.file);
      const path = `${editing.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: type });
      if (error) throw new Error("A photo couldn’t upload. Photos must be JPEG, PNG or WebP.");
      uploaded++;
      URL.revokeObjectURL(photo.url);
      Object.assign(photo, { path, file: undefined, url: undefined });
    }

    setEditorMessage("Saving…");
    row.photos = editing.photos.map(photo => photo.path);
    const { error } = await supabase.from("travel_packages").upsert(row);
    if (error) throw new Error("The package couldn’t be saved. Check the details and try again.");

    const unused = editing.removed.filter(path => !isSitePhoto(path));
    if (unused.length) await supabase.storage.from(BUCKET).remove(unused);
    editing.removed = [];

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
    // Photos that did upload stay attached to the form, so trying again won't upload them twice.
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
  const pkg = state.packages.find(item => item.id === state.editing.id);
  const { error } = await supabase.from("travel_packages").delete().eq("id", state.editing.id);
  if (error) return setEditorMessage("The package couldn’t be deleted. Try again.", "error");
  const stored = [...(pkg?.photos ?? []), ...state.editing.removed].filter(path => !isSitePhoto(path));
  if (stored.length) await supabase.storage.from(BUCKET).remove(stored);
  state.dirty = false;
  closeEditor();
  await loadPackages();
  $("#list-status").textContent = `Deleted “${name}”. ` + $("#list-status").textContent;
});

// ---- Enquiries ---------------------------------------------------------------

async function loadEnquiries() {
  const { data, error } = await supabase
    .from("enquiries")
    .select("*, travel_packages(name)")
    .order("created_at", { ascending: false });
  if (error) {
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
          <dt>Package</dt><dd>${esc(item.travel_packages?.name || "No specific package")}</dd>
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
  const { error } = await supabase.from("enquiries").update({ status: button.dataset.next }).eq("id", button.dataset.status);
  if (error) {
    button.disabled = false;
    $("#enquiry-status").textContent = "That change didn’t save. Try again.";
    return;
  }
  await loadEnquiries();
});

// ---- Start -------------------------------------------------------------------

if (!configured) {
  showMessage("Connect Supabase first", `
    <p>Package management needs a Supabase project. Add your project URL and anon key to <code>config.js</code>,
    then run <code>supabase/schema.sql</code>. See <code>README.md</code> for the steps.</p>`);
} else {
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => route(session?.user ?? null), 0);
  });
}
