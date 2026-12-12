from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient


def _auth_headers(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _register_and_login(client: TestClient, name: str, email: str, password: str) -> dict:
    client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    return _auth_headers(client, email, password)


def test_null_fields_in_event_payload_return_422_not_500(client: TestClient):
    admin_headers = _auth_headers(client, "admin@eventic.com", "AdminPass123!")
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


def test_delete_event_admin_allowed_non_admin_forbidden(client: TestClient):
    admin_headers = _auth_headers(client, "admin@eventic.com", "AdminPass123!")
    user_headers = _register_and_login(client, "Del User", "del.user@example.com", "Pass123!")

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

    non_admin_del = client.delete(f"/api/events/{event_id}", headers=user_headers)
    assert non_admin_del.status_code == 403

    admin_del = client.delete(f"/api/events/{event_id}", headers=admin_headers)
    assert admin_del.status_code in (200, 204)

    get_after = client.get(f"/api/events/{event_id}")
    assert get_after.status_code == 404