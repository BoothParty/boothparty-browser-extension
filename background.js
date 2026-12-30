// background.js — Service worker Manifest V3
// Rôle : recevoir le signal "un bouton Notion a été cliqué", puis interroger
// l'API REST n8n en polling pour retrouver l'exécution correspondante et
// suivre son statut jusqu'à la fin (success / error / stopped).

const POLL_INTERVAL_MS = 1500;
const MATCH_WINDOW_MS = 20000; // fenêtre de tolérance pour matcher le clic à une exécution
const MAX_WAIT_FOR_EXECUTION_MS = 30000; // abandon si aucune exécution ne matche après ce délai

// Etat des suivis en cours, indexé par un id local unique (tabId + timestamp)
// { trackId: { tabId, workflowId, workflowName, buttonText, pageName, clickedAt, executionId, executionStartedAt, status, pollTimer } }
const activeTracks = new Map();

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      { n8nBaseUrl: "", n8nApiKey: "", watchedButtons: [] },
      (items) => resolve(items)
    );
  });
}

function n8nHeaders(apiKey) {
  return {
    "Content-Type": "application/json",
    "X-N8N-API-KEY": apiKey,
  };
}

async function fetchRunningExecutions(baseUrl, apiKey) {
  const res = await fetch(`${baseUrl}/api/v1/executions?status=running&limit=20`, {
    headers: n8nHeaders(apiKey),
  });
  if (!res.ok) throw new Error(`n8n API error ${res.status}`);
  const data = await res.json();
  return data.data || [];
}

async function fetchExecutionById(baseUrl, apiKey, executionId) {
  const res = await fetch(`${baseUrl}/api/v1/executions/${executionId}`, {
    headers: n8nHeaders(apiKey),
  });
  if (!res.ok) throw new Error(`n8n API error ${res.status}`);
  return res.json();
}

function notify(title, message, contextMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    contextMessage,
  });
}

function sendToTab(tabId, message) {
  chrome.tabs.sendMessage(tabId, message).catch(() => {
    // L'onglet a peut-être été fermé/navigué ; on ignore silencieusement.
  });
}

async function pollTrack(trackId) {
  const track = activeTracks.get(trackId);
  if (!track) return;

  const { n8nBaseUrl, n8nApiKey } = await getSettings();
  if (!n8nBaseUrl || !n8nApiKey) {
    sendToTab(track.tabId, {
      type: "PILL_ERROR",
      trackId,
      message: "URL ou clé API n8n manquante (clic droit sur l'extension → Options).",
    });
    stopTrack(trackId);
    return;
  }

  try {
    if (!track.executionId) {
      // Phase 1 : on cherche l'exécution qui vient de démarrer sur ce workflowId
      const running = await fetchRunningExecutions(n8nBaseUrl, n8nApiKey);

      const candidate = running.find((exec) => {
        const startedAt = new Date(exec.startedAt).getTime();
        const withinWindow = Math.abs(startedAt - track.clickedAt) < MATCH_WINDOW_MS;
        return exec.workflowId === track.workflowId && withinWindow;
      });

      if (candidate) {
        track.executionId = candidate.id;
        track.executionStartedAt = new Date(candidate.startedAt).getTime();
        track.status = "running";
        sendToTab(track.tabId, {
          type: "PILL_UPDATE",
          trackId,
          workflowName: track.workflowName,
          status: "running",
          startedAt: track.executionStartedAt,
        });
      } else if (Date.now() - track.clickedAt > MAX_WAIT_FOR_EXECUTION_MS) {
        // Pas trouvé à temps : on abandonne proprement, la pilule affichera un état neutre
        sendToTab(track.tabId, {
          type: "PILL_ERROR",
          trackId,
          message: "Exécution n8n introuvable (vérifiez le nom du workflow dans les options).",
        });
        stopTrack(trackId);
        return;
      }
      // Sinon on continue à poller silencieusement, la pilule reste en "démarrage..."
    } else {
      // Phase 2 : on suit l'exécution identifiée jusqu'à sa fin
      const exec = await fetchExecutionById(n8nBaseUrl, n8nApiKey, track.executionId);

      let status = "running";
      if (exec.finished) {
        status = exec.status === "error" ? "error" : "success";
      } else if (exec.status === "waiting") {
        status = "waiting";
      } else if (exec.stoppedAt && !exec.finished) {
        status = "error";
      }

      sendToTab(track.tabId, {
        type: "PILL_UPDATE",
        trackId,
        workflowName: track.workflowName,
        status,
        startedAt: track.executionStartedAt,
      });

      if (status === "success" || status === "error") {
        notify(
          track.buttonText || track.workflowName,
          status === "success" ? "Workflow terminé avec succès ✓" : "Le workflow a échoué ✕",
          track.pageName
        );
        stopTrack(trackId);
        return;
      }
    }
  } catch (err) {
    sendToTab(track.tabId, {
      type: "PILL_ERROR",
      trackId,
      message: "Impossible de contacter l'API n8n. Vérifiez l'URL/la clé API.",
    });
    stopTrack(trackId);
    return;
  }

  track.pollTimer = setTimeout(() => pollTrack(trackId), POLL_INTERVAL_MS);
}

function startTrack(tabId, workflowId, workflowName, buttonText, pageName) {
  const trackId = `${tabId}-${Date.now()}`;
  activeTracks.set(trackId, {
    tabId,
    workflowId,
    workflowName,
    buttonText,
    pageName,
    clickedAt: Date.now(),
    executionId: null,
    status: "starting",
    pollTimer: null,
  });
  pollTrack(trackId);
  return trackId;
}

function stopTrack(trackId) {
  const track = activeTracks.get(trackId);
  if (track && track.pollTimer) clearTimeout(track.pollTimer);
  activeTracks.delete(trackId);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "WORKFLOW_BUTTON_CLICKED") {
    const tabId = sender.tab?.id;
    if (!tabId) return;
    const trackId = startTrack(tabId, message.workflowId, message.workflowName, message.buttonText, message.pageName);
    sendResponse({ trackId });
  }
  return true;
});
