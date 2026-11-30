"use strict";

const destinations = {
  Bali: "Indonesia",
  Thailand: "Southeast Asia",
  Maldives: "Indian Ocean",
  Vietnam: "Southeast Asia",
  Rajasthan: "India",
  Kashmir: "India",
  Varanasi: "India"
};

const trips = [
  { destination: "Bali", name: "Ubud & the Bali coast", style: "Honeymoon", days: 6, description: "Rice terraces, cliffside sunsets and time to unwind together.", stops: ["Arrive in Bali and settle into Ubud.", "Visit the Tegallalang rice terraces and explore Ubud.", "Spend a free day at your own pace.", "Travel south for Uluwatu and a sunset by the coast.", "Take an optional boat trip to Nusa Penida.", "Leave for the airport."] },
  { destination: "Bali", name: "Bali beach break for two", style: "Honeymoon", days: 4, image: "assets/hero.jpg", description: "A shorter getaway with coastal walks, slow mornings and an evening by Jimbaran Bay.", stops: ["Arrive in Bali and settle into your stay near the coast.", "Explore Uluwatu and watch the sun set from the cliffs.", "Spend a free morning by the beach and plan a dinner at Jimbaran Bay.", "Leave for the airport."] },
  { destination: "Thailand", name: "Phuket & the islands", style: "Family", days: 5, description: "Beach time and island hopping with room for the whole family.", stops: ["Arrive in Phuket.", "Walk through Phuket Old Town.", "Take a guided island boat tour, weather permitting.", "Spend a free day at the beach.", "Leave for the airport."] },
  { destination: "Maldives", name: "An island escape", style: "Honeymoon", days: 4, description: "Slow mornings, lagoon swims and sunsets over the Indian Ocean.", stops: ["Arrive in Malé and transfer to your island.", "Explore the lagoon with a local snorkelling guide.", "Spend a free day by the water.", "Transfer back to Malé for departure."] },
  { destination: "Rajasthan", name: "Forts & palaces of Rajasthan", style: "Family", days: 6, description: "Explore historic forts, old markets and lakeside palaces.", stops: ["Arrive in Jaipur.", "Explore Amber Fort and Jaipur’s old city.", "Travel to Jodhpur.", "Visit Mehrangarh Fort and continue to Udaipur.", "Explore Udaipur’s City Palace and lakeside lanes.", "Leave for the airport."] },
  { destination: "Vietnam", name: "Northern Vietnam outdoors", style: "Adventure", days: 6, description: "Limestone peaks, river valleys and a trek through the hills.", stops: ["Arrive in Hanoi.", "Explore the Old Quarter.", "Take a boat trip among Ninh Binh’s limestone peaks.", "Travel to Mai Chau.", "Explore village trails with a local guide.", "Return to Hanoi for departure."] },
  { destination: "Bali", name: "Bali beyond the beach", style: "Adventure", days: 5, description: "Volcanic landscapes, forest trails and waterfalls.", stops: ["Arrive in Bali and transfer to Ubud.", "Explore Ubud’s walking trails.", "Take a guided Mount Batur trek, conditions permitting.", "Visit a waterfall and spend the afternoon at leisure.", "Leave for the airport."] },
  { destination: "Kashmir", name: "Lakes & valleys of Kashmir", style: "Family", days: 5, description: "A shikara ride on Dal Lake and day trips into the mountains.", stops: ["Arrive in Srinagar and take a shikara ride on Dal Lake.", "Explore the Mughal gardens and Srinagar’s old city.", "Visit Gulmarg, weather permitting.", "Take a day trip to Pahalgam.", "Leave for the airport."] },
  { destination: "Varanasi", name: "Varanasi on the Ganges", style: "Pilgrimage", days: 4, description: "Temple visits, a sunrise boat ride and an evening by the ghats.", stops: ["Arrive in Varanasi and walk along the ghats.", "Take a sunrise boat ride, visit Kashi Vishwanath Temple and attend the evening Ganga Aarti.", "Visit the Buddhist pilgrimage sites at Sarnath.", "Leave for the airport."] }
];

const destination = document.querySelector("#destination");
const travelStyle = document.querySelector("#travel-style");
const briefDestination = document.querySelector("#brief-destination");
const details = document.querySelector("#details");
const enquiry = document.querySelector("#enquiry");
const filterButtons = document.querySelectorAll("[data-filter]");
const packageHeading = document.querySelector("#package-heading");
const activeDestination = document.querySelector("#active-destination");
const clearDestination = document.querySelector("#clear-destination");
let selectedTrip = null;

function photoUrl(place) {
  return "assets/" + place.toLowerCase() + ".jpg";
}

