from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient


def _register_and_login(client: TestClient, name: str, email: str, password: str) -> dict:
    client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_null_fields_in_event_payload_return_422_not_500(client: TestClient, admin_headers: dict):
    res = client.post(
        "/api/events",
        json={
            "event_code": "NULL-1",
            "name": None,
            "venue": "Main Venue",
            "city": None,
            "category": "concert",
            "date_time": None,
            "ticket_price": None,
            "seats_available": 10,
        },
        headers=admin_headers,
    )
    assert res.status_code == 422


def test_delete_event_admin_allowed_non_admin_forbidden(
    client: TestClient, admin_headers: dict, user_headers: dict
):
    other_user_headers = _register_and_login(client, "Del User", "del.user@example.com", "Pass123!")

    future_dt = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    create_res = client.post(
        "/api/events",
        json={
            "event_code": "DEL-101",
            "name": "Deletable Event",
            "venue": "Stage A",
            "city": "Pune",
            "category": "concert",
            "date_time": future_dt,
            "ticket_price": 750.0,
            "seats_available": 20,
        },
        headers=admin_headers,
    )
    assert create_res.status_code == 201
    event_id = create_res.json()["id"]

    # Both default user_headers and newly registered user are forbidden from deleting events
    assert client.delete(f"/api/events/{event_id}", headers=user_headers).status_code == 403
    assert client.delete(f"/api/events/{event_id}", headers=other_user_headers).status_code == 403

    admin_del = client.delete(f"/api/events/{event_id}", headers=admin_headers)
    assert admin_del.status_code in (200, 204)

    get_after = client.get(f"/api/events/{event_id}", headers=admin_headers)
    assert get_after.status_code == 404