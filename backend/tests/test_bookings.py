from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def past_iso(days: int = 2) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def create_sample_event(client, admin_headers, code="BK-101", days=5, price=75.0, seats=10):
    res = client.post(
        "/api/events",
        json={
            "event_code": code,
            "name": "Symphony Night",
            "venue": "Grand Theatre",
            "category": "theatre",
            "date_time": future_iso(days),
            "ticket_price": price,
            "seats_available": seats,
        },
        headers=admin_headers,
    )
    return res.json()


def test_book_tickets_success_and_price_snapshot(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, price=80.0, seats=10)
    res = client.post(
        f"/api/events/{event['id']}/book",
        json={"tickets": 3},
        headers=user_headers,
    )
    assert res.status_code == 201
    booking = res.json()
    assert booking["tickets"] == 3
    assert booking["total_price"] == 240.0
    assert booking["status"] == "confirmed"

    # Admin updates price later; existing booking price snapshot must remain 240.0
    client.put(f"/api/events/{event['id']}", json={"ticket_price": 150.0}, headers=admin_headers)
    my_bookings = client.get("/api/bookings/me", headers=user_headers).json()
    assert len(my_bookings) == 1
    assert my_bookings[0]["total_price"] == 240.0

    # Verify remaining seats decreased to 7
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 7


def test_book_invalid_ticket_counts_and_oversell_rejected(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, seats=5)

    for bad_payload in [{"tickets": 0}, {"tickets": -2}, {"tickets": 6}]:
        res = client.post(f"/api/events/{event['id']}/book", json=bad_payload, headers=user_headers)
        assert res.status_code in (400, 422)

    # Seats must remain unchanged at 5
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 5


def test_book_past_event_rejected(client, admin_headers, user_headers):
    past_event = client.post(
        "/api/events",
        json={
            "event_code": "PAST-1",
            "name": "Old Show",
            "venue": "Old Hall",
            "category": "theatre",
            "date_time": past_iso(1),
            "ticket_price": 50.0,
            "seats_available": 20,
        },
        headers=admin_headers,
    ).json()

    res = client.post(f"/api/events/{past_event['id']}/book", json={"tickets": 1}, headers=user_headers)
    assert res.status_code == 400


def test_admin_add_seats_and_non_admin_forbidden(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, seats=10)

    forbidden = client.post(f"/api/events/{event['id']}/add-seats", json={"seats": 25}, headers=user_headers)
    assert forbidden.status_code == 403

    ok = client.post(f"/api/events/{event['id']}/add-seats", json={"seats": 25}, headers=admin_headers)
    assert ok.status_code == 200
    assert ok.json()["seats_available"] == 35


def test_cancel_booking_restores_seats_and_prevents_double_cancel(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, seats=10)
    booking = client.post(
        f"/api/events/{event['id']}/book",
        json={"tickets": 4},
        headers=user_headers,
    ).json()

    # Cancel succeeds
    cancel_res = client.post(f"/api/bookings/{booking['id']}/cancel", headers=user_headers)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"

    # Seats restored to 10
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 10

    # Second cancel rejected
    second_cancel = client.post(f"/api/bookings/{booking['id']}/cancel", headers=user_headers)
    assert second_cancel.status_code == 400


def test_cancel_by_different_user_forbidden(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, seats=10)
    booking = client.post(
        f"/api/events/{event['id']}/book",
        json={"tickets": 2},
        headers=user_headers,
    ).json()

    # Register & login a second user
    client.post(
        "/api/auth/register",
        json={"name": "Other User", "email": "other@example.com", "password": "Password123!"},
    )
    other_token = client.post(
        "/api/auth/login",
        json={"email": "other@example.com", "password": "Password123!"},
    ).json()["access_token"]
    other_headers = {"Authorization": f"Bearer {other_token}"}

    res = client.post(f"/api/bookings/{booking['id']}/cancel", headers=other_headers)
    assert res.status_code == 403


def test_concurrent_bookings_never_oversell(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, code="RACE-1", seats=3)

    def attempt_book(_):
        return client.post(
            f"/api/events/{event['id']}/book",
            json={"tickets": 1},
            headers=user_headers,
        ).status_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        statuses = list(pool.map(attempt_book, range(10)))

    assert statuses.count(201) == 3
    assert statuses.count(400) == 7

    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 0


def test_idempotent_booking_returns_same_booking_without_double_deduction(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, code="IDEM-1", price=100.0, seats=10)
    headers = {**user_headers, "Idempotency-Key": "req-abc-123"}

    first = client.post(f"/api/events/{event['id']}/book", json={"tickets": 2}, headers=headers)
    assert first.status_code == 201
    first_booking = first.json()

    # Retry with same Idempotency-Key and identical payload
    retry = client.post(f"/api/events/{event['id']}/book", json={"tickets": 2}, headers=headers)
    assert retry.status_code == 201
    assert retry.json()["id"] == first_booking["id"]

    # Seats must only have been deducted once (10 - 2 = 8)
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 8


def test_idempotency_key_conflict_on_different_payload(client, admin_headers, user_headers):
    event = create_sample_event(client, admin_headers, code="IDEM-2", price=50.0, seats=10)
    headers = {**user_headers, "Idempotency-Key": "req-conflict-999"}

    first = client.post(f"/api/events/{event['id']}/book", json={"tickets": 1}, headers=headers)
    assert first.status_code == 201

    # Reusing the same key with different ticket count must fail with 409 Conflict
    conflict = client.post(f"/api/events/{event['id']}/book", json={"tickets": 3}, headers=headers)
    assert conflict.status_code == 409
