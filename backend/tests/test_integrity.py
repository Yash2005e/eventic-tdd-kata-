from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone


def make_event(client, headers, seats=5):
    body = dict(event_code="INT-1", name="Show", venue="Hall", category="concert",
                date_time=(datetime.now(timezone.utc) + timedelta(days=3)).isoformat(),
                ticket_price=100, seats_available=seats)
    return client.post("/api/events", json=body, headers=headers).json()["id"]


def parallel(call):
    with ThreadPoolExecutor(max_workers=10) as pool:
        return [r.status_code for r in pool.map(lambda _: call(), range(10))]


def test_parallel_holds_never_oversell(client, admin_headers, user_headers):
    eid = make_event(client, admin_headers)
    codes = parallel(lambda: client.post(f"/api/events/{eid}/hold", json={"tickets": 5}, headers=user_headers))
    assert codes.count(201) == 1


def test_parallel_confirm_creates_one_booking(client, admin_headers, user_headers):
    eid = make_event(client, admin_headers)
    hold = client.post(f"/api/events/{eid}/hold", json={"tickets": 5}, headers=user_headers).json()["id"]
    codes = parallel(lambda: client.post(f"/api/holds/{hold}/confirm", headers=user_headers))
    assert codes.count(201) == 1


def test_event_with_bookings_cannot_be_deleted(client, admin_headers, user_headers):
    eid = make_event(client, admin_headers)
    client.post(f"/api/events/{eid}/book", json={"tickets": 1}, headers=user_headers)
    assert client.delete(f"/api/events/{eid}", headers=admin_headers).status_code == 409
