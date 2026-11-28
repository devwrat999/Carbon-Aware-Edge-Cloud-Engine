const express = require("express");
const si = require("systeminformation");

const app = express();

const PORT = process.env.PORT || 5001;
const NODE_ID = process.env.NODE_ID || "edge-a";

app.use(express.json());

// Health Check
app.get("/health", (req, res) => {
  res.json({
    node: NODE_ID,
    status: "healthy",
  });
});

// System Metrics
app.get("/metrics", async (req, res) => {
  try {
    const cpu = await si.currentLoad();
    const memory = await si.mem();

    res.json({
      node: NODE_ID,
      cpuUsage: Number(cpu.currentLoad.toFixed(2)),
      ramUsage: Number(((memory.used / memory.total) * 100).toFixed(2)),
      totalRAM: memory.total,
      usedRAM: memory.used,
      freeRAM: memory.available,
    });
  } catch (error) {
    res.status(500).json({
      error: "Unable to fetch system metrics",
    });
  }
});

// Process Workload
app.post("/process", (req, res) => {
  res.json({
    node: NODE_ID,
    message: "Workload processed successfully",
    receivedData: req.body,
  });
});

app.listen(PORT, () => {
  console.log(`${NODE_ID} running on port ${PORT}`);
});
