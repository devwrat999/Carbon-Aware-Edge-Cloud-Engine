const $ = (selector) => document.querySelector(selector);

const nodeGrid = $("#node-grid");
const gatewayStatus = $("#gateway-status");
const gatewayDot = $("#gateway-dot");
const dataPill = $("#data-pill");
const dataSource = $("#data-source");
const refreshButton = $("#refresh-button");
const healthyCount = $("#healthy-count");
const nodeCountTotal = $("#node-count-total");
const averageCpu = $("#average-cpu");
const averageRam = $("#average-ram");
const averageCarbon = $("#average-carbon");
const totalQueue = $("#total-queue");
const lastUpdated = $("#last-updated");

const workloadForm = $("#workload-form");
const taskInput = $("#task-input");
const runButton = $("#run-button");
const workloadMessage = $("#workload-message");

const decisionEmpty = $("#decision-empty");
const decisionBody = $("#decision-body");
const decidedBy = $("#decided-by");
const resultTitle = $("#result-title");
const resultDescription = $("#result-description");
const resultOutput = $("#result-output");
const factScore = $("#fact-score");
const factLatency = $("#fact-latency");
const factCompared = $("#fact-compared");
const rankingList = $("#ranking-list");
const breakdownBlock = $("#breakdown-block");
const breakdownList = $("#breakdown-list");
const decisionNotes = $("#decision-notes");

const REFRESH_MS = 10000;
const CARBON_SCALE_MAX = 800; // gCO2e/kWh shown as a full bar

const FACTORS = {
  carbon: { label: "Carbon", color: "var(--f-carbon)" },
  latency: { label: "Latency", color: "var(--f-latency)" },
  cpu: { label: "CPU", color: "var(--f-cpu)" },
  queue: { label: "Queue", color: "var(--f-queue)" },
};

let refreshInProgress = false;
let lastNodes = [];
let lastChosenNode = null;

/* ---------- helpers ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function isNumber(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function clampPercent(value) {
  return Math.min(100, Math.max(0, Number(value)));
}

function meter(percent, level) {
  const track = el("div", "meter");
  const fill = el("div", "meter-fill");
  fill.style.width = `${isNumber(percent) ? clampPercent(percent) : 0}%`;
  if (level) fill.classList.add(level);
  track.append(fill);
  return track;
}

function loadLevel(percent) {
  if (percent >= 85) return "is-high";
  if (percent >= 70) return "is-warn";
  return "";
}

function carbonLevel(value) {
  if (value < 300) return { text: "Low", className: "level-low" };
  if (value < 500) return { text: "Moderate", className: "level-mid" };
  return { text: "High", className: "level-high" };
}

function formatGB(bytes) {
  return isNumber(bytes) && bytes >= 0 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : "--";
}

function metricLine(label, valueText, extra) {
  const line = el("div", "metric-line");
  const value = el("strong", "", valueText);
  if (extra) value.append(extra);
  line.append(el("span", "", label), value);
  return line;
}

/* ---------- gateway + fleet ---------- */

function setGatewayState(online) {
  gatewayStatus.textContent = online ? "Online" : "Unreachable";
  gatewayDot.classList.toggle("is-online", online);
  gatewayDot.classList.toggle("is-offline", !online);
}

function createNodeColumn(node) {
  const healthy = node.status === "healthy";
  const chosen = node.node === lastChosenNode;
  const column = el("article", chosen ? "node is-chosen" : "node");

  const head = el("div", "node-head");
  const title = el("div");
  title.append(el("p", "node-name", node.node || "Unknown node"));
  title.append(el("p", "node-region", node.region ? `Region ${node.region}` : "Region not reported"));

  const tags = el("div", "node-tags");
  if (chosen) tags.append(el("span", "tag tag-chosen", "Last chosen"));
  tags.append(el("span", healthy ? "tag tag-ok" : "tag tag-bad", healthy ? "Healthy" : "Unavailable"));
  head.append(title, tags);
  column.append(head);

  if (!healthy) {
    column.append(el("p", "node-offline", "No response from this node. Check that its terminal is still running."));
    return column;
  }

  const cpu = Number(node.cpuUsage);
  const cpuRow = el("div", "node-cpu");
  const cpuValue = el("span", "node-cpu-value", isNumber(cpu) ? cpu.toFixed(1) : "--");
  cpuValue.append(el("small", "", "%"));
  cpuRow.append(cpuValue, el("span", "node-cpu-label", "CPU load"));
  column.append(cpuRow, meter(cpu, loadLevel(cpu)));

  const metrics = el("div", "node-metrics");

  const ram = Number(node.ramUsage);
  const ramBlock = el("div");
  ramBlock.append(
    metricLine("Memory", isNumber(ram) ? `${ram.toFixed(1)}%` : "--", el("em", "", `${formatGB(node.usedRAM)} of ${formatGB(node.totalRAM)}`)),
    meter(ram, loadLevel(ram)),
  );
  metrics.append(ramBlock);

  if (isNumber(node.carbonIntensity)) {
    const carbon = Number(node.carbonIntensity);
    const level = carbonLevel(carbon);
    const carbonBlock = el("div");
    carbonBlock.append(
      metricLine("Carbon intensity", `${carbon}`, el("em", "", (node.carbonUnit || "gCO2e/kWh").replace("CO2", "CO₂"))),
      meter((carbon / CARBON_SCALE_MAX) * 100, level.className === "level-high" ? "is-high" : level.className === "level-mid" ? "is-warn" : ""),
    );
    carbonBlock.querySelector(".metric-line span").append(el("span", `level ${level.className}`, level.text));
    metrics.append(carbonBlock);
  }

  if (isNumber(node.queueLength)) {
    const queue = Number(node.queueLength);
    metrics.append(metricLine("Queue", `${queue} ${queue === 1 ? "task" : "tasks"}`));
  }

  column.append(metrics);

  const sourceText = node.dataSource === "simulated" ? "Simulated data" : node.dataSource === "real" ? "Measured on this machine" : "";
  const latencyText = isNumber(node.latencyMs) ? `Responded in ${node.latencyMs} ms` : "";
  const foot = [sourceText, latencyText].filter(Boolean).join(", ");
  if (foot) column.append(el("p", "node-foot", foot));

  return column;
}

