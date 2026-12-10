"""Scheduler settings: Green Score weights and node eligibility limits.

The weights are the starting proposal from the project guide, not proven
optimal values. Tune them through experiments.
"""

# Relative importance of each factor. Lower raw values are better for all of them.
# "predictedLoad" (5% in the guide) is left out until the Phase 2 prediction model exists.
DEFAULT_WEIGHTS: dict[str, float] = {
    "carbon": 0.40,
    "latency": 0.25,
    "cpu": 0.20,
    "queue": 0.10,
}

# Node field that holds each factor's raw value.
FACTOR_FIELDS: dict[str, str] = {
    "carbon": "carbonIntensity",
    "latency": "latencyMs",
    "cpu": "cpuUsage",
    "queue": "queueLength",
}

# Nodes above these limits are excluded before scoring.
MAX_CPU_USAGE = 90.0
MAX_RAM_USAGE = 95.0

SERVICE_NAME = "Green Score Scheduler"
SERVICE_PORT = 8000
