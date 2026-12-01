// D1 tables. Created automatically by the Worker on its first request (CREATE ... IF NOT EXISTS).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    is_owner INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    email TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    window_start INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS packages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    destination TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT 'International',
    style TEXT,
    price_from INTEGER,
    description TEXT NOT NULL DEFAULT '',
    itinerary TEXT NOT NULL DEFAULT '[]',
    photos TEXT NOT NULL DEFAULT '[]',
    published INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS favourites (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    package_id TEXT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, package_id)
  )`,
  `CREATE TABLE IF NOT EXISTS viewed (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    package_id TEXT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    viewed_at TEXT NOT NULL,
    PRIMARY KEY (user_id, package_id)
  )`,
  `CREATE TABLE IF NOT EXISTS preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS enquiries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    package_id TEXT REFERENCES packages(id) ON DELETE SET NULL,
    destination TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    travel_date TEXT,
    travellers INTEGER NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS enquiry_seen (
    enquiry_id TEXT PRIMARY KEY REFERENCES enquiries(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seen_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS password_help (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    requested_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS recovery_codes (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chat_usage (
    visitor TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS enquiries_created ON enquiries(created_at)`
];

// The original sample trips, loaded once into an empty database as published packages.
const trip = (name, destination, region, style, description, itinerary) =>
  ({ name, destination, region, style, description, itinerary, photos: ["assets/" + destination.toLowerCase() + ".jpg"] });

export const SEED_PACKAGES = [
  trip("Ubud & the Bali coast", "Bali", "International", "Honeymoon", "Rice terraces, cliffside sunsets and time to unwind together.", ["Arrive in Bali and settle into Ubud.", "Visit the Tegallalang rice terraces and explore Ubud.", "Spend a free day at your own pace.", "Travel south for Uluwatu and a sunset by the coast.", "Take an optional boat trip to Nusa Penida.", "Leave for the airport."]),
  { ...trip("Bali beach break for two", "Bali", "International", "Honeymoon", "A shorter getaway with coastal walks, slow mornings and an evening by Jimbaran Bay.", ["Arrive in Bali and settle into your stay near the coast.", "Explore Uluwatu and watch the sun set from the cliffs.", "Spend a free morning by the beach and plan a dinner at Jimbaran Bay.", "Leave for the airport."]), photos: ["assets/hero.jpg"] },
  trip("Phuket & the islands", "Thailand", "International", "Family", "Beach time and island hopping with room for the whole family.", ["Arrive in Phuket.", "Walk through Phuket Old Town.", "Take a guided island boat tour, weather permitting.", "Spend a free day at the beach.", "Leave for the airport."]),
  trip("An island escape", "Maldives", "International", "Honeymoon", "Slow mornings, lagoon swims and sunsets over the Indian Ocean.", ["Arrive in Malé and transfer to your island.", "Explore the lagoon with a local snorkelling guide.", "Spend a free day by the water.", "Transfer back to Malé for departure."]),
  trip("Forts & palaces of Rajasthan", "Rajasthan", "India", "Family", "Explore historic forts, old markets and lakeside palaces.", ["Arrive in Jaipur.", "Explore Amber Fort and Jaipur’s old city.", "Travel to Jodhpur.", "Visit Mehrangarh Fort and continue to Udaipur.", "Explore Udaipur’s City Palace and lakeside lanes.", "Leave for the airport."]),
  trip("Northern Vietnam outdoors", "Vietnam", "International", "Adventure", "Limestone peaks, river valleys and a trek through the hills.", ["Arrive in Hanoi.", "Explore the Old Quarter.", "Take a boat trip among Ninh Binh’s limestone peaks.", "Travel to Mai Chau.", "Explore village trails with a local guide.", "Return to Hanoi for departure."]),
  trip("Bali beyond the beach", "Bali", "International", "Adventure", "Volcanic landscapes, forest trails and waterfalls.", ["Arrive in Bali and transfer to Ubud.", "Explore Ubud’s walking trails.", "Take a guided Mount Batur trek, conditions permitting.", "Visit a waterfall and spend the afternoon at leisure.", "Leave for the airport."]),
  trip("Lakes & valleys of Kashmir", "Kashmir", "India", "Family", "A shikara ride on Dal Lake and day trips into the mountains.", ["Arrive in Srinagar and take a shikara ride on Dal Lake.", "Explore the Mughal gardens and Srinagar’s old city.", "Visit Gulmarg, weather permitting.", "Take a day trip to Pahalgam.", "Leave for the airport."]),
  trip("Varanasi on the Ganges", "Varanasi", "India", "Pilgrimage", "Temple visits, a sunrise boat ride and an evening by the ghats.", ["Arrive in Varanasi and walk along the ghats.", "Take a sunrise boat ride, visit Kashi Vishwanath Temple and attend the evening Ganga Aarti.", "Visit the Buddhist pilgrimage sites at Sarnath.", "Leave for the airport."])
];
