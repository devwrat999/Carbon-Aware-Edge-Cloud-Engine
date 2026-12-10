const express = require("express");
const os = require("os");
const si = require("systeminformation");
const { createSimulator } = require("./simulation");

const app = express();

const PORT = process.env.PORT || 5001;
const NODE_ID = process.env.NODE_ID || "edge-a";
// Simulated metrics are on by default; set SIMULATE=false for real CPU/RAM.
const SIMULATE = process.env.SIMULATE !== "false";

const simulator = SIMULATE ? createSimulator(NODE_ID, process.env.REGION) : null;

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
    if (simulator) {
      const metrics = simulator.snapshot();
      const totalRAM = os.totalmem();
      const usedRAM = Math.round((metrics.ramUsage / 100) * totalRAM);

      return res.json({
        node: NODE_ID,
        ...metrics,
        totalRAM,
        usedRAM,
        freeRAM: totalRAM - usedRAM,
        region: simulator.region,
        carbonUnit: "gCO2e/kWh",
        carbonSource: "simulated",
        dataSource: "simulated",
        timestamp: new Date().toISOString(),
      });
    }

    const cpu = await si.currentLoad();
    const memory = await si.mem();

    res.json({
      node: NODE_ID,
      cpuUsage: Number(cpu.currentLoad.toFixed(2)),
      ramUsage: Number(((memory.used / memory.total) * 100).toFixed(2)),
      totalRAM: memory.total,
      usedRAM: memory.used,
      freeRAM: memory.available,
      dataSource: "real",
      timestamp: new Date().toISOString(),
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
  console.log(
    SIMULATE
      ? `Metrics: SIMULATED (region ${simulator.region}); set SIMULATE=false for real CPU/RAM`
      : "Metrics: real CPU/RAM from this machine",
  );
});
