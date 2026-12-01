// Homepage photo slider: slides every few seconds, with arrows, dots, swipe and a pause button.
// It doesn't slide on its own for visitors who ask for reduced motion, and it pauses while someone
// is pointing at it, using it with the keyboard, or has the tab in the background.
const hero = document.querySelector("#hero");
const track = document.querySelector("#hero-track");
if (hero && track) {
  const slides = [...track.children];
  const dots = [...hero.querySelectorAll(".hero-dot")];
  const pauseButton = hero.querySelector("[data-hero=pause]");
  const live = hero.querySelector("#hero-live");
  const INTERVAL = 6000;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let index = 0;
  let timer = null;
  let stopped = reducedMotion; // the visitor's choice (pause button, or reduced motion)
  let hovering = false;
  let focused = false;

  function show(next, announce = false) {
    index = (next + slides.length) % slides.length;
    track.style.transform = `translateX(-${index * 100}%)`;
    slides.forEach((slide, i) => { slide.inert = i !== index; });
    dots.forEach((dot, i) => {
      if (i === index) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
    // Load the photo after this one early, so it's ready when it slides in.
    const upcoming = slides[(index + 1) % slides.length].querySelector("img");
    if (upcoming) upcoming.loading = "eager";
    if (announce) live.textContent = slides[index].getAttribute("aria-label");
  }

  function schedule() {
    clearInterval(timer);
    timer = null;
    if (!stopped && !hovering && !focused && !document.hidden) timer = setInterval(() => show(index + 1), INTERVAL);
  }

  function setStopped(value) {
    stopped = value;
    hero.classList.toggle("is-paused", stopped);
    pauseButton.setAttribute("aria-label", stopped ? "Play slideshow" : "Pause slideshow");
    schedule();
  }

  hero.addEventListener("click", event => {
    const button = event.target.closest("[data-hero], .hero-dot");
    if (!button) return;
    if (button.dataset.hero === "prev") show(index - 1, true);
    else if (button.dataset.hero === "next") show(index + 1, true);
    else if (button.dataset.hero === "pause") setStopped(!stopped);
    else show(Number(button.dataset.slide), true);
    schedule(); // restart the timer so a chosen slide gets its full time
  });

  hero.addEventListener("keydown", event => {
    if (event.target.closest("input,select,textarea")) return;
    if (event.key === "ArrowLeft") { show(index - 1, true); schedule(); }
    if (event.key === "ArrowRight") { show(index + 1, true); schedule(); }
  });

  // Swipe on phones and tablets.
  let startX = null;
  let startY = null;
  track.addEventListener("touchstart", event => {
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  }, { passive: true });
  track.addEventListener("touchend", event => {
    if (startX === null) return;
    const dx = event.changedTouches[0].clientX - startX;
    const dy = event.changedTouches[0].clientY - startY;
    startX = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      show(index + (dx < 0 ? 1 : -1), true);
      schedule();
    }
  }, { passive: true });

  hero.addEventListener("mouseenter", () => { hovering = true; schedule(); });
  hero.addEventListener("mouseleave", () => { hovering = false; schedule(); });
  hero.addEventListener("focusin", () => { focused = true; schedule(); });
  hero.addEventListener("focusout", event => {
    if (!hero.contains(event.relatedTarget)) { focused = false; schedule(); }
  });
  document.addEventListener("visibilitychange", schedule);

  show(0);
  setStopped(stopped);
}
