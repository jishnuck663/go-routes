// Homepage photo slider: the photos slide on their own every few seconds (no buttons).
// It waits while the mouse is over it or someone is using the keyboard inside it, so they can read
// and click the slide's button. It also waits while the tab is in the background, and doesn't move
// at all for visitors who have asked their device for reduced motion.
const hero = document.querySelector("#hero");
const track = document.querySelector("#hero-track");
if (hero && track) {
  const slides = [...track.children];
  const count = slides.length;
  const INTERVAL = 6500;
  const SLIDE_TIME = 1200; // matches the .hero-track transition in style.css
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let index = 0;
  let timer = null;
  let hovering = false;
  let focused = false;

  // A copy of the first slide sits after the last one, so the show carries on forward from the
  // last photo to the first instead of rushing back past every photo. Once the copy is in view,
  // the track quietly jumps back to the real first slide.
  const loopCopy = slides[0].cloneNode(true);
  loopCopy.setAttribute("aria-hidden", "true");
  loopCopy.inert = true;
  loopCopy.querySelector("h1")?.replaceWith(Object.assign(document.createElement("p"), {
    className: "hero-title", innerHTML: slides[0].querySelector("h1")?.innerHTML ?? ""
  }));
  track.append(loopCopy);

  function setActive(i) {
    slides.forEach((slide, n) => {
      const active = n === i;
      slide.classList.toggle("is-active", active);
      slide.inert = !active; // only the visible slide's button can be tabbed to
      slide.setAttribute("aria-hidden", String(!active));
    });
    loopCopy.classList.toggle("is-active", i === count);
    // Load the photo after this one early, so it's ready when it slides in.
    const upcoming = slides[(i + 1) % count].querySelector("img");
    if (upcoming) upcoming.loading = "eager";
  }

  function moveTo(position, animate = true) {
    track.classList.toggle("no-transition", !animate);
    track.style.transform = `translateX(-${position * 100}%)`;
  }

  function next() {
    index += 1;
    moveTo(index);
    setActive(index);
    if (index === count) setTimeout(resetToFirst, SLIDE_TIME + 50);
  }

  function resetToFirst() {
    if (index !== count) return;
    // Now showing the copy of the first slide: swap to the real one without any visible movement.
    // The real photo starts from the copy's current zoom, and its text is shown straight away.
    const photo = slides[0].querySelector(".hero-photo");
    const copyPhoto = loopCopy.querySelector(".hero-photo");
    photo.style.transition = "none";
    photo.style.transform = getComputedStyle(copyPhoto).transform;
    slides[0].classList.add("no-transition");
    index = 0;
    moveTo(0, false);
    setActive(0);
    void track.offsetWidth; // apply all of that before turning transitions back on
    track.classList.remove("no-transition");
    slides[0].classList.remove("no-transition");
    photo.style.transition = "";
    photo.style.transform = ""; // carries on zooming gently from where the copy was
  }

  function schedule() {
    clearInterval(timer);
    timer = null;
    if (!reducedMotion && !hovering && !focused && !document.hidden) timer = setInterval(next, INTERVAL);
  }

  hero.addEventListener("mouseenter", () => { hovering = true; schedule(); });
  hero.addEventListener("mouseleave", () => { hovering = false; schedule(); });
  hero.addEventListener("focusin", () => { focused = true; schedule(); });
  hero.addEventListener("focusout", event => {
    if (!hero.contains(event.relatedTarget)) { focused = false; schedule(); }
  });
  document.addEventListener("visibilitychange", schedule);

  moveTo(0, false);
  setActive(0);
  void track.offsetWidth;
  track.classList.remove("no-transition");
  hero.classList.add("js-ready"); // text and zoom effects only once the slider is running
  schedule();
}
