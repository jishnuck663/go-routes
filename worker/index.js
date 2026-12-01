// Go Routes API: runs on Cloudflare Workers. Everything outside /api/ is served from static assets.
// Bindings (see wrangler.jsonc): DB = D1 database, PHOTOS = KV namespace for package photos.
import { SCHEMA, SEED_PACKAGES } from "./schema.js";

const STYLES = ["Honeymoon", "Family", "Adventure", "Pilgrimage"];
const REGIONS = ["International", "India"];
const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000; // the most Workers allows
const MAX_FAILED_LOGINS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
// Business contact details the owner can edit; shown on the public site.
const CONTACT_FIELDS = { phone: 30, whatsapp: 30, email: 254, address: 300, hours: 120 };
// Trip assistant (Cloudflare Workers AI). This model is available on the Workers Free plan.
const CHAT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const CHAT_LIMIT_PER_HOUR = 30; // per visitor, so one person can't use up the daily free allowance
const CHAT_HISTORY = 10; // most recent messages sent to the model

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      // Custom header blocks cross-site form posts (CSRF): other sites can't add it without CORS approval.
      if (request.method !== "GET" && request.headers.get("x-go-routes") !== "1") throw new HttpError(403, "Forbidden");
      await ensureSchema(env.DB);
      return await route(request, env, url, ctx);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  }
};

// ---- Schema -------------------------------------------------------------------

// Bump when worker/schema.js changes, so existing databases get the new tables.
const SCHEMA_VERSION = "5";
let schemaSetup = null;

// Runs at most once per Worker instance, shared by requests that arrive together. A quick read of the
// stored version skips the CREATE statements on an already set-up database; those writes used to run on
// every cold start and could collide when several requests started at once.
function ensureSchema(db) {
  schemaSetup ??= setupSchema(db).catch(error => {
    schemaSetup = null; // let the next request try again
    throw error;
  });
  return schemaSetup;
}

async function setupSchema(db) {
  let version = null;
  try {
    version = (await db.prepare("SELECT value FROM settings WHERE key = 'schema_version'").first())?.value;
  } catch {
    // settings table doesn't exist yet: brand-new database
  }
  if (version === SCHEMA_VERSION) return;
  await db.batch(SCHEMA.map(sql => db.prepare(sql)));
  const { count } = await db.prepare("SELECT COUNT(*) AS count FROM packages").first();
  // Load the sample packages once into an empty database. Claiming the 'seeded' flag first means
  // that when several first requests arrive at the same time, only one of them loads the samples.
  const claim = count ? null : await db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('seeded', '1')").run();
  if (claim?.meta?.changes) {
    const now = new Date().toISOString();
    await db.batch(SEED_PACKAGES.map((pkg, index) => db.prepare(
      `INSERT INTO packages (id, name, destination, region, style, price_from, description, itinerary, photos, published, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, ?)`
    ).bind(crypto.randomUUID(), pkg.name, pkg.destination, pkg.region, pkg.style, pkg.description,
      JSON.stringify(pkg.itinerary), JSON.stringify(pkg.photos), new Date(Date.parse(now) + index).toISOString(), now)));
  }
  await db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('schema_version', ?)").bind(SCHEMA_VERSION).run();
}

// ---- Routing ------------------------------------------------------------------