function setStat(target, value, digits = 1) {
  target.textContent = value === null ? "--" : value.toFixed(digits);
}

function mean(nodes, property) {
  const values = nodes.map((n) => n[property]).filter(isNumber).map(Number);
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
}

function renderNodes(nodes) {
  lastNodes = Array.isArray(nodes) ? nodes : [];
  nodeGrid.replaceChildren();

  if (lastNodes.length === 0) {
    nodeGrid.append(el("div", "empty-state", "No edge nodes are configured in the gateway."));
  } else {
    lastNodes.forEach((node) => nodeGrid.append(createNodeColumn(node)));
  }

  const online = lastNodes.filter((n) => n.status === "healthy");
  healthyCount.textContent = String(online.length);
  nodeCountTotal.textContent = `of ${lastNodes.length}`;
  setStat(averageCpu, mean(online, "cpuUsage"));
  setStat(averageRam, mean(online, "ramUsage"));
  setStat(averageCarbon, mean(online, "carbonIntensity"), 0);

  const queues = online.map((n) => n.queueLength).filter(isNumber).map(Number);
  totalQueue.textContent = queues.length ? String(queues.reduce((s, v) => s + v, 0)) : "--";

  const sources = new Set(online.map((n) => n.dataSource).filter(Boolean));
  dataPill.hidden = sources.size === 0;
  dataSource.textContent = sources.has("simulated")
    ? sources.size > 1 ? "Mixed data" : "Simulated data"
    : "Real data";
}

function showFleetError() {
  setGatewayState(false);
  lastNodes = [];
  nodeGrid.replaceChildren(
    el("div", "empty-state", "Can't reach the gateway. Start it with \"node app.js\" in the gateway folder, then refresh."),
  );
  [healthyCount, averageCpu, averageRam, averageCarbon, totalQueue].forEach((t) => { t.textContent = "--"; });
  dataPill.hidden = true;
  lastUpdated.textContent = "Metrics unavailable";
}

async function loadNodes() {
  if (refreshInProgress) return;
  refreshInProgress = true;
  refreshButton.disabled = true;

  try {
    const response = await fetch("/nodes");
    if (!response.ok) throw new Error(`Metrics request failed (${response.status})`);
    renderNodes(await response.json());
    setGatewayState(true);
    lastUpdated.textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    showFleetError();
    console.error("Unable to load edge node metrics:", error);
  } finally {
    refreshInProgress = false;
    refreshButton.disabled = false;
  }
}

refreshButton.addEventListener("click", loadNodes);
window.setInterval(loadNodes, REFRESH_MS);
loadNodes();

/* ---------- decision panel ---------- */

function renderRanking(rankings, selected) {
  rankingList.replaceChildren();
  rankings.forEach((rank) => {
    const row = el("li", rank.node === selected ? "rank is-chosen" : "rank");
    const track = el("div", "rank-track");
    const fill = el("div", "rank-fill");
    fill.style.width = `${clampPercent(rank.greenScore * 100)}%`;
    track.append(fill);
    row.append(el("span", "rank-name", rank.node), track, el("span", "rank-score", rank.greenScore.toFixed(2)));
    rankingList.append(row);
  });
}

