// Trip assistant chat widget + WhatsApp hand-off. Loaded on the public website.
import { api, esc, whatsappLink } from "./lib.js";

const STORAGE_KEY = "go-routes-chat";
const GREETING = "Hi! I’m the Go Routes trip assistant. Ask me about our packages, destinations, prices or what’s included.";
const SUGGESTIONS = ["Honeymoon trip ideas", "Family trips in India", "What’s the cheapest trip?", "How do I book?"];

let site;
try {
  site = await api("site");
} catch {
  site = null; // API not reachable (e.g. plain file server): no assistant
}

const whatsapp = site?.contact?.whatsapp || "";
if (site?.chat || whatsapp) mount();

function mount() {
  const chatEnabled = Boolean(site.chat);
  const messages = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
  const save = () => sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));

  const root = document.createElement("div");
  root.className = "chat";
  root.innerHTML = `
    ${chatEnabled ? `<section class="chat-panel" id="chat-panel" role="dialog" aria-labelledby="chat-title" hidden>
      <header class="chat-head">
        <div><strong id="chat-title">Trip assistant</strong><span>Answers from our published packages</span></div>
        <button type="button" class="chat-close" aria-label="Close chat">×</button>
      </header>
      <div class="chat-log" id="chat-log" aria-live="polite"></div>
      <div class="chat-suggestions" id="chat-suggestions">
        ${SUGGESTIONS.map(s => `<button type="button" data-suggest="${esc(s)}">${esc(s)}</button>`).join("")}
      </div>
      <form class="chat-form" id="chat-form">
        <label class="visually-hidden" for="chat-input">Your question</label>
        <input id="chat-input" name="q" autocomplete="off" maxlength="1000" placeholder="Ask about trips, prices, destinations…" required>
        <button type="submit" class="button" aria-label="Send">Send</button>
      </form>
      ${whatsapp ? `<a class="chat-whatsapp" id="chat-whatsapp" target="_blank" rel="noopener" href="#">Continue on WhatsApp</a>` : ""}
      <p class="chat-note">AI answers can be wrong. Our team confirms every quote.</p>
    </section>` : ""}
    <div class="chat-launchers">
      ${whatsapp ? `<a class="chat-launch whatsapp" id="whatsapp-launch" target="_blank" rel="noopener"
         href="${esc(whatsappLink(whatsapp, "Hi Go Routes! I'd like to plan a trip."))}" aria-label="Chat with us on WhatsApp">WhatsApp</a>` : ""}
      ${chatEnabled ? `<button type="button" class="chat-launch" id="chat-launch" aria-expanded="false" aria-controls="chat-panel">💬 Ask us</button>` : ""}
    </div>`;
  document.body.append(root);
  if (!chatEnabled) return;

  const panel = root.querySelector("#chat-panel");
  const log = root.querySelector("#chat-log");
  const form = root.querySelector("#chat-form");
  const input = root.querySelector("#chat-input");
  const launch = root.querySelector("#chat-launch");
  const handoff = root.querySelector("#chat-whatsapp");
  let busy = false;

  // Light formatting for model replies: escape everything, then allow **bold** and line breaks.
  const format = text => esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");

  function render() {
    log.innerHTML = [{ role: "assistant", content: GREETING }, ...messages].map(m =>
      `<p class="chat-msg ${m.role === "user" ? "from-user" : "from-bot"}${m.error ? " error" : ""}">${format(m.content)}</p>`
    ).join("") + (busy ? `<p class="chat-msg from-bot typing" aria-label="Assistant is typing"><span></span><span></span><span></span></p>` : "");
    root.querySelector("#chat-suggestions").hidden = messages.length > 0;
    log.scrollTop = log.scrollHeight;
    if (handoff) handoff.href = whatsappLink(whatsapp, handoffText());
  }

  function handoffText() {
    const asked = messages.filter(m => m.role === "user").slice(-2).map(m => "• " + m.content.slice(0, 200));
    return asked.length
      ? "Hi Go Routes! I was chatting with your website assistant and asked:\n" + asked.join("\n") + "\nCould you help me with this?"
      : "Hi Go Routes! I'd like to plan a trip.";
  }

  async function ask(question) {
    if (busy || !question.trim()) return;
    messages.push({ role: "user", content: question.trim() });
    busy = true;
    render();
    try {
      // Skip failed exchanges (the question and its error) so roles keep alternating.
      const history = [];
      for (const m of messages) {
        if (m.error) history.pop();
        else history.push({ role: m.role, content: m.content });
      }
      const { reply } = await api("chat", { method: "POST", body: { messages: history } });
      messages.push({ role: "assistant", content: reply });
    } catch (error) {
      messages.push({ role: "assistant", content: error.message, error: true });
    } finally {
      busy = false;
      save();
      render();
      input.focus();
    }
  }

  function setOpen(open) {
    panel.hidden = !open;
    launch.setAttribute("aria-expanded", String(open));
    if (open) {
      render();
      input.focus();
    } else {
      launch.focus();
    }
  }

  launch.addEventListener("click", () => setOpen(panel.hidden));
  root.querySelector(".chat-close").addEventListener("click", () => setOpen(false));
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") setOpen(false);
  });
  root.querySelector("#chat-suggestions").addEventListener("click", event => {
    const chip = event.target.closest("[data-suggest]");
    if (chip) ask(chip.dataset.suggest);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const question = input.value;
    input.value = "";
    ask(question);
  });
  render();
}
