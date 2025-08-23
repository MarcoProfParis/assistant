// ---- configuration (proxy est caché aux utilisateurs) ---- 
const PROXY_URL = "https://math-assistant-proxy.marco-f57.workers.dev";

// ---- références des éléments ---- 
const els = {
  form: document.getElementById("form"),
  input: document.getElementById("input"),
  send: document.getElementById("send"),
  list: document.getElementById("messages"),
  status: document.getElementById("status"),
  assistantSelect: document.getElementById("assistantSelect"),
  resetThread: document.getElementById("resetThread"),
};

const STORE_KEY_THREAD = "oa_thread_id";
const STORE_KEY_ASSISTANT = "oa_assistant_id";

// --- Rendu Markdown sécurisé ---
function renderMarkdown(md) {
  // 1) Parser Markdown -> HTML (Marked si dispo, sinon fallback basique pour [texte](url))
  let rawHtml;
  try {
    if (window.marked && typeof window.marked.parse === "function") {
      rawHtml = window.marked.parse(md);
    } else {
      rawHtml = md
        .replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, '<a href="$2">$1<\/a>')
        .replace(/\n/g, '<br>');
    }
  } catch (_) {
    rawHtml = md;
  }

  // 2) Sanitize (autoriser target/rel si présents)
  const safeHtml = (window.DOMPurify && typeof DOMPurify.sanitize === "function")
    ? DOMPurify.sanitize(rawHtml, { ADD_ATTR: ["target", "rel"] })
    : rawHtml; // fallback si DOMPurify absent (non recommandé)

  // 3) Forcer target="_blank" + rel sur tous les liens
  const tmp = document.createElement("div");
  tmp.innerHTML = safeHtml;
  tmp.querySelectorAll("a[href]").forEach(a => {
    // n'ouvrir que les http(s)
    const href = a.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href)) {
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
    }
  });
  return tmp.innerHTML;
}

// --- Restaure le choix d'assistant ---
(function initAssistantChoice() {
  const saved = localStorage.getItem(STORE_KEY_ASSISTANT);
  if (saved && [...els.assistantSelect.options].some(o => o.value === saved)) {
    els.assistantSelect.value = saved;
  }
  els.assistantSelect.addEventListener("change", () => {
    localStorage.setItem(STORE_KEY_ASSISTANT, els.assistantSelect.value);
    // optionnel : réinitialiser le thread au changement d'assistant
    resetThread();
  });
})();

function getThreadId() {
  return localStorage.getItem(STORE_KEY_THREAD) || null;
}

function setThreadId(id) {
  if (id) localStorage.setItem(STORE_KEY_THREAD, id);
}

function resetThread() {
  localStorage.removeItem(STORE_KEY_THREAD);
  els.status.textContent = "thread reset";
  els.list.innerHTML = "";
}

els.resetThread.addEventListener("click", resetThread);

// --- Construction d'un <li> message ---
function li(role, text, { html = false } = {}) {
  const el = document.createElement("li");
  el.className = `msg ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (html) {
    bubble.innerHTML = text; // déjà sanitisé en amont si nécessaire
  } else {
    bubble.textContent = text; // contenu brut côté utilisateur
  }
  el.appendChild(bubble);
  return el;
}

function setBusy(on) {
  els.send.disabled = on;
  els.input.disabled = on;
  els.status.textContent = on ? "working…" : "ready";
}

async function callProxy({ message, assistant_id, thread_id }) {
  const res = await fetch(PROXY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, assistant_id, thread_id }),
  });
  const text = await res.text();
  try {
    const data = JSON.parse(text);
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  } catch (e) {
    throw new Error(
      `Proxy response was not JSON (${res.status}). Body starts with: ${text.slice(0, 80)}`
    );
  }
}

// --- Envoi du formulaire ---
els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const content = els.input.value.trim();
  if (!content) return;
  const assistantId = els.assistantSelect.value;

  // message utilisateur (texte brut)
  els.list.appendChild(li("user", content, { html: false }));
  els.input.value = "";
  els.list.scrollTop = els.list.scrollHeight;

  setBusy(true);
  try {
    const out = await callProxy({
      message: content,
      assistant_id: assistantId,
      thread_id: getThreadId(),
    });

    if (out.thread_id) setThreadId(out.thread_id);

    // Rendu ASSISTANT : Markdown -> HTML sanitisé
    const html = renderMarkdown(out.output || "(no output)");
    const node = li("assistant", html, { html: true });
    els.list.appendChild(node);

    // Typeset LaTeX si présent (sur ce nœud uniquement)
    if (window.MathJax && window.MathJax.typesetPromise) {
      try {
        await MathJax.typesetPromise([node]);
      } catch (e) {
        console.warn("MathJax typeset failed:", e);
      }
    }
  } catch (err) {
    els.list.appendChild(li("assistant", `⚠️ ${err.message}`, { html: false }));
  } finally {
    setBusy(false);
    els.list.scrollTop = els.list.scrollHeight;
  }
});

// --- Raccourci : Entrée pour envoyer, Shift+Entrée pour nouvelle ligne ---
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    els.send.click();
  }
});
