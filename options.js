// options.js — gère la lecture/écriture des réglages dans chrome.storage.sync

const DEFAULT_BUTTONS = [
  { buttonText: "Generate frames", workflowId: "", workflowName: "" },
  { buttonText: "Generate contract", workflowId: "", workflowName: "" },
];

const baseUrlInput = document.getElementById("baseUrl");
const apiKeyInput = document.getElementById("apiKey");
const mappingListEl = document.getElementById("mappingList");
const newButtonTextInput = document.getElementById("newButtonText");
const addMappingBtn = document.getElementById("addMappingBtn");
const saveBtn = document.getElementById("saveBtn");
const statusEl = document.getElementById("status");
const refreshWorkflowsBtn = document.getElementById("refreshWorkflowsBtn");
const workflowsStatusEl = document.getElementById("workflowsStatus");

let watchedButtons = [];
let workflows = []; // [{id, name}]

function renderMappingList() {
  mappingListEl.innerHTML = "";
  watchedButtons.forEach((mapping, idx) => {
    const row = document.createElement("div");
    row.className = "mapping-row";

    const textRow = document.createElement("div");
    textRow.className = "row";

    const input = document.createElement("input");
    input.type = "text";
    input.value = mapping.buttonText;
    input.addEventListener("input", (e) => {
      mapping.buttonText = e.target.value;
    });

    const removeBtn = document.createElement("button");
    removeBtn.textContent = "✕";
    removeBtn.style.width = "36px";
    removeBtn.style.marginTop = "0";
    removeBtn.style.background = "#f3f4f6";
    removeBtn.style.color = "#374151";
    removeBtn.addEventListener("click", () => {
      watchedButtons.splice(idx, 1);
      renderMappingList();
    });

    textRow.appendChild(input);
    textRow.appendChild(removeBtn);

    const select = document.createElement("select");
    const emptyOption = document.createElement("option");
    emptyOption.value = "";
    emptyOption.textContent = workflows.length
      ? "— Choisir un workflow —"
      : "— Rafraîchir la liste des workflows —";
    select.appendChild(emptyOption);
    workflows.forEach((wf) => {
      const opt = document.createElement("option");
      opt.value = wf.id;
      opt.textContent = wf.name;
      if (wf.id === mapping.workflowId) opt.selected = true;
      select.appendChild(opt);
    });
    if (mapping.workflowId && !workflows.some((wf) => wf.id === mapping.workflowId)) {
      const staleOption = document.createElement("option");
      staleOption.value = mapping.workflowId;
      staleOption.textContent = mapping.workflowName || mapping.workflowId;
      staleOption.selected = true;
      select.appendChild(staleOption);
    }
    select.addEventListener("change", (e) => {
      const wf = workflows.find((w) => w.id === e.target.value);
      mapping.workflowId = wf?.id || "";
      mapping.workflowName = wf?.name || "";
    });

    row.appendChild(textRow);
    row.appendChild(select);
    mappingListEl.appendChild(row);
  });
}

async function fetchWorkflows() {
  const baseUrl = baseUrlInput.value.trim().replace(/\/$/, "");
  const apiKey = apiKeyInput.value.trim();
  if (!baseUrl || !apiKey) {
    workflowsStatusEl.textContent = "Renseignez d'abord l'URL et la clé API.";
    return;
  }
  workflowsStatusEl.textContent = "Chargement…";
  try {
    const res = await fetch(`${baseUrl}/api/v1/workflows?limit=250`, {
      headers: { "X-N8N-API-KEY": apiKey },
    });
    if (!res.ok) throw new Error(`n8n API error ${res.status}`);
    const data = await res.json();
    workflows = (data.data || []).map((wf) => ({ id: wf.id, name: wf.name }));
    workflowsStatusEl.textContent = `${workflows.length} workflow(s) trouvé(s).`;
    renderMappingList();
  } catch (err) {
    workflowsStatusEl.textContent = "Impossible de récupérer les workflows (URL/clé API invalide ?).";
  }
}

function loadSettings() {
  chrome.storage.sync.get(
    { n8nBaseUrl: "", n8nApiKey: "", watchedButtons: DEFAULT_BUTTONS },
    (items) => {
      baseUrlInput.value = items.n8nBaseUrl;
      apiKeyInput.value = items.n8nApiKey;
      const stored = items.watchedButtons;
      const isLegacyFormat = stored.length && typeof stored[0] === "string";
      watchedButtons = isLegacyFormat || !stored.length
        ? DEFAULT_BUTTONS.map((b) => ({ ...b }))
        : stored;
      renderMappingList();
      if (items.n8nBaseUrl && items.n8nApiKey) fetchWorkflows();
    }
  );
}

refreshWorkflowsBtn.addEventListener("click", fetchWorkflows);

addMappingBtn.addEventListener("click", () => {
  const text = newButtonTextInput.value.trim();
  if (!text) return;
  watchedButtons.push({ buttonText: text, workflowId: "", workflowName: "" });
  newButtonTextInput.value = "";
  renderMappingList();
});

saveBtn.addEventListener("click", () => {
  const baseUrl = baseUrlInput.value.trim().replace(/\/$/, "");
  const apiKey = apiKeyInput.value.trim();

  if (!baseUrl || !apiKey) {
    statusEl.textContent = "Merci de renseigner l'URL et la clé API.";
    statusEl.className = "err";
    return;
  }

  chrome.storage.sync.set(
    {
      n8nBaseUrl: baseUrl,
      n8nApiKey: apiKey,
      watchedButtons: watchedButtons.filter((m) => m.buttonText.trim().length > 0),
    },
    () => {
      statusEl.textContent = "Réglages enregistrés ✓";
      statusEl.className = "ok";
      setTimeout(() => (statusEl.textContent = ""), 2000);
    }
  );
});

loadSettings();
