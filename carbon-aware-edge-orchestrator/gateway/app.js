const express = require("express");
const axios = require("axios");
const path = require("path");

const app = express();
const PORT = 3000;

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
    const results = await Promise.all(
      edgeNodes.map(async (node) => {
        try {
          const response = await axios.get(`${node.url}/metrics`, {
            timeout: 8000,
          });

          return {
            ...response.data,
            status: "healthy",
          };
        } catch (error) {
          return {
            node: node.id,
            status: "unavailable",
          };
        }
      }),
    );

    res.json(results);
  } catch (error) {
    res.status(500).json({
      error: "Unable to fetch node information",
    });
  }
});

// Forward workload to selected Edge Node
app.post("/route", async (req, res) => {
  const selectedNode = edgeNodes[0];

  try {
    const startTime = Date.now();

    const response = await axios.post(`${selectedNode.url}/process`, req.body, {
      timeout: 5000,
    });

    const latency = Date.now() - startTime;

    res.json({
      gateway: "API Gateway",
      selectedNode: selectedNode.id,
      latency: `${latency} ms`,
      result: response.data,
    });
  } catch (error) {
    res.status(503).json({
      error: "Selected Edge Node is unavailable",
      node: selectedNode.id,
    });
  }
});

app.use(express.static(path.join(__dirname, "..", "dashboard")));

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
});
