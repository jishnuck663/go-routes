# Go Routes

Travel website on Cloudflare Workers with an owner dashboard.

One sign-in for everyone: the **Sign in** link in the website header.

- **Without an account**, anyone can browse destinations and packages, search with the trip finder, open
  day-by-day itineraries, ask the trip assistant and message on WhatsApp.
- **With a free customer account** they stay on the website and also get **My account** (`/enquiries`):
  saved favourites, recently viewed trips (travel history), their enquiries and replies, and travel preferences
  (destination, style, travellers, phone) that start the trip finder and fill in enquiry forms.
  All of it is stored on the account in D1, so it is the same on every device they sign in on.
- Signed-in customers see a header with a **call** button (the phone from Contact details), a **♥** with their
  saved count, and an **account menu** (My account, Saved trips, Recently viewed, My enquiries, Preferences,
  Sign out). A red dot on the menu means the team has replied to an enquiry they haven't opened yet.
- On phones (700px wide or less) Destinations, Packages, About and Plan my trip move into a **☰ menu**.
- The homepage opens with a **photo slider** (`hero.js`): Bali, Maldives, Thailand, Rajasthan and Kashmir.
  The photos slide on their own every 6 seconds (no buttons); they wait while the mouse is over them, and
  each slide's button shows that destination's trips. Slides are in `index.html` (section `hero`).
  Slider photos are in `assets/slides/` (2400px wide, plus a 1200px copy that phones download instead).
  They are from Unsplash (free to use under the Unsplash License): Maldives by Mike Swigunski,
  Thailand by Christopher Chung, Amer Fort by Vishal Chokkala, Srinagar by Lalit Regar.
- **Owners** use the same Sign in and are taken straight to the dashboard (`/admin`) to manage packages,
  photos, contact details, enquiries and the team. Signing out returns to the website.
- Customers who open `/admin` are sent back to the website; signed-out visitors are shown the Sign in.

## How it's built

| Part | Where |
| --- | --- |
| Website pages | `index.html`, `app.js` (public), `enquiries.html`, `enquiries.js` (customer), `admin.html`, `admin.js` (owner), `style.css`, `assets/` |
| API | `worker/index.js`, served at `/api/*` |
| Database | Cloudflare **D1** (binding `DB`), tables in `worker/schema.js` |
| Photos | Cloudflare **KV** (binding `PHOTOS`) |
| Trip assistant | Cloudflare **Workers AI** (binding `AI`), model `@cf/google/gemma-4-26b-a4b-it`, in `worker/index.js` → `chat` |
| Deploy settings | `wrangler.jsonc`; `.assetsignore` lists files that are not served |

Pushing to `main` on GitHub deploys automatically through Cloudflare Workers Builds.
On the first deploy, Wrangler creates the D1 database and the KV namespace, and the Worker creates its
tables and loads the sample packages on its first request. No setup in the dashboard is needed for that.

## Handing the site over to the business owner

Everything is done on the website itself; nobody needs the Cloudflare dashboard.

1. **First-time setup.** While the site has no owner, `/admin` shows *Set up the owner account*.
   The first account created there becomes the owner, and the setup form then disappears for good.
   Do this together with the client, or right after deploying, so nobody else claims it first.
2. **Owner dashboard** (`/admin`), with four tabs:
   - **Packages**: add or edit trips, upload photos, save drafts, publish or unpublish.
   - **Enquiries**: customer enquiries, marked *New* or *Replied*.
   - **Contact details**: phone, WhatsApp, email, address and office hours, shown on the website
     (Call / WhatsApp / Email buttons and the footer). Empty fields are hidden.
   - **Account & team**: change password, and add or remove other owners. A new owner first creates an
     account on the website (*Sign in → Create an account*), then an existing owner adds their email.
3. **If you set the site up yourself:** create the owner account, add the client's email under
   *Account & team* once they've registered, and let them remove your account.

## Trip assistant and WhatsApp

- The round **chat bubble** button (bottom right) opens a chat that answers questions using only the **published** packages and the
  contact details (drafts are never shared with it). It runs on Cloudflare Workers AI's free daily allowance
  (10,000 Neurons/day ≈ 150–200 questions/day). Each visitor can ask 30 questions per hour.
- **WhatsApp:** once a WhatsApp number is saved under *Dashboard → Contact details*, the site shows a floating
  **WhatsApp** button, a **Continue on WhatsApp** button in the chat (pre-filled with what the customer asked),
  and **WhatsApp us about this trip** in each trip's details.
- AI answers can be wrong; the chat says so, and quotes always come from the team.

## Automatic emails (free, from your Gmail)

When set up, the website emails **password reset links** to customers and owners automatically, sends every
**new enquiry** to the business email (Contact details, or the owners if empty), and sends customers an
**enquiry confirmation**. Emails go out from the business Gmail through a Google Apps Script (about 100/day).
Without it, everything still works: reset links are sent by the owner from *Account & team*.

Setup (once):
1. Signed in to the business Gmail, open https://script.google.com → **New project**.
2. Replace the editor contents with `email/google-apps-script.gs`. Set `SECRET` to the `MAIL_SECRET`
   value from your local `.env` file (keep it private).
3. **Deploy → New deployment** → type **Web app** → *Execute as*: **Me** → *Who has access*: **Anyone** → **Deploy**,
   and allow the permissions. Copy the **Web app URL** (ends in `/exec`).
4. Cloudflare dashboard → **Workers & Pages → go-routes → Settings → Variables and Secrets** → add two
   **Secrets**: `MAIL_URL` = the Web app URL, `MAIL_SECRET` = the same secret. Secrets survive future deploys.
5. In the owner dashboard → **Account & team → Automatic emails → Send me a test email**.

## How packages work

| Field | Notes |
| --- | --- |
| Name | Required, even for a draft |
| Destination, region | Region decides whether it appears under *International* or *Holidays in India* |
| Travel style | Honeymoon, Family, Adventure or Pilgrimage |
| Itinerary | One line per day; 5 lines show as “4 nights / 5 days” |
| Starting price | Optional, shown as “From ₹… per person” |
| Photos | Up to 12; the first is the cover. Large phone photos are resized before upload |

A draft only needs a name. Publishing requires a destination, style, description and itinerary.
Drafts and their photos are hidden from customers; the API enforces this.

## Accounts and security

- Passwords are hashed with PBKDF2-SHA256 (100,000 iterations) and a random salt; they are never stored as typed.
- Sessions are random tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, stored hashed, valid for 30 days.
- After 10 wrong passwords, sign-in for that email is paused for 15 minutes.
- Requests that change data must send the `x-go-routes: 1` header, which blocks cross-site form attacks.
- **Forgot password (free, no email):** customers tap *Sign in → Forgot password?*; the request appears under
  *Dashboard → Account & team*, where an owner creates a one-time reset link (valid 24 hours) and sends it with
  *Send on WhatsApp* or *Copy link*. Owners can also create a reset link for any account, including another owner.
- **Owner recovery code:** under *Account & team*, an owner creates a recovery code and keeps it safe. If they forget
  their password: *Sign in → Forgot password? → Owner? Reset with your recovery code*. Each code works once.
  Codes, reset links and passwords are stored only as hashes.

## Run locally

Needs Node.js. `npx wrangler dev` runs the site, API, and a local D1/KV at http://localhost:8787.
A plain file server (`python -m http.server`) shows the built-in sample packages only, without accounts.