async function route(request, env, url, ctx) {
  const { method } = request;
  const parts = url.pathname.slice("/api/".length).split("/").filter(Boolean);
  const [section, id] = parts;
  const user = await currentUser(request, env.DB);

  if (section === "me" && method === "GET") {
    const me = publicUser(user);
    if (me && !me.isOwner) me.unreadReplies = await unreadReplies(env.DB, user.id);
    return json({ user: me });
  }
  if (section === "site" && method === "GET") {
    return json({ contact: await getContact(env.DB), chat: Boolean(env.AI), mail: mailConfigured(env) });
  }
  if (section === "chat" && method === "POST") return chat(request, env);
  if (section === "setup" && method === "GET") return json({ needsOwner: !(await ownerExists(env.DB)) });
  if (section === "setup" && method === "POST") return setupOwner(request, env.DB);
  if (section === "account" && id === "password" && method === "POST") return changePassword(request, env.DB, user);
  if (section === "account" && id === "recovery-code" && method === "GET") {
    requireOwner(user);
    return json({ set: Boolean(await env.DB.prepare("SELECT 1 FROM recovery_codes WHERE user_id = ?").bind(user.id).first()) });
  }
  if (section === "account" && id === "recovery-code" && method === "POST") return createRecoveryCode(env.DB, user);
  if (section === "password-help" && method === "POST") return requestPasswordHelp(request, env);
  if (section === "password-reset" && method === "POST") return resetWithLink(request, env.DB);
  if (section === "recover" && method === "POST") return recoverWithCode(request, env.DB);
  if (section === "register" && method === "POST") return register(request, env.DB);
  if (section === "login" && method === "POST") return login(request, env.DB);
  if (section === "logout" && method === "POST") return logout(request, env.DB);

  if (section === "packages" && method === "GET" && !id) {
    const { results } = await env.DB.prepare("SELECT * FROM packages WHERE published = 1 ORDER BY created_at").all();
    return json({ packages: results.map(rowToPackage) });
  }

  if (section === "photos" && method === "GET" && id) return servePhoto(env, id, user);

  if (section === "favourites") {
    requireUser(user);
    if (method === "GET") {
      const { results } = await env.DB.prepare("SELECT package_id FROM favourites WHERE user_id = ?").bind(user.id).all();
      return json({ favourites: results.map(row => row.package_id) });
    }
    if (method === "PUT" && id) {
      const pkg = await env.DB.prepare("SELECT id FROM packages WHERE id = ? AND published = 1").bind(id).first();
      if (!pkg) throw new HttpError(404, "Package not found");
      await env.DB.prepare("INSERT OR IGNORE INTO favourites (user_id, package_id, created_at) VALUES (?, ?, ?)")
        .bind(user.id, id, new Date().toISOString()).run();
      return json({ ok: true });
    }
    if (method === "DELETE" && id) {
      await env.DB.prepare("DELETE FROM favourites WHERE user_id = ? AND package_id = ?").bind(user.id, id).run();
      return json({ ok: true });
    }
  }

  // Travel history: the trips a signed-in customer opened, newest first (kept per account, so every device sees it).
  if (section === "history") {
    requireUser(user);
    if (method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT v.package_id, v.viewed_at FROM viewed v JOIN packages p ON p.id = v.package_id AND p.published = 1
         WHERE v.user_id = ? ORDER BY v.viewed_at DESC LIMIT ?`).bind(user.id, HISTORY_LIMIT).all();
      return json({ history: results });
    }
    if (method === "PUT" && id) {
      const pkg = await env.DB.prepare("SELECT id FROM packages WHERE id = ? AND published = 1").bind(id).first();
      if (!pkg) throw new HttpError(404, "Package not found");
      await env.DB.batch([
        env.DB.prepare("INSERT OR REPLACE INTO viewed (user_id, package_id, viewed_at) VALUES (?, ?, ?)")
          .bind(user.id, id, new Date().toISOString()),
        env.DB.prepare(`DELETE FROM viewed WHERE user_id = ? AND package_id NOT IN
          (SELECT package_id FROM viewed WHERE user_id = ? ORDER BY viewed_at DESC LIMIT ?)`).bind(user.id, user.id, HISTORY_LIMIT)
      ]);
      return json({ ok: true });
    }
    if (method === "DELETE" && !id) {
      await env.DB.prepare("DELETE FROM viewed WHERE user_id = ?").bind(user.id).run();
      return json({ ok: true });
    }
  }

  if (section === "preferences") {
    requireUser(user);
    if (method === "GET") {
      const row = await env.DB.prepare("SELECT data FROM preferences WHERE user_id = ?").bind(user.id).first();
      return json({ preferences: row ? JSON.parse(row.data) : {} });
    }
    if (method === "PUT") {
      const preferences = cleanPreferences(await readJson(request));
      await env.DB.prepare("INSERT OR REPLACE INTO preferences (user_id, data, updated_at) VALUES (?, ?, ?)")
        .bind(user.id, JSON.stringify(preferences), new Date().toISOString()).run();
      return json({ preferences });
    }
  }

  // Opening "My enquiries" marks the team's replies as read, which clears the dot on the account menu.
  if (section === "enquiries" && id === "seen" && method === "POST") {
    requireUser(user);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO enquiry_seen (enquiry_id, user_id, seen_at)
       SELECT id, user_id, ? FROM enquiries WHERE user_id = ? AND status = 'replied'`).bind(new Date().toISOString(), user.id).run();
    return json({ ok: true });
  }
  if (section === "enquiries" && method === "POST") return createEnquiry(request, env, user, ctx);
  if (section === "enquiries" && method === "GET") {
    requireUser(user);
    const { results } = await env.DB.prepare(
      `SELECT e.id, e.destination, e.travel_date, e.travellers, e.notes, e.status, e.created_at, p.name AS package_name,
              (s.enquiry_id IS NOT NULL) AS seen
       FROM enquiries e LEFT JOIN packages p ON p.id = e.package_id LEFT JOIN enquiry_seen s ON s.enquiry_id = e.id
       WHERE e.user_id = ? ORDER BY e.created_at DESC`).bind(user.id).all();
    return json({ enquiries: results });
  }

  if (section === "admin") {
    requireOwner(user);
    const [, resource, resourceId] = parts;
    if (resource === "packages" && method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM packages ORDER BY updated_at DESC").all();
      return json({ packages: results.map(rowToPackage) });
    }
    if (resource === "packages" && method === "PUT" && resourceId) return savePackage(request, env, resourceId);
    if (resource === "packages" && method === "DELETE" && resourceId) return deletePackage(env, resourceId);
    if (resource === "photos" && method === "POST") return uploadPhoto(request, env);
    if (resource === "enquiries" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT e.*, p.name AS package_name FROM enquiries e LEFT JOIN packages p ON p.id = e.package_id
         ORDER BY e.created_at DESC`).all();
      return json({ enquiries: results });
    }
    if (resource === "site" && method === "PUT") return saveContact(request, env.DB);
    if (resource === "password-help" && method === "GET") return listPasswordHelp(env.DB);
    if (resource === "password-help" && method === "DELETE" && resourceId) {
      await env.DB.prepare("DELETE FROM password_help WHERE user_id = ?").bind(resourceId).run();
      return json({ ok: true });
    }
    if (resource === "reset-links" && method === "POST") return createResetLink(request, env.DB);
    if (resource === "test-email" && method === "POST") {
      const result = await sendMail(env, {
        to: user.email,
        subject: "Go Routes test email",
        heading: "Emails are working",
        paragraphs: ["This test email was sent from your Go Routes website, so automatic emails are set up correctly.",
          "Customers will now get password reset links and enquiry confirmations by email, and new enquiries will be emailed to you."]
      });
      if (!result.ok) throw new HttpError(502, "The test email couldn’t be sent: " + result.reason);
      return json({ ok: true, to: user.email });
    }
    if (resource === "team" && method === "GET") {
      const { results } = await env.DB.prepare("SELECT id, name, email FROM users WHERE is_owner = 1 ORDER BY created_at").all();
      return json({ owners: results });
    }
    if (resource === "team" && method === "POST") return addOwner(request, env.DB);
    if (resource === "team" && method === "DELETE" && resourceId) {
      if (resourceId === user.id) throw new HttpError(400, "You can’t remove yourself. Ask another owner to do it.");
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET is_owner = 0 WHERE id = ?").bind(resourceId),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(resourceId)
      ]);
      return json({ ok: true });
    }
    if (resource === "enquiries" && method === "PATCH" && resourceId) {
      const { status } = await readJson(request);
      if (!["new", "replied"].includes(status)) throw new HttpError(400, "Invalid status");
      // A new reply should show as unread again for the customer.
      await env.DB.batch([
        env.DB.prepare("UPDATE enquiries SET status = ? WHERE id = ?").bind(status, resourceId),
        env.DB.prepare("DELETE FROM enquiry_seen WHERE enquiry_id = ?").bind(resourceId)
      ]);
      return json({ ok: true });
    }
  }

  throw new HttpError(404, "Not found");
}

// ---- Helpers ------------------------------------------------------------------

async function readJson(request) {
  try { return await request.json(); } catch { throw new HttpError(400, "Invalid request"); }
}

const text = (value, max, label, { required = false } = {}) => {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) throw new HttpError(400, `${label} is required`);
  if (result.length > max) throw new HttpError(400, `${label} is too long`);
  return result;
};

const HISTORY_LIMIT = 12;

async function unreadReplies(db, userId) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS count FROM enquiries e LEFT JOIN enquiry_seen s ON s.enquiry_id = e.id
     WHERE e.user_id = ? AND e.status = 'replied' AND s.enquiry_id IS NULL`).bind(userId).first();
  return row.count;
}
const TRAVEL_STYLES = ["Honeymoon", "Family", "Adventure", "Pilgrimage"];

// A customer's saved choices, used to pre-fill the trip finder and the enquiry form on any device.
function cleanPreferences(body) {
  const travellers = Number(body?.travellers);
  return {
    destination: text(body?.destination, 80, "Destination"),
    style: TRAVEL_STYLES.includes(body?.style) ? body.style : "",
    travellers: Number.isInteger(travellers) && travellers >= 1 && travellers <= 99 ? travellers : null,
    phone: text(body?.phone, 30, "Phone")
  };
}

function rowToPackage(row) {
  return {
    id: row.id, name: row.name, destination: row.destination, region: row.region, style: row.style,
    price_from: row.price_from, description: row.description,
    itinerary: JSON.parse(row.itinerary), photos: JSON.parse(row.photos),
    published: Boolean(row.published), created_at: row.created_at, updated_at: row.updated_at
  };
}

function requireUser(user) {
  if (!user) throw new HttpError(401, "Please sign in first");
}

function requireOwner(user) {
  requireUser(user);
  if (!user.is_owner) throw new HttpError(403, "Only the owner can do this");
}

const publicUser = user => user && { id: user.id, email: user.email, name: user.name, isOwner: Boolean(user.is_owner) };

// ---- Accounts -----------------------------------------------------------------

const toHex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, "0")).join("");
const fromHex = hex => new Uint8Array(hex.match(/../g).map(h => parseInt(h, 16)));

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS }, key, 256);
  return toHex(bits);
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const sha256 = async value => toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

