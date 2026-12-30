// content.js — injecté dans les pages notion.so
// Rôle : 1) détecter le clic sur un bouton Notion natif dont le texte matche
//        un des boutons suivis, 2) afficher/piloter la pile de pilules flottantes
//        (une par exécution en cours), 3) relayer les mises à jour du background.

(function () {
  console.log("n8n Notion Pill content script loaded");

  let watchedButtons = []; // [{buttonText, workflowId, workflowName}]
  const pills = new Map(); // key (trackId, ou id local avant réponse) -> { el, timerInterval, timerStartedAt, retractTimeout }
  let stackEl = null;

  chrome.storage.sync.get({ watchedButtons: [] }, (items) => {
    watchedButtons = normalizeMappings(items.watchedButtons);
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.watchedButtons) {
      watchedButtons = normalizeMappings(changes.watchedButtons.newValue);
    }
  });

  function normalizeMappings(stored) {
    if (!stored || !stored.length || typeof stored[0] === "string") return [];
    return stored.map((m) => ({ ...m, buttonText: m.buttonText.trim().toLowerCase() }));
  }

  // --- Nom de la page Notion courante ---
  function getPageName() {
    const el = document.querySelector('div[data-block-id].notion-page-block h1');
    const text = el?.textContent?.trim();
    if (text) {
      return text;
    }

    return document.title.trim();
  }

  // --- Détection du clic sur un bouton Notion natif ---
  // Les blocs "Button" de Notion sont rendus comme des <div role="button"> contenant le texte.
  document.addEventListener(
    "click",
    (e) => {
      const target = e.target.closest('[role="button"], button, a');
      if (!target) return;

      const text = (target.textContent || "").trim().toLowerCase();
      if (!text) return;

      const matched = watchedButtons.find((m) => text.includes(m.buttonText));
      if (!matched || !matched.workflowId) return;

      handleWorkflowTriggered(matched.workflowId, matched.workflowName, target.textContent.trim());
    },
    true // capture phase : on attrape le clic avant que Notion ne le consomme
  );

  function handleWorkflowTriggered(workflowId, workflowName, buttonText) {
    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pageName = getPageName();
    showPill(localId, workflowName, pageName, "starting");
    chrome.runtime.sendMessage(
      { type: "WORKFLOW_BUTTON_CLICKED", workflowId, workflowName, buttonText, pageName },
      (response) => {
        const trackId = response?.trackId;
        const pill = pills.get(localId);
        if (!pill || !trackId) return;
        pills.delete(localId);
        pills.set(trackId, pill);
      }
    );
  }

  // --- Réception des mises à jour depuis le background ---
  chrome.runtime.onMessage.addListener((message) => {
    if (!message.trackId || !pills.has(message.trackId)) return;

    if (message.type === "PILL_UPDATE") {
      updatePill(message.trackId, message.status, message.startedAt);
    } else if (message.type === "PILL_ERROR") {
      showPillError(message.trackId, message.message);
    }
  });

  // --- Construction / mise à jour de la pile de pilules ---
  function ensureStack() {
    if (stackEl) return stackEl;
    stackEl = document.createElement("div");
    stackEl.id = "n8n-pill-stack";
    document.body.appendChild(stackEl);
    return stackEl;
  }

  function createPillItem(key) {
    const stack = ensureStack();
    const itemEl = document.createElement("div");
    itemEl.className = "n8n-pill-item";
    itemEl.innerHTML = `
      <div class="n8n-pill">
        <div class="n8n-pill-spinner"></div>
        <div class="n8n-pill-icon" style="display:none;"></div>
        <div class="n8n-pill-text">
          <span class="n8n-pill-name"></span>
          <span class="n8n-pill-page"></span>
          <span class="n8n-pill-time"></span>
        </div>
      </div>
    `;
    stack.insertBefore(itemEl, stack.firstChild); // la plus récente en tête de pile
    const pill = { el: itemEl, timerInterval: null, timerStartedAt: null, retractTimeout: null };
    pills.set(key, pill);
    return pill;
  }

  function showPill(key, workflowName, pageName, status, startedAt) {
    const pill = pills.get(key) || createPillItem(key);
    const el = pill.el;
    const pillBox = el.querySelector(".n8n-pill");
    const nameEl = el.querySelector(".n8n-pill-name");
    const pageEl = el.querySelector(".n8n-pill-page");
    const timeEl = el.querySelector(".n8n-pill-time");
    const spinnerEl = el.querySelector(".n8n-pill-spinner");
    const iconEl = el.querySelector(".n8n-pill-icon");

    nameEl.textContent = workflowName;
    pageEl.textContent = pageName || "";
    pageEl.style.display = pageName ? "block" : "none";
    pillBox.classList.remove("n8n-pill-success", "n8n-pill-error");
    el.classList.add("n8n-pill-visible");

    applyStatus(pill, pillBox, spinnerEl, iconEl, timeEl, status, startedAt);
  }

  function updatePill(key, status, startedAt) {
    const pill = pills.get(key);
    if (!pill) return;
    const el = pill.el;
    applyStatus(
      pill,
      el.querySelector(".n8n-pill"),
      el.querySelector(".n8n-pill-spinner"),
      el.querySelector(".n8n-pill-icon"),
      el.querySelector(".n8n-pill-time"),
      status,
      startedAt
    );
  }

  function applyStatus(pill, pillBox, spinnerEl, iconEl, timeEl, status, startedAt) {
    if (status === "starting" || status === "running" || status === "waiting") {
      spinnerEl.style.display = "block";
      iconEl.style.display = "none";
      if (status === "starting") {
        timeEl.textContent = "démarrage…";
      }
      startTimer(pill, timeEl, startedAt || Date.now());
    } else if (status === "success") {
      stopTimer(pill);
      spinnerEl.style.display = "none";
      iconEl.style.display = "block";
      iconEl.textContent = "✓";
      pillBox.classList.add("n8n-pill-success");
      timeEl.textContent = "Terminé";
      scheduleRetract(pill);
    } else if (status === "error") {
      stopTimer(pill);
      spinnerEl.style.display = "none";
      iconEl.style.display = "block";
      iconEl.textContent = "✕";
      pillBox.classList.add("n8n-pill-error");
      timeEl.textContent = "Erreur";
      scheduleRetract(pill, 5000);
    }
  }

  function showPillError(key, message) {
    const pill = pills.get(key) || createPillItem(key);
    const el = pill.el;
    const pillBox = el.querySelector(".n8n-pill");
    const nameEl = el.querySelector(".n8n-pill-name");
    const pageEl = el.querySelector(".n8n-pill-page");
    const timeEl = el.querySelector(".n8n-pill-time");
    const spinnerEl = el.querySelector(".n8n-pill-spinner");
    const iconEl = el.querySelector(".n8n-pill-icon");

    stopTimer(pill);
    spinnerEl.style.display = "none";
    iconEl.style.display = "block";
    iconEl.textContent = "⚠";
    pillBox.classList.add("n8n-pill-error");
    nameEl.textContent = "n8n";
    pageEl.style.display = "none";
    timeEl.textContent = message;
    el.classList.add("n8n-pill-visible");
    scheduleRetract(pill, 6000);
  }

  function startTimer(pill, timeEl, startedAt) {
    if (pill.timerInterval && pill.timerStartedAt === startedAt) return; // déjà en cours pour ce même départ
    stopTimer(pill);
    pill.timerStartedAt = startedAt;
    timeEl.textContent = formatElapsed(Date.now() - startedAt);
    pill.timerInterval = setInterval(() => {
      timeEl.textContent = formatElapsed(Date.now() - startedAt);
    }, 250);
  }

  function stopTimer(pill) {
    if (pill.timerInterval) {
      clearInterval(pill.timerInterval);
      pill.timerInterval = null;
    }
    pill.timerStartedAt = null;
  }

  function formatElapsed(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function scheduleRetract(pill, delay = 3000) {
    if (pill.retractTimeout) clearTimeout(pill.retractTimeout);
    pill.retractTimeout = setTimeout(() => {
      pill.el.classList.remove("n8n-pill-visible");
      pill.el.addEventListener(
        "transitionend",
        () => {
          pill.el.remove();
          for (const [key, p] of pills) {
            if (p === pill) pills.delete(key);
          }
        },
        { once: true }
      );
    }, delay);
  }
})();
