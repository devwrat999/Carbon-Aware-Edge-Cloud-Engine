const express = require("express");
const axios = require("axios");
const path = require("path");
const { randomUUID } = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const SCHEDULER_URL = process.env.SCHEDULER_URL || "http://localhost:8000";

const METRICS_TIMEOUT_MS = 8000;
const SCHEDULER_TIMEOUT_MS = 3000;
const PROCESS_TIMEOUT_MS = 5000;

app.use(express.json());

// Available Edge Nodes
const edgeNodes = [
  {
    id: "edge-a",
    url: "http://localhost:5001",
  },
  {
    id: "edge-b",
    url: "http://localhost:5002",
  },
  {
    id: "edge-c",
    url: "http://localhost:5003",
  },
];

// Ask every edge node for its metrics. latencyMs is the round-trip time of
// the /metrics call as seen from the gateway (local, not wide-area latency).
async function collectNodeStates() {
  return Promise.all(
    edgeNodes.map(async (node) => {
      const startTime = Date.now();
      try {
        const response = await axios.get(`${node.url}/metrics`, {
          timeout: METRICS_TIMEOUT_MS,
        });

        return {
          ...response.data,
          node: response.data.node || node.id,
          status: "healthy",
          latencyMs: Date.now() - startTime,
        };
      } catch (error) {
        return {
          node: node.id,
          status: "unavailable",
        };
      }
    }),
  );
}

// Fields the scheduler understands (see docs/api/scheduler.md).
function toSchedulerNode(state) {
  const fields = [
    "node",
    "status",
    "cpuUsage",
    "ramUsage",
    "queueLength",
    "latencyMs",
    "carbonIntensity",
    "carbonSource",
  ];
  return Object.fromEntries(
    fields.filter((field) => state[field] !== undefined).map((field) => [field, state[field]]),
  );
}

// Used only when the scheduler cannot be reached: pick the healthy node
// with the lowest CPU usage.
function fallbackNode(states) {
  const healthy = states.filter((state) => state.status === "healthy");
  if (healthy.length === 0) return null;
  return healthy.reduce((best, state) =>
    (state.cpuUsage ?? Infinity) < (best.cpuUsage ?? Infinity) ? state : best,
  ).node;
}

// Gateway Health
app.get("/health", (req, res) => {
  res.json({
    service: "API Gateway",
    status: "running",
  });
});

// Get all Edge Node Metrics
app.get("/nodes", async (req, res) => {
  try {
    res.json(await collectNodeStates());
  } catch (error) {
    res.status(500).json({
      error: "Unable to fetch node information",
    });
  }
});

// Ask the scheduler for a node, then forward the workload to it
app.post("/route", async (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "Workload must be a JSON object" });
  }

  const requestId = randomUUID();
  const startTime = Date.now();
  const states = await collectNodeStates();

  let decisionSource = "scheduler";
  let decision = null;
  let selectedNodeId;

  try {
    const response = await axios.post(
      `${SCHEDULER_URL}/schedule`,
      {
        requestId,
        workload: req.body,
        nodes: states.map(toSchedulerNode),
      },
      { timeout: SCHEDULER_TIMEOUT_MS },
    );
    decision = response.data;
    selectedNodeId = decision.selectedNode;
  } catch (error) {
    if (error.response?.status === 503) {
      return res.status(503).json({
        requestId,
        error: "No eligible edge node is available",
        excludedNodes: error.response.data?.detail?.excludedNodes || [],
      });
    }

    console.warn(`Scheduler unavailable (${error.message}); using fallback routing`);
    decisionSource = "fallback";
    selectedNodeId = fallbackNode(states);
    if (!selectedNodeId) {
      return res.status(503).json({
        requestId,
        error: "Scheduler is unavailable and no edge node is healthy",
      });
    }
  }

  const selectedNode = edgeNodes.find((node) => node.id === selectedNodeId);
  if (!selectedNode) {
    return res.status(502).json({
      requestId,
      error: `Scheduler selected an unknown node: ${selectedNodeId}`,
    });
  }

  const scheduler = decision
    ? {
        greenScore: decision.greenScore,
        scoreBreakdown: decision.scoreBreakdown,
        reason: decision.reason,
        consideredNodes: decision.consideredNodes,
        excludedNodes: decision.excludedNodes,
        rankings: decision.rankings,
        weightsUsed: decision.weightsUsed,
        missingFactors: decision.missingFactors,
        carbonSources: decision.carbonSources,
      }
    : {
        reason: "Scheduler unavailable; selected the healthy node with the lowest CPU usage",
      };

  try {
    const response = await axios.post(
      `${selectedNode.url}/process`,
      { ...req.body, requestId },
      { timeout: PROCESS_TIMEOUT_MS },
    );

    const latencyMs = Date.now() - startTime;

    res.json({
      requestId,
      gateway: "API Gateway",
      status: "completed",
      selectedNode: selectedNode.id,
      decisionSource,
      scheduler,
      latencyMs,
      latency: `${latencyMs} ms`,
      result: response.data,
    });
  } catch (error) {
    // No automatic retry on another node: the workload may already have run.
    res.status(503).json({
      requestId,
      error: "Selected Edge Node is unavailable",
      node: selectedNode.id,
      decisionSource,
      scheduler,
    });
  }
});

app.use(express.static(path.join(__dirname, "..", "dashboard")));

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
  console.log(`Using scheduler at ${SCHEDULER_URL}`);
});
