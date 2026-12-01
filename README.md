# Go Routes

Static travel website with an owner dashboard, backed by [Supabase](https://supabase.com).

- **Customers** browse published packages without an account. Signing in (an emailed link, no password) lets them save favourites and send enquiries.
- **The owner** signs in at `/admin.html` to add and edit packages, upload photos, save drafts, publish or unpublish, and read enquiries.

Until `config.js` is filled in, the site shows the built-in sample packages and the enquiry form downloads a text brief, like before.

## Setup

1. **Create a Supabase project** at supabase.com (free tier is fine).
2. **Create the database.** In the Supabase dashboard, open *SQL Editor*, paste the contents of `supabase/schema.sql` and run it.
   To start with the existing sample trips, also run `supabase/seed.sql`.
3. **Connect the website.** In *Project Settings → API*, copy the *Project URL* and the *anon public* key into `config.js`.
   The anon key is designed to be public; row-level security in the schema controls who can read and change what.
4. **Allow sign-in links back to the site.** In *Authentication → URL Configuration*, set *Site URL* to the live site
   (`https://go-routes.go-routes.workers.dev`) and add these to *Redirect URLs*:
   - `https://go-routes.go-routes.workers.dev/**`
   - `http://localhost:8000/**` (for testing locally)
5. **Make yourself the owner.** Open `/admin` (`/admin.html` locally), sign in with your email, and open the link you receive.
   The page will show a one-line SQL command with your user ID. Run it in the SQL editor and refresh.

Supabase's built-in email sender is limited to a few emails per hour. Before launch, set up your own SMTP
provider under *Authentication → Emails → SMTP settings* so customers reliably receive sign-in links.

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
Drafts and their photos are invisible to customers; the database enforces this, not just the page.

## Run locally

```sh
python -m http.server 8000
```

Then open http://localhost:8000. Pages use ES modules, so opening `index.html` directly from disk won't work.

## Files

- `index.html`, `app.js`: public site
- `admin.html`, `admin.js`: owner dashboard
- `lib.js`: Supabase client and shared helpers
- `config.js`: Supabase URL and anon key
- `samples.js`: packages shown before Supabase is connected
- `supabase/schema.sql`: tables, security rules and the photo bucket
- `supabase/seed.sql`: optional sample packages
