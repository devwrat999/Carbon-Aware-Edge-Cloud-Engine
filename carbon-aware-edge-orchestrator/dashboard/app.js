const nodeGrid = document.querySelector("#node-grid");
const gatewayStatus = document.querySelector("#gateway-status");
const gatewayDot = document.querySelector("#gateway-dot");
const refreshButton = document.querySelector("#refresh-button");
const healthyCount = document.querySelector("#healthy-count");
const nodeCountTotal = document.querySelector("#node-count-total");
const averageCpu = document.querySelector("#average-cpu");
const averageRam = document.querySelector("#average-ram");
const lastUpdated = document.querySelector("#last-updated");
const workloadForm = document.querySelector("#workload-form");
const taskInput = document.querySelector("#task-input");
const runButton = document.querySelector("#run-button");
const workloadMessage = document.querySelector("#workload-message");
const resultTitle = document.querySelector("#result-title");
const resultDescription = document.querySelector("#result-description");
const resultOutput = document.querySelector("#result-output");

let refreshInProgress = false;

function setGatewayState(online) {
  gatewayStatus.textContent = online ? "Online" : "Unavailable";
  gatewayDot.classList.toggle("is-online", online);
  gatewayDot.classList.toggle("is-offline", !online);
}

function createMetricRow(label, value) {
  const row = document.createElement("div");
  row.className = "metric-row";

  const name = document.createElement("span");
  name.textContent = label;
  const reading = document.createElement("strong");
  reading.textContent = value;

  row.append(name, reading);
  return row;
}

function createNodeCard(node) {
  const card = document.createElement("article");
  card.className = "node-card";

  const top = document.createElement("div");
  top.className = "node-card-top";

  const name = document.createElement("div");
  name.className = "node-name";
  const symbol = document.createElement("span");
  symbol.className = "node-symbol";
  symbol.textContent = "E";
  const label = document.createElement("span");
  label.textContent = node.node || "Unknown node";
  name.append(symbol, label);

  const status = document.createElement("span");
  const healthy = node.status === "healthy";
  status.className = healthy ? "node-status" : "node-status is-offline";
  status.textContent = healthy ? "Healthy" : "Unavailable";
  top.append(name, status);
  card.append(top);

  const cpu = Number(node.cpuUsage);
  const ram = Number(node.ramUsage);
  card.append(createMetricRow("CPU LOAD", healthy && Number.isFinite(cpu) ? `${cpu.toFixed(1)}%` : "--"));
  const cpuMeter = document.createElement("div");
  cpuMeter.className = "meter";
  const cpuFill = document.createElement("div");
  cpuFill.className = "meter-fill";
  cpuFill.style.width = `${healthy && Number.isFinite(cpu) ? Math.min(100, Math.max(0, cpu)) : 0}%`;
  if (cpu >= 85) cpuFill.classList.add("is-high");
  cpuMeter.append(cpuFill);
  card.append(cpuMeter);

  card.append(createMetricRow("MEMORY", healthy && Number.isFinite(ram) ? `${ram.toFixed(1)}%` : "--"));
  const ramMeter = document.createElement("div");
  ramMeter.className = "meter";
  const ramFill = document.createElement("div");
  ramFill.className = "meter-fill";
  ramFill.style.width = `${healthy && Number.isFinite(ram) ? Math.min(100, Math.max(0, ram)) : 0}%`;
  if (ram >= 85) ramFill.classList.add("is-high");
  ramMeter.append(ramFill);
  card.append(ramMeter);

  const memoryNote = document.createElement("p");
  memoryNote.className = "memory-note";
  memoryNote.textContent = healthy
    ? `${formatBytes(node.usedRAM)} used · ${formatBytes(node.freeRAM)} free · ${formatBytes(node.totalRAM)} total`
    : "Metrics unavailable";
  card.append(memoryNote);
  return card;
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "--";
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function renderNodes(nodes) {
  nodeGrid.replaceChildren();
  if (!Array.isArray(nodes) || nodes.length === 0) {
    nodeGrid.innerHTML = '<div class="empty-state">No edge nodes are configured.</div>';
    healthyCount.textContent = "0";
    nodeCountTotal.textContent = "/ 0 online";
    averageCpu.textContent = "--";
    averageRam.textContent = "--";
    return;
  }

  nodes.forEach((node) => nodeGrid.append(createNodeCard(node)));
  const onlineNodes = nodes.filter((node) => node.status === "healthy");
  healthyCount.textContent = String(onlineNodes.length);
  nodeCountTotal.textContent = `/ ${nodes.length} online`;

  const mean = (property) => {
    const values = onlineNodes.map((node) => Number(node[property])).filter(Number.isFinite);
    return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : "--";
  };
  averageCpu.textContent = mean("cpuUsage");
  averageRam.textContent = mean("ramUsage");
}

async function loadNodes() {
  if (refreshInProgress) return;
  refreshInProgress = true;
  refreshButton.disabled = true;
  refreshButton.querySelector(".refresh-icon").textContent = "…";

  try {
    const response = await fetch("/nodes");
    if (!response.ok) throw new Error(`Metrics request failed (${response.status})`);
    const nodes = await response.json();
    renderNodes(nodes);
    setGatewayState(true);
    lastUpdated.textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    setGatewayState(false);
    healthyCount.textContent = "--";
    nodeCountTotal.textContent = "/ 3 online";
    averageCpu.textContent = "--";
    averageRam.textContent = "--";
    nodeGrid.replaceChildren();
    const message = document.createElement("div");
    message.className = "empty-state";
    message.textContent = "Unable to load metrics. Check that the gateway and edge nodes are running.";
    nodeGrid.append(message);
    lastUpdated.textContent = "Metrics unavailable";
    console.error("Unable to load edge node metrics:", error);
  } finally {
    refreshInProgress = false;
    refreshButton.disabled = false;
    refreshButton.querySelector(".refresh-icon").textContent = "↻";
  }
}

refreshButton.addEventListener("click", loadNodes);
window.setInterval(loadNodes, 10000);
loadNodes();

workloadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const task = taskInput.value.trim();
  if (!task) {
    workloadMessage.textContent = "Enter a workload description first.";
    workloadMessage.classList.add("is-error");
    return;
  }

  runButton.disabled = true;
  runButton.querySelector("span:first-child").textContent = "Running...";
  workloadMessage.classList.remove("is-error");
  workloadMessage.textContent = "Sending workload to the gateway...";
  resultTitle.textContent = "Processing workload";
  resultDescription.textContent = "Waiting for the edge node to respond.";
  resultOutput.hidden = true;

  try {
    const response = await fetch("/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Workload request failed (${response.status})`);

    resultTitle.textContent = `${result.selectedNode} completed the task`;
    resultDescription.textContent = `Gateway response time: ${result.latency}`;
    resultOutput.textContent = JSON.stringify(result.result, null, 2);
    resultOutput.hidden = false;
    workloadMessage.textContent = "Workload completed successfully.";
  } catch (error) {
    resultTitle.textContent = "Workload failed";
    resultDescription.textContent = error.message;
    workloadMessage.textContent = error.message;
    workloadMessage.classList.add("is-error");
    console.error("Unable to run workload:", error);
  } finally {
    runButton.disabled = false;
    runButton.querySelector("span:first-child").textContent = "Run workload";
  }
});
