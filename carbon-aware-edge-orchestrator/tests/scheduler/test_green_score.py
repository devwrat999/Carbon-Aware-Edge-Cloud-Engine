import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.schemas import NodeState
from app.scoring.green_score import NoEligibleNodesError, select_node

client = TestClient(app)

# Worked example: carbon values are simulated.
EXAMPLE_NODES = [
    {"node": "edge-a", "cpuUsage": 80, "queueLength": 6, "latencyMs": 10, "carbonIntensity": 700, "carbonSource": "simulated"},
    {"node": "edge-b", "cpuUsage": 40, "queueLength": 2, "latencyMs": 25, "carbonIntensity": 300, "carbonSource": "simulated"},
    {"node": "edge-c", "cpuUsage": 20, "queueLength": 0, "latencyMs": 15, "carbonIntensity": 500, "carbonSource": "simulated"},
]


def nodes(data):
    return [NodeState(**n) for n in data]


def test_balanced_choice_beats_greenest_node():
    decision = select_node(nodes(EXAMPLE_NODES))
    scores = {s.node: round(s.green_score, 2) for s in decision.rankings}

    assert decision.selected.node == "edge-c"
    assert scores == {"edge-c": 0.70, "edge-b": 0.63, "edge-a": 0.26}
    assert [s.node for s in decision.rankings] == ["edge-c", "edge-b", "edge-a"]


def test_weights_rescaled_to_sum_to_one():
    decision = select_node(nodes(EXAMPLE_NODES))
    assert sum(decision.weights_used.values()) == pytest.approx(1.0)
    assert decision.weights_used["carbon"] == pytest.approx(0.40 / 0.95)


def test_unhealthy_and_overloaded_nodes_are_excluded():
    data = [
        {**EXAMPLE_NODES[0]},
        {**EXAMPLE_NODES[1], "status": "unavailable"},
        {**EXAMPLE_NODES[2], "cpuUsage": 95},
    ]
    decision = select_node(nodes(data))

    assert decision.selected.node == "edge-a"
    assert decision.considered == ["edge-a"]
    assert {e["node"] for e in decision.excluded} == {"edge-b", "edge-c"}


def test_no_eligible_nodes_raises():
    data = [{"node": "edge-a", "status": "unavailable"}]
    with pytest.raises(NoEligibleNodesError) as error:
        select_node(nodes(data))
    assert error.value.excluded[0]["node"] == "edge-a"


def test_factor_missing_on_any_node_is_dropped():
    # Carbon and queue are not reported yet, so only CPU and latency are used.
    data = [
        {"node": "edge-a", "cpuUsage": 50, "latencyMs": 10},
        {"node": "edge-b", "cpuUsage": 10, "latencyMs": 12, "carbonIntensity": 300},
    ]
    decision = select_node(nodes(data))

    assert set(decision.missing_factors) == {"carbon", "queue"}
    assert set(decision.weights_used) == {"cpu", "latency"}
    assert decision.weights_used["cpu"] == pytest.approx(0.20 / 0.45)
    # Latency (0.25/0.45) now outweighs CPU (0.20/0.45), so the faster node wins.
    assert decision.selected.node == "edge-a"


def test_equal_values_do_not_divide_by_zero():
    # Same laptop, same grid: carbon is identical on every node.
    data = [
        {"node": "edge-a", "cpuUsage": 60, "carbonIntensity": 450},
        {"node": "edge-b", "cpuUsage": 20, "carbonIntensity": 450},
    ]
    decision = select_node(nodes(data))

    assert all(s.normalized["carbon"] == 0.0 for s in decision.rankings)
    assert decision.selected.node == "edge-b"


def test_tie_goes_to_lower_cpu_then_node_id():
    data = [
        {"node": "edge-b", "carbonIntensity": 400},
        {"node": "edge-a", "carbonIntensity": 400},
    ]
    assert select_node(nodes(data)).selected.node == "edge-a"


def test_single_node_scores_one():
    decision = select_node(nodes([EXAMPLE_NODES[0]]))
    assert decision.selected.green_score == pytest.approx(1.0)


# ---- HTTP API ----

def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "running"


def test_schedule_endpoint_returns_decision():
    response = client.post("/schedule", json={"requestId": "req-1", "nodes": EXAMPLE_NODES})
    body = response.json()

    assert response.status_code == 200
    assert body["requestId"] == "req-1"
    assert body["selectedNode"] == "edge-c"
    assert body["greenScore"] == pytest.approx(0.70, abs=0.01)
    assert set(body["scoreBreakdown"]) == {"carbon", "latency", "cpu", "queue"}
    assert body["consideredNodes"] == ["edge-a", "edge-b", "edge-c"]
    assert body["carbonSources"] == ["simulated"]
    assert "0.70" in body["reason"]


def test_schedule_endpoint_503_when_no_nodes_eligible():
    response = client.post("/schedule", json={"nodes": [{"node": "edge-a", "status": "unavailable"}]})
    assert response.status_code == 503
    assert response.json()["detail"]["excludedNodes"][0]["node"] == "edge-a"


def test_schedule_endpoint_rejects_invalid_input():
    assert client.post("/schedule", json={"nodes": []}).status_code == 422
    assert client.post("/schedule", json={"nodes": [{"node": "edge-a", "cpuUsage": 150}]}).status_code == 422
