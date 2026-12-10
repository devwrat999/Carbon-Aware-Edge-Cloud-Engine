from fastapi import APIRouter, HTTPException

from app.core import config
from app.models.schemas import (
    ExcludedNode,
    NodeRanking,
    ScheduleRequest,
    ScheduleResponse,
)
from app.scoring.green_score import NoEligibleNodesError, select_node

router = APIRouter()


def _round(values: dict[str, float]) -> dict[str, float]:
    return {k: round(v, 4) for k, v in values.items()}


@router.get("/health")
def health():
    return {"service": config.SERVICE_NAME, "status": "running"}


@router.get("/config")
def get_config():
    return {
        "weights": config.DEFAULT_WEIGHTS,
        "maxCpuUsage": config.MAX_CPU_USAGE,
        "maxRamUsage": config.MAX_RAM_USAGE,
    }


@router.post("/schedule", response_model=ScheduleResponse)
def schedule(request: ScheduleRequest):
    try:
        decision = select_node(request.nodes)
    except NoEligibleNodesError as error:
        raise HTTPException(
            status_code=503,
            detail={"error": str(error), "excludedNodes": error.excluded},
        )

    selected = decision.selected
    return ScheduleResponse(
        requestId=request.requestId,
        selectedNode=selected.node,
        greenScore=round(selected.green_score, 4),
        scoreBreakdown=_round(selected.breakdown),
        reason=decision.reason,
        consideredNodes=decision.considered,
        excludedNodes=[ExcludedNode(**e) for e in decision.excluded],
        rankings=[
            NodeRanking(
                node=s.node,
                greenScore=round(s.green_score, 4),
                scoreBreakdown=_round(s.breakdown),
                normalized=_round(s.normalized),
            )
            for s in decision.rankings
        ],
        weightsUsed=_round(decision.weights_used),
        missingFactors=decision.missing_factors,
        carbonSources=decision.carbon_sources,
    )