function renderBreakdown(breakdown, weights) {
  breakdownList.replaceChildren();
  const factors = Object.keys(weights || {});
  breakdownBlock.hidden = factors.length === 0;
  const maxWeight = Math.max(...factors.map((f) => weights[f]), 0.0001);

  factors.forEach((factor) => {
    const info = FACTORS[factor] || { label: factor, color: "var(--blue)" };
    const weight = weights[factor];
    const cost = breakdown?.[factor] ?? 0;

    const row = el("li", "factor");
    const name = el("span", "factor-name");
    const swatch = el("i");
    swatch.style.background = info.color;
    name.append(swatch, el("span", "", info.label), el("small", "", `${Math.round(weight * 100)}%`));

    const track = el("div", "factor-track");
    track.title = `Weight ${Math.round(weight * 100)}%, cost ${cost.toFixed(2)}`;
    const weightBox = el("span", "factor-weight");
    weightBox.style.width = `${(weight / maxWeight) * 100}%`;
    const costBar = el("span", "factor-cost");
    costBar.style.width = `${(cost / maxWeight) * 100}%`;
    costBar.style.background = info.color;
    track.append(weightBox, costBar);

    row.append(name, track, el("span", "factor-value", cost.toFixed(2)));
    breakdownList.append(row);
  });
}

function renderNotes(decision) {
  decisionNotes.replaceChildren();
  const add = (label, text) => {
    const item = el("li");
    item.append(el("strong", "", `${label}: `), document.createTextNode(text));
    decisionNotes.append(item);
  };

  (decision.excludedNodes || []).forEach((e) => add(`${e.node} skipped`, e.reason));
  if (decision.missingFactors?.length) {
    const names = decision.missingFactors.map((f) => FACTORS[f]?.label || f).join(", ");
    add("Not used", `${names}, because not every node reported it`);
  }
  if (decision.carbonSources?.includes("simulated")) {
    add("Carbon data", "simulated values, not live grid data");
  }
}

function showDecision(result) {
  const decision = result.scheduler || {};
  const fromScheduler = result.decisionSource !== "fallback";

  decisionEmpty.hidden = true;
  decisionBody.hidden = false;
  decisionBody.classList.remove("is-entering");
  void decisionBody.offsetWidth; // restart the reveal animation
  decisionBody.classList.add("is-entering");

  decidedBy.hidden = false;
  decidedBy.textContent = fromScheduler ? "Decided by scheduler" : "Fallback routing";
  decidedBy.classList.toggle("is-fallback", !fromScheduler);

  resultTitle.textContent = result.selectedNode;
  factScore.textContent = isNumber(decision.greenScore) ? Number(decision.greenScore).toFixed(2) : "--";
  factLatency.textContent = isNumber(result.latencyMs) ? `${result.latencyMs} ms` : result.latency || "--";
  factCompared.textContent = decision.consideredNodes ? String(decision.consideredNodes.length) : "--";
  resultDescription.textContent = decision.reason || "";

  const rankings = decision.rankings || [];
  rankingList.parentElement.hidden = rankings.length === 0;
  renderRanking(rankings, result.selectedNode);
  renderBreakdown(decision.scoreBreakdown, decision.weightsUsed);
  renderNotes(decision);

  resultOutput.textContent = JSON.stringify(result, null, 2);

  lastChosenNode = result.selectedNode;
  renderNodes(lastNodes);
}

function showDecisionError(message) {
  decisionEmpty.hidden = false;
  decisionBody.hidden = true;
  decidedBy.hidden = true;
  decisionEmpty.replaceChildren(el("p", "", message));
}

workloadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const task = taskInput.value.trim();
  if (!task) {
    workloadMessage.textContent = "Describe the task before running it.";
    workloadMessage.className = "form-message is-error";
    taskInput.focus();
    return;
  }

  runButton.disabled = true;
  runButton.querySelector(".button-label").textContent = "Running…";
  workloadMessage.className = "form-message";
  workloadMessage.textContent = "Asking the scheduler for a node…";

  try {
    const response = await fetch("/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task }),
    });
    const result = await response.json();
    if (!response.ok) {
      const skipped = (result.excludedNodes || []).map((e) => `${e.node} (${e.reason})`).join("; ");
      throw new Error([result.error || `Request failed (${response.status})`, skipped].filter(Boolean).join(". Skipped: "));
    }

    showDecision(result);
    workloadMessage.className = "form-message is-ok";
    workloadMessage.textContent = `Completed on ${result.selectedNode}.`;
  } catch (error) {
    const message = error instanceof TypeError ? "Can't reach the gateway. Check that it is running." : error.message;
    showDecisionError(message);
    workloadMessage.className = "form-message is-error";
    workloadMessage.textContent = "The workload did not run.";
    console.error("Unable to run workload:", error);
  } finally {
    runButton.disabled = false;
    runButton.querySelector(".button-label").textContent = "Run workload";
  }
});
