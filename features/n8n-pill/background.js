// Feature n8n-pill — partie service worker
// Rôle : recevoir le signal "un bouton Notion a été cliqué", puis interroger
// l'API REST n8n en polling pour retrouver l'exécution correspondante et
// suivre son statut jusqu'à la fin (success / error / stopped).

const POLL_INTERVAL_MS = 1500;
const MATCH_BEFORE_CLICK_MS = 5000; // tolérance d'écart d'horloge entre le navigateur et n8n
const MATCH_AFTER_CLICK_MS = 20000; // délai max entre le clic et le démarrage de l'exécution
const MAX_WAIT_FOR_EXECUTION_MS = 30000; // abandon si aucune exécution ne matche après ce délai
const REQUEST_TIMEOUT_MS = 10000;
const MAX_CONSECUTIVE_FAILURES = 10; // échecs API tolérés d'affilée avant d'abandonner le suivi

// Etat des suivis en cours, indexé par un id local unique (tabId + timestamp)
// { trackId: { tabId, workflowId, workflowName, buttonText, pageName, clickedAt, executionId, executionStartedAt, status, pollTimer } }
const activeTracks = new Map();

// Exécutions déjà attribuées à un clic, pour que deux clics ne suivent pas la même
const claimedExecutionIds = new Set();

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

async function n8nGet(baseUrl, apiKey, path) {
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    headers: n8nHeaders(apiKey),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`n8n API error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Sans filtre de statut, l'API n8n peut omettre les exécutions en cours : on fait
// donc deux requêtes, pour voir aussi les workflows terminés entre deux polls.
async function fetchRecentExecutions(baseUrl, apiKey, workflowId) {
  const path = `/executions?workflowId=${encodeURIComponent(workflowId)}&limit=20`;
  const [running, others] = await Promise.all([
    n8nGet(baseUrl, apiKey, `${path}&status=running`),
    n8nGet(baseUrl, apiKey, path),
  ]);
  return [...(running.data || []), ...(others.data || [])];
}

function fetchExecutionById(baseUrl, apiKey, executionId) {
  return n8nGet(baseUrl, apiKey, `/executions/${executionId}`);
}

function findExecutionForClick(executions, track) {
  const distance = (exec) => Math.abs(new Date(exec.startedAt).getTime() - track.clickedAt);
  return executions
    .filter((exec) => {
      const delay = new Date(exec.startedAt).getTime() - track.clickedAt;
      return (
        exec.workflowId === track.workflowId &&
        !claimedExecutionIds.has(exec.id) &&
        delay > -MATCH_BEFORE_CLICK_MS &&
        delay < MATCH_AFTER_CLICK_MS
      );
    })
    .sort((a, b) => distance(a) - distance(b))[0];
}

function getExecutionStatus(exec) {
  if (exec.finished) return exec.status === "error" ? "error" : "success";
  if (exec.status === "waiting") return "waiting";
  if (exec.stoppedAt) return "error";
  return "running";
}

function notify(title, message, contextMessage) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon128.png"),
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
    let exec;
    if (!track.executionId) {
      // Phase 1 : on cherche l'exécution lancée par ce clic, en cours ou déjà terminée
      const executions = await fetchRecentExecutions(n8nBaseUrl, n8nApiKey, track.workflowId);
      exec = findExecutionForClick(executions, track);

      if (exec) {
        claimedExecutionIds.add(exec.id);
        track.executionId = exec.id;
        track.executionStartedAt = new Date(exec.startedAt).getTime();
      } else if (Date.now() - track.clickedAt > MAX_WAIT_FOR_EXECUTION_MS) {
        sendToTab(track.tabId, {
          type: "PILL_ERROR",
          trackId,
          message: "Exécution n8n introuvable (vérifiez le workflow associé dans les options).",
        });
        stopTrack(trackId);
        return;
      }
      // Sinon on continue à poller silencieusement
    } else {
      // Phase 2 : on suit l'exécution identifiée jusqu'à sa fin
      exec = await fetchExecutionById(n8nBaseUrl, n8nApiKey, track.executionId);
    }
    track.failures = 0;

    if (exec) {
      const status = getExecutionStatus(exec);
      track.status = status;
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
    // Une clé refusée ne se réglera pas en réessayant ; une coupure réseau, si.
    track.failures += 1;
    const unauthorized = err.status === 401 || err.status === 403;
    if (unauthorized || track.failures >= MAX_CONSECUTIVE_FAILURES) {
      sendToTab(track.tabId, {
        type: "PILL_ERROR",
        trackId,
        message: unauthorized
          ? "Clé API n8n refusée. Vérifiez-la dans les options."
          : "Impossible de contacter l'API n8n. Vérifiez l'URL/la clé API.",
      });
      stopTrack(trackId);
      return;
    }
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
    failures: 0,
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
});
