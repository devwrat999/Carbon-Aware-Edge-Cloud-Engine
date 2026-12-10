"""Green Score: rule-based multi-objective node selection.

Steps for one request:
  1. Exclude unhealthy or overloaded nodes.
  2. Keep only factors that every eligible node reports, and rescale their
     weights so they add up to 1.
  3. Min-max normalize each factor to 0 (best) .. 1 (worst). If all nodes
     have the same value, the factor cannot separate them and every node gets 0.
  4. Weighted cost = sum(weight * normalized value).
     Green Score = 1 - weighted cost, so higher is better (range 0..1).
  5. Pick the highest score. Ties go to lower CPU usage, then node ID.

This is a ranking score, not a measurement of emissions.
"""

from dataclasses import dataclass, field

from app.core import config
from app.models.schemas import NodeState

FACTOR_LABELS = {
    "carbon": "carbon intensity",
    "latency": "latency",
    "cpu": "CPU usage",
    "queue": "queue length",
}


class NoEligibleNodesError(Exception):
    def __init__(self, excluded: list[dict[str, str]]):
        self.excluded = excluded
        super().__init__("No eligible nodes to schedule on")


@dataclass
class ScoredNode:
    node: str
    green_score: float
    breakdown: dict[str, float]
    normalized: dict[str, float]
    cpu: float | None


@dataclass
class Decision:
    selected: ScoredNode
    rankings: list[ScoredNode]
    excluded: list[dict[str, str]]
    weights_used: dict[str, float]
    missing_factors: list[str]
    carbon_sources: list[str]
    reason: str = ""
    considered: list[str] = field(default_factory=list)


def _exclusion_reason(node: NodeState, max_cpu: float, max_ram: float) -> str | None:
    if node.status != "healthy":
        return f"status is '{node.status}'"
    if node.cpuUsage is not None and node.cpuUsage > max_cpu:
        return f"CPU usage {node.cpuUsage}% is above the {max_cpu}% limit"
    if node.ramUsage is not None and node.ramUsage > max_ram:
        return f"RAM usage {node.ramUsage}% is above the {max_ram}% limit"
    return None


def _normalize(values: list[float]) -> list[float]:
    low, high = min(values), max(values)
    if high == low:
        return [0.0 for _ in values]
    return [(v - low) / (high - low) for v in values]


def _build_reason(selected: ScoredNode, eligible_count: int, weights: dict[str, float]) -> str:
    text = f"Highest Green Score ({selected.green_score:.2f}) among {eligible_count} eligible node(s)"
    if not weights:
        return text + "; no comparable factors were available, so the tie-break picked it"

    best = [FACTOR_LABELS[f] for f, v in selected.normalized.items() if v == 0.0]
    worst = [FACTOR_LABELS[f] for f, v in selected.normalized.items() if v == 1.0]
    if best:
        text += f". Best or tied-best on: {', '.join(best)}"
    if worst:
        text += f". Worst on: {', '.join(worst)}, outweighed by its other factors"
    return text


def select_node(
    nodes: list[NodeState],
    weights: dict[str, float] | None = None,
    max_cpu: float = config.MAX_CPU_USAGE,
    max_ram: float = config.MAX_RAM_USAGE,
) -> Decision:
    weights = weights or config.DEFAULT_WEIGHTS

    eligible: list[NodeState] = []
    excluded: list[dict[str, str]] = []
    for node in nodes:
        reason = _exclusion_reason(node, max_cpu, max_ram)
        if reason:
            excluded.append({"node": node.node, "reason": reason})
        else:
            eligible.append(node)

    if not eligible:
        raise NoEligibleNodesError(excluded)

    # A factor is only usable if every eligible node reports it; otherwise
    # nodes could not be compared fairly on it.
    active = {
        factor: weight
        for factor, weight in weights.items()
        if weight > 0
        and all(getattr(n, config.FACTOR_FIELDS[factor]) is not None for n in eligible)
    }
    missing = [f for f in weights if f not in active]
    total = sum(active.values())
    weights_used = {f: w / total for f, w in active.items()} if total else {}

    normalized_by_factor = {
        factor: _normalize([getattr(n, config.FACTOR_FIELDS[factor]) for n in eligible])
        for factor in weights_used
    }

    scored: list[ScoredNode] = []
    for i, node in enumerate(eligible):
        normalized = {f: normalized_by_factor[f][i] for f in weights_used}
        breakdown = {f: weights_used[f] * normalized[f] for f in weights_used}
        scored.append(
            ScoredNode(
                node=node.node,
                green_score=1.0 - sum(breakdown.values()),
                breakdown=breakdown,
                normalized=normalized,
                cpu=node.cpuUsage,
            )
        )

    scored.sort(
        key=lambda s: (
            -round(s.green_score, 9),
            s.cpu if s.cpu is not None else float("inf"),
            s.node,
        )
    )
    selected = scored[0]

    carbon_sources = sorted({n.carbonSource for n in eligible if n.carbonSource})

    return Decision(
        selected=selected,
        rankings=scored,
        excluded=excluded,
        weights_used=weights_used,
        missing_factors=missing,
        carbon_sources=carbon_sources,
        reason=_build_reason(selected, len(eligible), weights_used),
        considered=[n.node for n in eligible],
    )
