// Trip assistant chat widget + WhatsApp hand-off. Loaded on the public website.
import { api, esc, whatsappLink } from "./lib.js";

const STORAGE_KEY = "go-routes-chat";
const GREETING = "Hi! I’m the Go Routes trip assistant. Ask me about our packages, destinations, prices or what’s included.";
const WHATSAPP_ICON = `<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" fill="currentColor"><path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 6.9L3 29l6.5-2c2 1.1 4.2 1.6 6.5 1.6 7.2 0 13-5.7 13-12.8S23.2 3 16 3Zm0 23.3c-2.1 0-4.1-.6-5.8-1.6l-.4-.3-3.9 1.2 1.2-3.7-.3-.4c-1.2-1.8-1.8-3.8-1.8-5.9C5 9.9 9.9 5.2 16 5.2S27 9.9 27 15.8s-4.9 10.5-11 10.5Zm6-7.8c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.7s1.2 3.1 1.4 3.4c.2.2 2.3 3.5 5.6 4.9 2.8 1.1 3.3.9 3.9.8.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/></svg>`;
const CHAT_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" stroke-width="2.6"/></svg>`;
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
         href="${esc(whatsappLink(whatsapp, "Hi Go Routes! I'd like to plan a trip."))}" aria-label="Chat with us on WhatsApp" title="WhatsApp us">${WHATSAPP_ICON}</a>` : ""}
      ${chatEnabled ? `<button type="button" class="chat-launch" id="chat-launch" aria-expanded="false" aria-controls="chat-panel" aria-label="Ask us a question" title="Ask us">${CHAT_ICON}</button>` : ""}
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