function sessionCookie(request, token, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `gr_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function startSession(request, db, user) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(new Date().toISOString()),
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256(token), user.id, expires)
  ]);
  return json({ user: publicUser(user) }, 200, { "set-cookie": sessionCookie(request, token, SESSION_DAYS * 86400) });
}

function sessionToken(request) {
  const match = (request.headers.get("cookie") || "").match(/(?:^|;\s*)gr_session=([0-9a-f]{64})/);
  return match?.[1];
}

async function currentUser(request, db) {
  const token = sessionToken(request);
  if (!token) return null;
  return db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`
  ).bind(await sha256(token), new Date().toISOString()).first();
}

function readCredentials(body) {
  const email = text(body.email, 254, "Email", { required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address");
  const password = typeof body.password === "string" ? body.password : "";
  return { email, password };
}

function checkNewPassword(password) {
  if (password.length < 8) throw new HttpError(400, "Use a password of at least 8 characters");
  if (password.length > 200) throw new HttpError(400, "Password is too long");
}

async function createUser(db, { name, email, password, isOwner }) {
  if (await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first()) {
    throw new HttpError(409, "An account with this email already exists. Sign in instead.");
  }
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const user = { id: crypto.randomUUID(), email, name, is_owner: isOwner ? 1 : 0 };
  await db.prepare("INSERT INTO users (id, email, name, password_hash, salt, is_owner, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(user.id, email, name, await hashPassword(password, salt), salt, user.is_owner, new Date().toISOString()).run();
  return user;
}

async function register(request, db) {
  const body = await readJson(request);
  const { email, password } = readCredentials(body);
  const name = text(body.name, 120, "Name", { required: true });
  checkNewPassword(password);
  return startSession(request, db, await createUser(db, { name, email, password, isOwner: false }));
}

const ownerExists = async db => Boolean(await db.prepare("SELECT 1 FROM users WHERE is_owner = 1 LIMIT 1").first());

// First-time setup: only works while the site has no owner. Creates the owner account, or upgrades an
// existing account when its password is correct.
async function setupOwner(request, db) {
  if (await ownerExists(db)) throw new HttpError(409, "This site already has an owner. Sign in instead.");
  const body = await readJson(request);
  const { email, password } = readCredentials(body);
  const existing = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  let user;
  if (existing) {
    if (!sameText(await hashPassword(password, existing.salt), existing.password_hash)) {
      throw new HttpError(401, "This email already has an account. Enter its password to make it the owner.");
    }
    await db.prepare("UPDATE users SET is_owner = 1 WHERE id = ?").bind(existing.id).run();
    user = { ...existing, is_owner: 1 };
  } else {
    checkNewPassword(password);
    user = await createUser(db, { name: text(body.name, 120, "Name", { required: true }), email, password, isOwner: true });
  }
  return startSession(request, db, user);
}

async function changePassword(request, db, user) {
  requireUser(user);
  const body = await readJson(request);
  const current = typeof body.current === "string" ? body.current : "";
  const next = typeof body.password === "string" ? body.password : "";
  if (!sameText(await hashPassword(current, user.salt), user.password_hash)) throw new HttpError(400, "Your current password is incorrect");
  checkNewPassword(next);
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  // Sign out every other device; keep this session.
  await db.batch([
    db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?").bind(await hashPassword(next, salt), salt, user.id),
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(user.id, await sha256(sessionToken(request)))
  ]);
  return json({ ok: true });
}

async function addOwner(request, db) {
  const email = text((await readJson(request)).email, 254, "Email", { required: true }).toLowerCase();
  const target = await db.prepare("SELECT id, is_owner FROM users WHERE email = ?").bind(email).first();
  if (!target) throw new HttpError(404, "No account uses this email yet. Ask them to create an account on the website first.");
  if (target.is_owner) throw new HttpError(409, "This account is already an owner");
  await db.prepare("UPDATE users SET is_owner = 1 WHERE id = ?").bind(target.id).run();
  return json({ ok: true });
}

// ---- Contact details ------------------------------------------------------------

async function getContact(db) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'contact'").first();
  const saved = row ? JSON.parse(row.value) : {};
  return Object.fromEntries(Object.keys(CONTACT_FIELDS).map(key => [key, saved[key] || ""]));
}

async function saveContact(request, db) {
  const body = await readJson(request);
  const contact = Object.fromEntries(Object.entries(CONTACT_FIELDS).map(([key, max]) => [key, text(body[key], max, key)]));
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw new HttpError(400, "Enter a valid email address");
  for (const key of ["phone", "whatsapp"]) {
    if (contact[key] && !/^[+\d][\d\s()-]{5,}$/.test(contact[key])) {
      throw new HttpError(400, "Enter a valid " + (key === "phone" ? "phone" : "WhatsApp") + " number");
    }
  }
  await db.prepare("INSERT INTO settings (key, value) VALUES ('contact', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(contact)).run();
  return json({ contact });
}

async function login(request, db) {
  const { email, password } = readCredentials(await readJson(request));
  const now = Date.now();
  const attempts = await db.prepare("SELECT failures, window_start FROM login_attempts WHERE email = ?").bind(email).first();
  const inWindow = attempts && now - attempts.window_start < LOGIN_WINDOW_MS;
  if (inWindow && attempts.failures >= MAX_FAILED_LOGINS) {
    throw new HttpError(429, "Too many attempts. Please wait 15 minutes and try again.");
  }
  const user = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  const valid = user && sameText(await hashPassword(password, user.salt), user.password_hash);
  if (!valid) {
    await db.prepare(
      `INSERT INTO login_attempts (email, failures, window_start) VALUES (?, 1, ?)
       ON CONFLICT (email) DO UPDATE SET failures = CASE WHEN ? - window_start < ? THEN failures + 1 ELSE 1 END,
         window_start = CASE WHEN ? - window_start < ? THEN window_start ELSE ? END`
    ).bind(email, now, now, LOGIN_WINDOW_MS, now, LOGIN_WINDOW_MS, now).run();
    throw new HttpError(401, "Email or password is incorrect");
  }
  await db.prepare("DELETE FROM login_attempts WHERE email = ?").bind(email).run();
  return startSession(request, db, user);
}

async function logout(request, db) {
  const token = sessionToken(request);
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(request, "", 0) });
}

// ---- Packages -----------------------------------------------------------------

async function savePackage(request, env, id) {
  const body = await readJson(request);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(400, "Invalid package id");
  const pkg = {
    name: text(body.name, 120, "Package name", { required: true }),
    destination: text(body.destination, 80, "Destination"),
    region: REGIONS.includes(body.region) ? body.region : "International",
    style: STYLES.includes(body.style) ? body.style : null,
    price_from: Number.isInteger(body.price_from) && body.price_from > 0 && body.price_from <= 100000000 ? body.price_from : null,
    description: text(body.description, 3000, "Description"),
    itinerary: Array.isArray(body.itinerary) ? body.itinerary.map(day => text(day, 500, "Itinerary day")).filter(Boolean) : [],
    photos: Array.isArray(body.photos) ? body.photos.filter(p => typeof p === "string") : [],
    published: body.published === true
  };
  if (pkg.itinerary.length > 60) throw new HttpError(400, "Itinerary can have at most 60 days");
  if (pkg.photos.length > 12) throw new HttpError(400, "A package can have at most 12 photos");
  if (pkg.photos.some(p => !/^(assets\/[\w.-]+|[0-9a-f-]{36}\.(jpg|png|webp))$/.test(p))) throw new HttpError(400, "Invalid photo");
  if (pkg.published && (!pkg.destination || !pkg.style || !pkg.description || !pkg.itinerary.length)) {
    throw new HttpError(400, "To publish, add a destination, travel style, description and itinerary");
  }

  const existing = await env.DB.prepare("SELECT photos FROM packages WHERE id = ?").bind(id).first();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO packages (id, name, destination, region, style, price_from, description, itinerary, photos, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, destination = excluded.destination, region = excluded.region,
       style = excluded.style, price_from = excluded.price_from, description = excluded.description,
       itinerary = excluded.itinerary, photos = excluded.photos, published = excluded.published, updated_at = excluded.updated_at`
  ).bind(id, pkg.name, pkg.destination, pkg.region, pkg.style, pkg.price_from, pkg.description,
    JSON.stringify(pkg.itinerary), JSON.stringify(pkg.photos), pkg.published ? 1 : 0, now, now).run();

  if (existing) {
    const removed = JSON.parse(existing.photos).filter(p => !pkg.photos.includes(p));
    await deletePhotos(env, removed);
  }
  const saved = await env.DB.prepare("SELECT * FROM packages WHERE id = ?").bind(id).first();
  return json({ package: rowToPackage(saved) });
}

async function deletePackage(env, id) {
  const existing = await env.DB.prepare("SELECT photos FROM packages WHERE id = ?").bind(id).first();
  if (!existing) throw new HttpError(404, "Package not found");
  await env.DB.prepare("DELETE FROM packages WHERE id = ?").bind(id).run();
  await deletePhotos(env, JSON.parse(existing.photos));
  return json({ ok: true });
}

// ---- Photos -------------------------------------------------------------------

async function uploadPhoto(request, env) {
  const type = (request.headers.get("content-type") || "").split(";")[0];
  const ext = PHOTO_TYPES[type];
  if (!ext) throw new HttpError(415, "Photos must be JPEG, PNG or WebP");
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) throw new HttpError(400, "Empty photo");
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new HttpError(413, "Photos must be 6 MB or smaller");
  const key = `${crypto.randomUUID()}.${ext}`;
  await env.PHOTOS.put(key, bytes, { metadata: { type } });
  return json({ path: key });
}

async function deletePhotos(env, paths) {
  await Promise.all(paths.filter(p => !p.startsWith("assets/")).map(p => env.PHOTOS.delete(p)));
}

async function servePhoto(env, key, user) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) throw new HttpError(404, "Not found");
  // Visitors only see photos attached to a published package; the owner sees drafts' photos too.
  const published = await env.DB.prepare(
    "SELECT 1 FROM packages, json_each(packages.photos) WHERE published = 1 AND json_each.value = ? LIMIT 1"
  ).bind(key).first();
  if (!published && !user?.is_owner) throw new HttpError(404, "Not found");
  const { value, metadata } = await env.PHOTOS.getWithMetadata(key, { type: "stream" });
  if (!value) throw new HttpError(404, "Not found");
  return new Response(value, {
    headers: {
      "content-type": metadata?.type || "image/jpeg",
      "cache-control": published ? "public, max-age=86400" : "private, no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

// ---- Enquiries ----------------------------------------------------------------

async function createEnquiry(request, env, user, ctx) {
  const db = env.DB;
  requireUser(user);
  const body = await readJson(request);
  const travellers = Number(body.travellers);
  if (!Number.isInteger(travellers) || travellers < 1 || travellers > 99) throw new HttpError(400, "Travellers must be between 1 and 99");
  const travelDate = typeof body.travel_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.travel_date) ? body.travel_date : null;
  let packageId = typeof body.package_id === "string" ? body.package_id : null;
  if (packageId && !(await db.prepare("SELECT id FROM packages WHERE id = ? AND published = 1").bind(packageId).first())) packageId = null;
  const enquiry = {
    destination: text(body.destination, 80, "Destination", { required: true }),
    name: text(body.name, 120, "Name", { required: true }),
    phone: text(body.phone, 30, "Phone") || null,
    notes: text(body.notes, 2000, "Notes") || null,
    travelDate, travellers, email: user.email
  };
  await db.prepare(
    `INSERT INTO enquiries (id, user_id, email, package_id, destination, name, phone, travel_date, travellers, notes, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`
  ).bind(crypto.randomUUID(), user.id, user.email, packageId, enquiry.destination, enquiry.name, enquiry.phone,
    travelDate, travellers, enquiry.notes, new Date().toISOString()).run();
  if (mailConfigured(env)) {
    const pkg = packageId ? await db.prepare("SELECT name FROM packages WHERE id = ?").bind(packageId).first() : null;
    background(ctx, emailEnquiry(env, { ...enquiry, packageName: pkg?.name || null }, new URL(request.url).origin));
  }
  return json({ ok: true }, 201);
}

// ---- Trip assistant -----------------------------------------------------------

function packageSummary(pkg) {
  const days = pkg.itinerary.length;
  const duration = days > 1 ? (days - 1) + " nights / " + days + " days" : days === 1 ? "1 day" : "";
  const price = pkg.price_from ? "from ₹" + pkg.price_from.toLocaleString("en-IN") + " per person" : "price on request";
  const lines = [
    "- " + pkg.name + " | " + pkg.destination + " (" + (pkg.region === "India" ? "India" : "international") + ") | "
      + pkg.style + (duration ? " | " + duration : "") + " | " + price,
    "  About: " + pkg.description
  ];
  pkg.itinerary.forEach((day, index) => lines.push("  Day " + (index + 1) + ": " + day));
  return lines.join("\n");
}

async function chatSystemPrompt(db) {
  const { results } = await db.prepare("SELECT * FROM packages WHERE published = 1 ORDER BY created_at").all();
  const contact = await getContact(db);
  const contactLines = [
    contact.phone && "Phone: " + contact.phone,
    contact.whatsapp && "WhatsApp: " + contact.whatsapp,
    contact.email && "Email: " + contact.email,
    contact.address && "Office: " + contact.address.replace(/\s*\n\s*/g, ", "),
    contact.hours && "Office hours: " + contact.hours
  ].filter(Boolean);
  return [
    "You are the friendly trip assistant on the website of Go Routes, a travel agency in Kochi, Kerala, India.",
    "All trips depart from Kochi. Customers browse packages on the website and send enquiries; the Go Routes team then replies with a quote.",
    "",
    "How to answer:",
    "- Use ONLY the packages and contact details listed below. Never invent packages, prices, discounts, dates, hotels, flights, visa rules or availability.",
    "- Prices are starting prices per person. Final quotes come from the Go Routes team.",
    "- If the answer isn't in the information below, say you don't have that detail and suggest they tap \"Continue on WhatsApp\" or open a package and tap \"Plan this trip\" to send an enquiry.",
    "- When recommending trips, name the packages exactly as written so customers can find them on the page.",
    "- Keep replies short: 2 to 5 sentences, or a short list using lines that start with \"- \". Plain text only: no tables, no headings.",
    "- Reply in the same language the customer writes in.",
    "- Only help with travel and Go Routes. Politely decline anything else.",
    "- Never ask for passport numbers, payment or card details.",
    "",
    "Published packages:",
    results.length ? results.map(row => packageSummary(rowToPackage(row))).join("\n") : "(No packages are published right now.)",
    "",
    "Contact details:",
    contactLines.length ? contactLines.join("\n") : "(Not provided. Suggest sending an enquiry with \"Plan this trip\".)"
  ].join("\n");
}

async function checkChatLimit(db, request) {
  // Count per visitor (hashed IP address, so raw addresses are never stored).
  const visitor = await sha256(request.headers.get("cf-connecting-ip") || "unknown");
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const row = await db.prepare("SELECT window_start, count FROM chat_usage WHERE visitor = ?").bind(visitor).first();
  if (row && now - row.window_start < hour && row.count >= CHAT_LIMIT_PER_HOUR) {
    throw new HttpError(429, "You’ve asked a lot of questions in a short time. Please try again later, or continue on WhatsApp.");
  }
  if (!row || now - row.window_start >= hour) {
    await db.prepare("INSERT OR REPLACE INTO chat_usage (visitor, window_start, count) VALUES (?, ?, 1)").bind(visitor, now).run();
  } else {
    await db.prepare("UPDATE chat_usage SET count = count + 1 WHERE visitor = ?").bind(visitor).run();
  }
  if (Math.random() < 0.02) {
    await db.prepare("DELETE FROM chat_usage WHERE window_start < ?").bind(now - 24 * hour).run();
  }
}

async function chat(request, env) {
  if (!env.AI) throw new HttpError(503, "The trip assistant isn’t available right now.");
  const body = await readJson(request);
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-CHAT_HISTORY)
    .map(m => ({ role: m.role, content: m.content.trim().slice(0, 1000) }));
  if (!history.length || history[history.length - 1].role !== "user") throw new HttpError(400, "Type a question first");

  await checkChatLimit(env.DB, request);
  const messages = [{ role: "system", content: await chatSystemPrompt(env.DB) }, ...history];
  // The model "thinks" before answering by default, and that thinking used up the token budget about half
  // the time, leaving an empty reply. Short FAQ-style answers don't need it, so it's switched off.
  // An empty or failed answer is tried once more before the visitor sees an error.
  for (let attempt = 1; attempt <= 2; attempt++) {
    let result;
    try {
      result = await env.AI.run(CHAT_MODEL, {
        messages,
        max_completion_tokens: 700,
        temperature: 0.3,
        chat_template_kwargs: { enable_thinking: false }
      });
    } catch (error) {
      console.error("chat model error", attempt, error);
      if (attempt === 2) {
        throw new HttpError(503, "The trip assistant is busy right now. Please try again in a moment, or continue on WhatsApp.");
      }
      continue;
    }
    // Workers AI returns an OpenAI-style object for this model; older models use { response }.
    const reply = String(result?.choices?.[0]?.message?.content ?? result?.response ?? "").trim();
    if (reply) return json({ reply });
    console.error("chat empty reply", attempt, result?.choices?.[0]?.finish_reason, JSON.stringify(result?.usage ?? {}));
  }
  throw new HttpError(503, "The trip assistant couldn’t answer that. Please try again, or continue on WhatsApp.");
}


// ---- Forgot password (free: no email) -------------------------------------------
// Customers ask for help; an owner creates a one-time reset link and sends it (e.g. on WhatsApp).
// Owners can also reset their own password with a recovery code they saved earlier.

const RESET_LINK_HOURS = 24;
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L

const normaliseCode = code => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function tooManyAttempts(db, key, max = MAX_FAILED_LOGINS) {
  const attempts = await db.prepare("SELECT failures, window_start FROM login_attempts WHERE email = ?").bind(key).first();
  return attempts && Date.now() - attempts.window_start < LOGIN_WINDOW_MS && attempts.failures >= max;
}

async function recordFailure(db, key) {
  const now = Date.now();
  await db.prepare(
    `INSERT INTO login_attempts (email, failures, window_start) VALUES (?, 1, ?)
     ON CONFLICT (email) DO UPDATE SET failures = CASE WHEN ? - window_start < ? THEN failures + 1 ELSE 1 END,
       window_start = CASE WHEN ? - window_start < ? THEN window_start ELSE ? END`
  ).bind(key, now, now, LOGIN_WINDOW_MS, now, LOGIN_WINDOW_MS, now).run();
}

async function setPassword(db, userId, password) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  await db.batch([
    db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?").bind(await hashPassword(password, salt), salt, userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId), // sign out everywhere
    db.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM password_help WHERE user_id = ?").bind(userId)
  ]);
}

async function requestPasswordHelp(request, env) {
  const db = env.DB;
  const body = await readJson(request);
  const email = text(body.email, 254, "Email", { required: true }).toLowerCase();
  const user = await db.prepare("SELECT id, name, email FROM users WHERE email = ?").bind(email).first();
  // Same answer whether or not the account exists, so nobody can test which emails have accounts.
  if (!user) return json({ ok: true });
  // Email the link automatically, at most 3 times per 15 minutes per address.
  const key = "resetmail:" + email;
  if (mailConfigured(env) && !(await tooManyAttempts(db, key, 3))) {
    await recordFailure(db, key);
    const link = await issueResetLink(db, user.id, request.url);
    const sent = await sendMail(env, {
      to: user.email,
      subject: "Reset your Go Routes password",
      heading: "Reset your password",
      paragraphs: ["Hi " + user.name + ",", "Someone (hopefully you) asked to reset the password for your Go Routes account. "
        + "Use the button below to choose a new password. The link works once and expires in " + RESET_LINK_HOURS + " hours.",
        "If you didn’t ask for this, you can ignore this email. Your password won’t change."],
      button: { text: "Choose a new password", url: link }
    });
    if (sent.ok) return json({ ok: true });
    console.error("reset email failed", sent.reason);
  }
  await db.prepare("INSERT OR REPLACE INTO password_help (user_id, requested_at) VALUES (?, ?)")
    .bind(user.id, new Date().toISOString()).run();
  return json({ ok: true });
}

async function listPasswordHelp(db) {
  const { results } = await db.prepare(
    `SELECT h.user_id, h.requested_at, u.name, u.email, u.is_owner,
       (SELECT phone FROM enquiries e WHERE e.user_id = h.user_id AND e.phone IS NOT NULL ORDER BY e.created_at DESC LIMIT 1) AS phone
     FROM password_help h JOIN users u ON u.id = h.user_id ORDER BY h.requested_at DESC LIMIT 50`).all();
  return json({ requests: results });
}

async function createResetLink(request, db) {
  const email = text((await readJson(request)).email, 254, "Email", { required: true }).toLowerCase();
  const user = await db.prepare(
    `SELECT u.id, u.name, u.email,
       (SELECT phone FROM enquiries e WHERE e.user_id = u.id AND e.phone IS NOT NULL ORDER BY e.created_at DESC LIMIT 1) AS phone
     FROM users u WHERE u.email = ?`).bind(email).first();
  if (!user) throw new HttpError(404, "No account uses this email.");
  const link = await issueResetLink(db, user.id, request.url);
  return json({ link, name: user.name, email: user.email, phone: user.phone, expiresHours: RESET_LINK_HOURS });
}

// Creates a one-time reset link (replacing older ones) and clears the user's pending help request.
async function issueResetLink(db, userId, requestUrl) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + RESET_LINK_HOURS * 3600000).toISOString();
  await db.batch([
    db.prepare("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?").bind(userId, new Date().toISOString()),
    db.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256(token), userId, expires),
    db.prepare("DELETE FROM password_help WHERE user_id = ?").bind(userId)
  ]);
  return new URL("/?reset=" + token, requestUrl).href;
}

async function resetWithLink(request, db) {
  const body = await readJson(request);
  const token = typeof body.token === "string" && /^[0-9a-f]{64}$/.test(body.token) ? body.token : "";
  const password = typeof body.password === "string" ? body.password : "";
  const row = token && await db.prepare(
    "SELECT r.user_id FROM password_resets r WHERE r.token_hash = ? AND r.expires_at > ?"
  ).bind(await sha256(token), new Date().toISOString()).first();
  if (!row) throw new HttpError(400, "This reset link has expired or was already used. Ask the Go Routes team for a new one.");
  checkNewPassword(password);
  await setPassword(db, row.user_id, password);
  const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(row.user_id).first();
  return startSession(request, db, user);
}

async function createRecoveryCode(db, user) {
  requireOwner(user);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const raw = [...bytes].map(b => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join("");
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  await db.prepare(
    "INSERT OR REPLACE INTO recovery_codes (user_id, code_hash, salt, created_at) VALUES (?, ?, ?, ?)"
  ).bind(user.id, await hashPassword(raw, salt), salt, new Date().toISOString()).run();
  return json({ code: raw.match(/.{4}/g).join("-") });
}

async function recoverWithCode(request, db) {
  const body = await readJson(request);
  const email = text(body.email, 254, "Email", { required: true }).toLowerCase();
  const code = normaliseCode(body.code);
  const password = typeof body.password === "string" ? body.password : "";
  const key = "recover:" + email;
  if (await tooManyAttempts(db, key)) throw new HttpError(429, "Too many attempts. Please wait 15 minutes and try again.");
  const row = await db.prepare(
    "SELECT u.*, r.code_hash, r.salt AS code_salt FROM users u JOIN recovery_codes r ON r.user_id = u.id WHERE u.email = ?"
  ).bind(email).first();
  const valid = row && code.length === 16 && sameText(await hashPassword(code, row.code_salt), row.code_hash);
  if (!valid) {
    await recordFailure(db, key);
    throw new HttpError(400, "That email and recovery code don’t match.");
  }
  checkNewPassword(password);
  await setPassword(db, row.id, password);
  // A recovery code works once; the owner creates a new one from the dashboard.
  await db.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(row.id).run();
  await db.prepare("DELETE FROM login_attempts WHERE email = ?").bind(key).run();
  return startSession(request, db, row);
}


// ---- Email (free: sent from the owner's Gmail through a Google Apps Script web app) -------------
// Setup: email/google-apps-script.gs and README.md. Needs two Worker secrets: MAIL_URL and MAIL_SECRET.

const mailConfigured = env => Boolean(env.MAIL_URL && env.MAIL_SECRET);

function background(ctx, promise) {
  const safe = promise.catch(error => console.error("background task failed", error));
  if (ctx?.waitUntil) ctx.waitUntil(safe);
  return safe;
}

const htmlEscape = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function renderEmail({ heading, paragraphs = [], rows = [], button }) {
  const text = [heading, "", ...paragraphs, ...rows.map(([k, v]) => k + ": " + v),
    ...(button ? ["", button.text + ": " + button.url] : []), "", "Go Routes · Kochi, Kerala"].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#102b4a">
  <p style="font-size:20px;font-weight:bold;color:#1268ad;margin:0 0 16px">Go Routes</p>
  <h1 style="font-size:22px;margin:0 0 14px">${htmlEscape(heading)}</h1>
  ${paragraphs.map(p => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${htmlEscape(p)}</p>`).join("")}
  ${rows.length ? `<table style="font-size:15px;border-collapse:collapse;margin:6px 0 14px">${rows.map(([k, v]) =>
    `<tr><td style="padding:4px 14px 4px 0;color:#455d75;vertical-align:top">${htmlEscape(k)}</td><td style="padding:4px 0;white-space:pre-wrap">${htmlEscape(v)}</td></tr>`).join("")}</table>` : ""}
  ${button ? `<p style="margin:20px 0"><a href="${htmlEscape(button.url)}" style="background:#1268ad;color:#fff;padding:12px 20px;border-radius:7px;text-decoration:none;font-weight:bold">${htmlEscape(button.text)}</a></p>
  <p style="font-size:13px;color:#455d75">If the button doesn’t work, copy this link: ${htmlEscape(button.url)}</p>` : ""}
  <p style="font-size:13px;color:#455d75;margin-top:24px">Go Routes · Kochi, Kerala</p></div>`;
  return { text, html };
}

async function sendMail(env, { to, subject, replyTo, ...content }) {
  if (!mailConfigured(env)) return { ok: false, reason: "email isn’t set up yet" };
  const { text, html } = renderEmail(content);
  try {
    const response = await fetch(env.MAIL_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: env.MAIL_SECRET, to, subject, text, html, replyTo: replyTo || "", fromName: "Go Routes" }),
      redirect: "follow"
    });
    const data = await response.json().catch(() => null);
    return data?.ok ? { ok: true } : { ok: false, reason: data?.error || "the email script replied with HTTP " + response.status };
  } catch (error) {
    return { ok: false, reason: "couldn’t reach the email script (" + (error?.message || error) + ")" };
  }
}

async function emailEnquiry(env, enquiry, origin) {
  const contact = await getContact(env.DB);
  let teamTo = contact.email;
  if (!teamTo) {
    const { results } = await env.DB.prepare("SELECT email FROM users WHERE is_owner = 1").all();
    teamTo = results.map(r => r.email).join(",");
  }
  const rows = [
    ["Name", enquiry.name], ["Email", enquiry.email], ["Phone", enquiry.phone || "Not given"],
    ["Package", enquiry.packageName || "No specific package"], ["Destination", enquiry.destination],
    ["Travel date", enquiry.travelDate || "Flexible"], ["Travellers", String(enquiry.travellers)],
    ...(enquiry.notes ? [["Notes", enquiry.notes]] : [])
  ];
  const jobs = [];
  if (teamTo) {
    jobs.push(sendMail(env, {
      to: teamTo, replyTo: enquiry.email,
      subject: "New enquiry: " + (enquiry.packageName || enquiry.destination) + " (" + enquiry.name + ")",
      heading: "New enquiry from " + enquiry.name,
      paragraphs: ["Reply to this email to answer the customer directly."],
      rows,
      button: { text: "Open the dashboard", url: origin + "/admin.html" }
    }));
  }
  jobs.push(sendMail(env, {
    to: enquiry.email, replyTo: contact.email || "",
    subject: "We received your Go Routes enquiry",
    heading: "Thanks, " + enquiry.name + "!",
    paragraphs: ["We’ve received your enquiry and will reply with a quote soon."
      + (contact.whatsapp ? " For a faster answer, message us on WhatsApp: " + contact.whatsapp + "." : ""),
      "Here’s what you sent:"],
    rows: rows.filter(([k]) => k !== "Email"),
    button: { text: "See your enquiries", url: origin + "/enquiries.html#enquiries" }
  }));
  const results = await Promise.all(jobs);
  for (const r of results) if (!r.ok) console.error("enquiry email failed", r.reason);
}
