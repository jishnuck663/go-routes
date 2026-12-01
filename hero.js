// Homepage photo slider: the photos slide on their own every few seconds (no buttons).
// It waits while the mouse is over it or someone is using the keyboard inside it, so they can read
// and click the slide's button. It also waits while the tab is in the background, and doesn't move
// at all for visitors who have asked their device for reduced motion.
const hero = document.querySelector("#hero");
const track = document.querySelector("#hero-track");
if (hero && track) {
  const slides = [...track.children];
  const INTERVAL = 6000;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let index = 0;
  let timer = null;
  let hovering = false;
  let focused = false;

  function show(next) {
    index = (next + slides.length) % slides.length;
    track.style.transform = `translateX(-${index * 100}%)`;
    slides.forEach((slide, i) => {
      slide.inert = i !== index; // only the visible slide's button can be tabbed to
      slide.setAttribute("aria-hidden", String(i !== index));
    });
    // Load the photo after this one early, so it's ready when it slides in.
    const upcoming = slides[(index + 1) % slides.length].querySelector("img");
    if (upcoming) upcoming.loading = "eager";
  }

  function schedule() {
    clearInterval(timer);
    timer = null;
    if (!reducedMotion && !hovering && !focused && !document.hidden) timer = setInterval(() => show(index + 1), INTERVAL);
  }

  hero.addEventListener("mouseenter", () => { hovering = true; schedule(); });
  hero.addEventListener("mouseleave", () => { hovering = false; schedule(); });
  hero.addEventListener("focusin", () => { focused = true; schedule(); });
  hero.addEventListener("focusout", event => {
    if (!hero.contains(event.relatedTarget)) { focused = false; schedule(); }
  });
  document.addEventListener("visibilitychange", schedule);

  show(0);
  schedule();
}
