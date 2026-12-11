from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def past_iso(days: int = 2) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def sample_event_payload(code: str = "EVT-101", days: int = 5, price: float = 50.0, seats: int = 100):
    return {
        "event_code": code,
        "name": "Coldplay Live Tour",
        "venue": "DY Patil Stadium",
        "category": "concert",
        "date_time": future_iso(days),
        "ticket_price": price,
        "seats_available": seats,
    }


def test_create_event_admin_success(client, admin_headers):
    res = client.post("/api/events", json=sample_event_payload(), headers=admin_headers)
    assert res.status_code == 201
    data = res.json()
    assert data["event_code"] == "EVT-101"
    assert data["seats_available"] == 100


def test_create_event_non_admin_forbidden(client, user_headers):
    res = client.post("/api/events", json=sample_event_payload(), headers=user_headers)
    assert res.status_code == 403


def test_create_event_duplicate_code_rejected(client, admin_headers):
    client.post("/api/events", json=sample_event_payload("EVT-DUP"), headers=admin_headers)
    res = client.post("/api/events", json=sample_event_payload("EVT-DUP"), headers=admin_headers)
    assert res.status_code == 400


def test_get_upcoming_events_excludes_past(client, admin_headers, user_headers):
    client.post("/api/events", json=sample_event_payload("EVT-FUT", days=3), headers=admin_headers)
    past_payload = sample_event_payload("EVT-PAST", days=-2)
    client.post("/api/events", json=past_payload, headers=admin_headers)

    res = client.get("/api/events", headers=user_headers)
    assert res.status_code == 200
    codes = [e["event_code"] for e in res.json()]
    assert "EVT-FUT" in codes
    assert "EVT-PAST" not in codes


def test_search_events_by_filters(client, admin_headers, user_headers):
    client.post(
        "/api/events",
        json={
            "event_code": "CON-1",
            "name": "Arijit Singh Live",
            "venue": "Mumbai Arena",
            "category": "concert",
            "date_time": future_iso(10),
            "ticket_price": 120.0,
            "seats_available": 200,
        },
        headers=admin_headers,
    )
    client.post(
        "/api/events",
        json={
            "event_code": "TECH-1",
            "name": "PyCon India",
            "venue": "Bengaluru Convention",
            "category": "conference",
            "date_time": future_iso(20),
            "ticket_price": 40.0,
            "seats_available": 150,
        },
        headers=admin_headers,
    )

    # Search by category & max_price
    res = client.get(
        "/api/events/search?category=conference&max_price=50",
        headers=user_headers,
    )
    assert res.status_code == 200
    results = res.json()
    assert len(results) == 1
    assert results[0]["event_code"] == "TECH-1"


def test_update_and_delete_event_admin_only(client, admin_headers, user_headers):
    created = client.post("/api/events", json=sample_event_payload("EVT-UPD"), headers=admin_headers).json()
    event_id = created["id"]

    # Regular user cannot update or delete
    assert client.put(f"/api/events/{event_id}", json={"name": "Hacked"}, headers=user_headers).status_code == 403
    assert client.delete(f"/api/events/{event_id}", headers=user_headers).status_code == 403

    # Admin updates successfully
    upd = client.put(f"/api/events/{event_id}", json={"name": "Updated Concert"}, headers=admin_headers)
    assert upd.status_code == 200
    assert upd.json()["name"] == "Updated Concert"

    # Admin deletes successfully
    dele = client.delete(f"/api/events/{event_id}", headers=admin_headers)
    assert dele.status_code == 204
