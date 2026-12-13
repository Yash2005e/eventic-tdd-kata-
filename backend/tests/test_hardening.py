from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest


def make_event(client, headers, seats=10, code="HARD-1"):
    return client.post("/api/events", headers=headers, json={
        "event_code": code, "name": "Show", "venue": "Hall", "category": "concert",
        "date_time": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
        "ticket_price": 100, "seats_available": seats,
    }).json()


def parallel(call, times=10):
    with ThreadPoolExecutor(max_workers=times) as pool:
        return [r.status_code for r in pool.map(lambda _: call(), range(times))]


def test_parallel_holds_never_oversell(client, admin_headers, user_headers):
    event = make_event(client, admin_headers, seats=5)
    codes = parallel(lambda: client.post(f"/api/events/{event['id']}/hold", headers=user_headers, json={"tickets": 5}))
    assert codes.count(201) == 1


def test_parallel_confirms_create_one_booking(client, admin_headers, user_headers):
    event = make_event(client, admin_headers)
    hold = client.post(f"/api/events/{event['id']}/hold", headers=user_headers, json={"tickets": 5}).json()
    codes = parallel(lambda: client.post(f"/api/holds/{hold['id']}/confirm", headers=user_headers))
    assert codes.count(201) == 1


def test_parallel_same_idempotency_key_books_once(client, admin_headers, user_headers):
    event = make_event(client, admin_headers)
    headers = {**user_headers, "Idempotency-Key": "same"}
    codes = parallel(lambda: client.post(f"/api/events/{event['id']}/book", headers=headers, json={"tickets": 1}))
    assert set(codes) == {201}
    assert len(client.get("/api/bookings/me", headers=user_headers).json()) == 1


@pytest.mark.parametrize("field", ["date_time", "ticket_price", "seats_available", "city"])
def test_null_update_is_422(client, admin_headers, field):
    event = make_event(client, admin_headers)
    res = client.put(f"/api/events/{event['id']}", headers=admin_headers, json={field: None})
    assert res.status_code == 422


def test_cannot_delete_booked_event(client, admin_headers, user_headers):
    event = make_event(client, admin_headers)
    client.post(f"/api/events/{event['id']}/book", headers=user_headers, json={"tickets": 1})
    assert client.delete(f"/api/events/{event['id']}", headers=admin_headers).status_code == 409


def test_requested_hold_ttl_is_used(client, admin_headers, user_headers):
    event = make_event(client, admin_headers)
    hold = client.post(f"/api/events/{event['id']}/hold", headers=user_headers,
                       json={"tickets": 1, "ttl_minutes": 1}).json()
    expires = datetime.fromisoformat(hold["expires_at"].replace("Z", "+00:00")).replace(tzinfo=timezone.utc)
    assert expires - datetime.now(timezone.utc) <= timedelta(minutes=1)


def test_unknown_event_cannot_be_wishlisted(client, user_headers):
    assert client.post("/api/wishlist/999", headers=user_headers).status_code == 404
