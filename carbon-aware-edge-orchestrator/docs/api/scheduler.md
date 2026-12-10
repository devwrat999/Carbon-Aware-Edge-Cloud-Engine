# Green Score Scheduler API

Python FastAPI service on **port 8000**. It chooses a node; it does not run workloads
or fetch data itself. The gateway collects node metrics and carbon values and sends them in.

## Run

```powershell
cd scheduler
.\venv\Scripts\Activate.ps1          # first time: python -m venv venv; python -m pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000 --reload
# Use "python -m uvicorn", not "uvicorn": Windows Smart App Control blocks the unsigned uvicorn.exe launcher.
```

Interactive docs: http://localhost:8000/docs · Tests: `python -m pytest` (from `scheduler/`)

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Service status |
| GET | `/config` | Current weights and CPU/RAM limits |
| POST | `/schedule` | Choose a node for one workload |

## POST /schedule

### Request

```json
{
  "requestId": "req-123",
  "workload": { "task": "image-processing", "priority": "normal" },
  "nodes": [
    {
      "node": "edge-a",
      "status": "healthy",
      "cpuUsage": 42.5,
      "ramUsage": 61.0,
      "queueLength": 2,
      "latencyMs": 12,
      "carbonIntensity": 450,
      "carbonSource": "simulated"
    }
  ]
}
```

| Field | Unit | Required | Notes |
|---|---|---|---|
| `node` | – | yes | Node ID |
| `status` | – | no (default `healthy`) | Anything other than `healthy` is excluded |
| `cpuUsage` | % (0–100) | no | Nodes above 90% are excluded |
| `ramUsage` | % (0–100) | no | Used only for exclusion (above 95%) |
| `queueLength` | tasks | no | |
| `latencyMs` | ms | no | Measured by the gateway |
| `carbonIntensity` | gCO2e/kWh | no | |
| `carbonSource` | – | no | Use `simulated` for values that are not real grid data |

A factor is used only if **every** eligible node reports it; otherwise it is listed in
`missingFactors` and the remaining weights are rescaled.

### Response (200)

```json
{
  "requestId": "req-123",
  "selectedNode": "edge-c",
  "greenScore": 0.7018,
  "scoreBreakdown": { "carbon": 0.2105, "latency": 0.0877, "cpu": 0.0, "queue": 0.0 },
  "reason": "Highest Green Score (0.70) among 3 eligible node(s). Best or tied-best on: CPU usage, queue length",
  "consideredNodes": ["edge-a", "edge-b", "edge-c"],
  "excludedNodes": [],
  "rankings": [ { "node": "edge-c", "greenScore": 0.7018, "scoreBreakdown": {}, "normalized": {} } ],
  "weightsUsed": { "carbon": 0.4211, "latency": 0.2632, "cpu": 0.2105, "queue": 0.1053 },
  "missingFactors": [],
  "carbonSources": ["simulated"]
}
```

- `greenScore`: 0–1, **higher is better**. It ranks nodes; it is not an emissions measurement.
- `scoreBreakdown`: each factor's weighted cost (lower is better). `greenScore = 1 - sum(scoreBreakdown)`.

### Errors

- **503**: no eligible node. `detail.excludedNodes` lists each node and why it was excluded.
- **422**: invalid input (for example an empty `nodes` list or `cpuUsage` above 100).

## Scoring rules

1. Exclude nodes that are not `healthy`, or above 90% CPU or 95% RAM.
2. Weights: carbon 40%, latency 25%, CPU 20%, queue 10% (predicted load is added in Phase 2).
3. Min-max normalize each factor across eligible nodes: best = 0, worst = 1. If all nodes are equal, all get 0.
4. Green Score = 1 - sum(weight x normalized value).
5. Ties go to lower CPU usage, then node ID.

Weights and limits are in `scheduler/app/core/config.py`.
