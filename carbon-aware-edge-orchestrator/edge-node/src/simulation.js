// Simulated node metrics for development and demos.
//
// All three edge nodes run on one laptop, so their real CPU/RAM readings are
// identical and they share one electricity grid. To give the scheduler
// something to choose between, each node gets its own simulated profile.
// Values drift gradually (a random walk) instead of jumping on every call.
//
// Every simulated value is labelled: dataSource "simulated" and
// carbonSource "simulated". Replace carbon with real grid data (carbon
// service / Electricity Maps) later; set SIMULATE=false for real CPU/RAM.

const UPDATE_INTERVAL_MS = 2000;

// Per-node ranges. Ranges overlap, so no node always wins.
// Regions are zone codes the real carbon API can use later.
const PROFILES = {
  "edge-a": {
    region: "IN-WE",
    cpu: { min: 30, max: 95, step: 8 },
    ram: { min: 50, max: 90, step: 3 },
    queue: { min: 0, max: 10, step: 2 },
    carbon: { min: 450, max: 750, step: 25 },
  },
  "edge-b": {
    region: "DE",
    cpu: { min: 15, max: 80, step: 8 },
    ram: { min: 40, max: 85, step: 3 },
    queue: { min: 0, max: 8, step: 2 },
    carbon: { min: 250, max: 550, step: 25 },
  },
  "edge-c": {
    region: "SE",
    cpu: { min: 5, max: 70, step: 8 },
    ram: { min: 30, max: 80, step: 3 },
    queue: { min: 0, max: 6, step: 2 },
    carbon: { min: 150, max: 450, step: 25 },
  },
};

const DEFAULT_PROFILE = {
  region: "unknown",
  cpu: { min: 10, max: 90, step: 8 },
  ram: { min: 30, max: 90, step: 3 },
  queue: { min: 0, max: 8, step: 2 },
  carbon: { min: 200, max: 700, step: 25 },
};

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function drift(value, range) {
  return clamp(value + randomBetween(-range.step, range.step), range.min, range.max);
}

function createSimulator(nodeId, regionOverride) {
  const profile = PROFILES[nodeId] || DEFAULT_PROFILE;
  const region = regionOverride || profile.region;

  const state = {
    cpu: randomBetween(profile.cpu.min, profile.cpu.max),
    ram: randomBetween(profile.ram.min, profile.ram.max),
    queue: randomBetween(profile.queue.min, profile.queue.max),
    carbon: randomBetween(profile.carbon.min, profile.carbon.max),
  };

  setInterval(() => {
    state.cpu = drift(state.cpu, profile.cpu);
    state.ram = drift(state.ram, profile.ram);
    state.queue = drift(state.queue, profile.queue);
    state.carbon = drift(state.carbon, profile.carbon);
  }, UPDATE_INTERVAL_MS);

  return {
    region,
    snapshot() {
      return {
        cpuUsage: Number(state.cpu.toFixed(2)),
        ramUsage: Number(state.ram.toFixed(2)),
        queueLength: Math.round(state.queue),
        carbonIntensity: Math.round(state.carbon),
      };
    },
  };
}

module.exports = { createSimulator };
