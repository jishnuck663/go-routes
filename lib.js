import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const BUCKET = "package-photos";
export const STYLES = ["Honeymoon", "Family", "Adventure", "Pilgrimage"];
export const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = configured
  ? (await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")).createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = value => String(value ?? "").replace(/[&<>"']/g, c => entities[c]);

export const isSitePhoto = path => path.startsWith("assets/");

// Returns a function that maps a stored photo path to a displayable URL.
export async function resolvePhotos(paths) {
  const stored = [...new Set(paths.filter(path => path && !isSitePhoto(path)))];
  const urls = new Map();
  if (stored.length && supabase) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(stored, 60 * 60 * 6);
    for (const item of data || []) if (item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return path => (isSitePhoto(path) ? path : urls.get(path) || "");
}

export function durationLabel(pkg) {
  const days = pkg.itinerary.length;
  if (!days) return "";
  return days === 1 ? "1 day" : `${days - 1} ${days === 2 ? "night" : "nights"} / ${days} days`;
}

export const priceLabel = pkg =>
  pkg.price_from ? "From ₹" + pkg.price_from.toLocaleString("en-IN") + " per person" : "";

export function sendSignInLink(email) {
  return supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname }
  });
}

export async function checkOwner(user) {
  if (!user) return false;
  const { data } = await supabase.from("package_owners").select("user_id").eq("user_id", user.id).maybeSingle();
  return Boolean(data);
}
