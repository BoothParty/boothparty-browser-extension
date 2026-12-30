// Exécute le background de n8n-pill avec une API n8n et des API Chrome simulées.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../features/n8n-pill/background.js"), "utf8");

async function simulate(handler, clicks = 1) {
  const messages = [];
  const notifications = [];
  let listener;
  let active = true;
  const clickedAt = Date.now();
  vm.runInNewContext(source, {
    AbortSignal,
    Date,
    clearTimeout,
    setTimeout: (fn) => active && setTimeout(fn, 5), // accélère le polling, puis l'arrête
    fetch: async (url) => handler(url, clickedAt),
    chrome: {
      storage: { sync: { get: (_, cb) => cb({ n8nBaseUrl: "http://n8n.test", n8nApiKey: "k" }) } },
      notifications: { create: (n) => notifications.push(n.message) },
      tabs: { sendMessage: async (_, message) => messages.push(message) },
      runtime: { getURL: (p) => p, onMessage: { addListener: (fn) => (listener = fn) } },
    },
  });
  for (let i = 0; i < clicks; i++) {
    const message = { type: "WORKFLOW_BUTTON_CLICKED", workflowId: "W", workflowName: "w", buttonText: "b" };
    listener(message, { tab: { id: i + 1 } }, () => {});
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  active = false;
  const results = messages.filter((m) => m.status !== "running").map((m) => m.status || m.message);
  return { results, notifications };
}

const ok = (body) => ({ ok: true, json: async () => body });
const execution = (id, startedAt, fields) => ({
  id,
  workflowId: "W",
  startedAt: new Date(startedAt).toISOString(),
  ...fields,
});
const SUCCESS = { finished: true, status: "success", stoppedAt: "x" };
const FAILED = { finished: false, status: "error", stoppedAt: "x" };
const RUNNING = { finished: false, status: "running" };
const isRunningList = (url) => url.includes("status=running");
const finishedList = (build) => (url, t) => ok({ data: isRunningList(url) ? [] : build(t) });

test("workflow déjà terminé au premier poll", async () => {
  const { results, notifications } = await simulate(finishedList((t) => [execution("1", t + 100, SUCCESS)]));
  assert.deepEqual(results, ["success"]);
  assert.equal(notifications.length, 1);
});

test("workflow déjà en erreur au premier poll", async () => {
  const { results } = await simulate(finishedList((t) => [execution("1", t + 100, FAILED)]));
  assert.deepEqual(results, ["error"]);
});

test("le suivi survit à des coupures réseau", async () => {
  let calls = 0;
  const { results } = await simulate((url, t) => {
    if (url.includes("?")) return ok({ data: isRunningList(url) ? [execution("1", t, RUNNING)] : [] });
    calls += 1;
    if (calls <= 3) throw new Error("réseau");
    return ok(execution("1", t, calls < 6 ? RUNNING : SUCCESS));
  });
  assert.deepEqual(results, ["success"]);
});

test("abandon si l'API reste injoignable", async () => {
  const { results } = await simulate(() => {
    throw new Error("réseau");
  });
  assert.equal(results.length, 1);
  assert.match(results[0], /^Impossible de contacter/);
});

test("abandon immédiat si la clé est refusée", async () => {
  const { results } = await simulate(() => ({ ok: false, status: 401 }));
  assert.equal(results.length, 1);
  assert.match(results[0], /^Clé API n8n refusée/);
});

test("deux clics suivent deux exécutions différentes", async () => {
  const { results } = await simulate(
    finishedList((t) => [execution("1", t + 10, SUCCESS), execution("2", t + 20, SUCCESS)]),
    2
  );
  assert.deepEqual(results, ["success", "success"]);
});

test("une exécution n'est attribuée qu'à un seul clic", async () => {
  const { results } = await simulate(finishedList((t) => [execution("1", t + 10, SUCCESS)]), 2);
  assert.deepEqual(results, ["success"]);
});

test("une exécution antérieure au clic est ignorée", async () => {
  const { results } = await simulate(finishedList((t) => [execution("1", t - 10000, SUCCESS)]));
  assert.deepEqual(results, []);
});