for (const place of Object.keys(destinations)) {
  destination.add(new Option(place, place));
  briefDestination.add(new Option(place, place));
}
briefDestination.add(new Option("Help me decide", "Help me decide"));

function renderDestinations(container, places) {
  container.innerHTML = places.map(([place]) => {
    const count = trips.filter(trip => trip.destination === place).length;
    return `
      <a href="#packages" class="destination-card" data-browse data-place="${place}">
        <img src="${photoUrl(place)}" alt="" loading="lazy">
        <span><strong>${place}</strong><small>${count} ${count === 1 ? "package" : "packages"}</small></span>
      </a>`;
  }).join("");
}

const places = Object.entries(destinations);
renderDestinations(document.querySelector("#international-destinations"), places.filter(([, region]) => region !== "India"));
renderDestinations(document.querySelector("#indian-destinations"), places.filter(([, region]) => region === "India"));

function renderTrips() {
  const place = destination.value;
  const style = travelStyle.value;
  const matching = trips.filter(trip => (!place || trip.destination === place) && (!style || trip.style === style));
  for (const button of filterButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.filter === style));
  }
  packageHeading.textContent = place === "Bali" && style === "Honeymoon"
    ? "Bali couple packages"
    : place ? place + " tour packages" : "Tour packages";
  activeDestination.hidden = !place;
  clearDestination.textContent = place + " ×";
  clearDestination.setAttribute("aria-label", "Clear " + place + " destination filter");
  const count = matching.length;
  document.querySelector("#results").textContent = count
    ? count + (count === 1 ? " trip" : " trips") + (place ? " in " + place : "")
    : "No trips match these filters. Try another destination or travel style.";
  document.querySelector("#package-grid").innerHTML = matching.map(trip => `
    <article class="package-card">
      <img src="${trip.image || photoUrl(trip.destination)}" alt="" loading="lazy">
      <div class="card-copy">
        <p>${trip.destination} · ${trip.days - 1} nights / ${trip.days} days · ${trip.style}</p>
        <h3>${trip.name}</h3><p>${trip.description}</p>
        <button type="button" class="outline" data-trip="${trips.indexOf(trip)}">View itinerary</button>
      </div>
    </article>`).join("");
}

function openBrief(trip) {
  selectedTrip = trip;
  briefDestination.value = trip?.destination || destination.value || "Help me decide";
  document.querySelector("#brief-status").textContent = "";
  enquiry.showModal();
}

briefDestination.addEventListener("change", () => {
  if (selectedTrip?.destination !== briefDestination.value) selectedTrip = null;
});

document.addEventListener("click", event => {
  const browse = event.target.closest("[data-browse]");
  if (browse) {
    destination.value = browse.dataset.place || "";
    travelStyle.value = browse.dataset.style || "";
    renderTrips();
    packageHeading.focus({ preventScroll: true });
    return;
  }

  const button = event.target.closest("button");
  if (!button) return;

  if (button.hasAttribute("data-enquire")) openBrief(null);
  if (button.hasAttribute("data-filter")) {
    travelStyle.value = button.dataset.filter;
    renderTrips();
  }
  if (button.hasAttribute("data-trip")) {
    const trip = trips[Number(button.dataset.trip)];
    document.querySelector("#detail-content").innerHTML = `
      <p class="eyebrow">${trip.days - 1} NIGHTS / ${trip.days} DAYS · FROM KOCHI</p>
      <h2 id="details-title">${trip.name}</h2><p>${trip.description}</p>
      <h3>Sample day-by-day itinerary</h3>
      <ol>${trip.stops.map(stop => "<li>" + stop + "</li>").join("")}</ol>
      <button type="button" id="plan-this-trip" class="button">Plan this trip</button>`;
    document.querySelector("#plan-this-trip").addEventListener("click", () => {
      details.close();
      openBrief(trip);
    });
    details.showModal();
  }
});

clearDestination.addEventListener("click", () => {
  destination.value = "";
  renderTrips();
  packageHeading.focus({ preventScroll: true });
});

document.querySelector("#finder").addEventListener("submit", event => {
  event.preventDefault();
  renderTrips();
  packageHeading.focus({ preventScroll: true });
  document.querySelector("#packages").scrollIntoView();
});

document.querySelector("#brief").addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const lines = [
    "Go Routes | Trip brief",
    "Departure city: Kochi, India",
    "Destination: " + data.get("destination"),
    "Preferred date: " + (data.get("date") || "Flexible"),
    "Travellers: " + data.get("travellers")
  ];
  if (selectedTrip) lines.push("Sample itinerary: " + selectedTrip.name);
  if (data.get("notes").trim()) lines.push("", "Trip preferences", data.get("notes").trim());
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "go-routes-trip-brief.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  document.querySelector("#brief-status").textContent = "Your trip brief is ready to share.";
});

renderTrips();

