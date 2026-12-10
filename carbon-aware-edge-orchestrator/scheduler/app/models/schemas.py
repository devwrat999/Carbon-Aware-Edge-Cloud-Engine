"""Request and response shapes for POST /schedule.

Field names are camelCase to match the Node.js gateway and edge nodes.
"""

from typing import Any, Optional

from pydantic import BaseModel, Field


class NodeState(BaseModel):
    """Current state of one candidate node, as collected by the gateway."""

    node: str = Field(..., min_length=1, description="Node ID, e.g. edge-a")
    status: str = Field("healthy", description="'healthy' or anything else (excluded)")
    cpuUsage: Optional[float] = Field(None, ge=0, le=100, description="CPU usage in %")
    ramUsage: Optional[float] = Field(None, ge=0, le=100, description="RAM usage in %")
    queueLength: Optional[int] = Field(None, ge=0, description="Tasks waiting on the node")
    latencyMs: Optional[float] = Field(None, ge=0, description="Measured response time in ms")
    carbonIntensity: Optional[float] = Field(
        None, ge=0, description="Grid carbon intensity in gCO2e/kWh"
    )
    carbonSource: Optional[str] = Field(
        None, description="Where the carbon value came from, e.g. 'electricitymaps' or 'simulated'"
    )


class ScheduleRequest(BaseModel):
    requestId: Optional[str] = None
    workload: Optional[dict[str, Any]] = None
    nodes: list[NodeState] = Field(..., min_length=1)


class ExcludedNode(BaseModel):
    node: str
    reason: str


class NodeRanking(BaseModel):
    node: str
    greenScore: float
    scoreBreakdown: dict[str, float]
    normalized: dict[str, float]


class ScheduleResponse(BaseModel):
    requestId: Optional[str] = None
    selectedNode: str
    greenScore: float
    scoreBreakdown: dict[str, float]
    reason: str
    consideredNodes: list[str]
    excludedNodes: list[ExcludedNode]
    rankings: list[NodeRanking]
    weightsUsed: dict[str, float]
    missingFactors: list[str]
    carbonSources: list[str]
