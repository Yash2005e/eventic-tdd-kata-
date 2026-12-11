from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def make_event(client, admin_headers, code="WL-1", seats=2, price=100.0):
    res = client.post(
        "/api/events",
        json={
            "event_code": code,
            "name": "Championship Finals",
            "venue": "National Arena",
            "category": "sports",
            "date_time": future_iso(7),
            "ticket_price": price,
            "seats_available": seats,
        },
        headers=admin_headers,
    )
    assert res.status_code == 201
    return res.json()


def test_seat_hold_reserves_seats_and_confirm_converts_to_booking(client, admin_headers, user_headers):
    event = make_event(client, admin_headers, code="HOLD-1", seats=5, price=60.0)

    hold_res = client.post(
        f"/api/events/{event['id']}/hold",
        json={"tickets": 2, "ttl_minutes": 10},
        headers=user_headers,
    )
    assert hold_res.status_code == 201
    hold = hold_res.json()
    assert hold["status"] == "active"
    assert hold["tickets"] == 2

    # Available seats drop from 5 to 3 while held
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 3

    # Confirming the hold turns it into a confirmed booking
    confirm_res = client.post(f"/api/holds/{hold['id']}/confirm", headers=user_headers)
    assert confirm_res.status_code == 201
    booking = confirm_res.json()
    assert booking["status"] == "confirmed"
    assert booking["tickets"] == 2
    assert booking["total_price"] == 120.0


def test_waitlist_auto_promotes_in_fifo_order_on_cancellation(client, admin_headers, user_headers):
    event = make_event(client, admin_headers, code="WL-FIFO", seats=2, price=90.0)

    # User 1 books all 2 seats -> event is now sold out
    b1 = client.post(
        f"/api/events/{event['id']}/book",
        json={"tickets": 2},
        headers=user_headers,
    ).json()
    assert b1["status"] == "confirmed"

    # Register & login User 2 (first in waitlist) and User 3 (second in waitlist)
    def make_user(email):
        client.post("/api/auth/register", json={"name": email, "email": email, "password": "Password123!"})
        tok = client.post("/api/auth/login", json={"email": email, "password": "Password123!"}).json()["access_token"]
        return {"Authorization": f"Bearer {tok}"}

    u2_headers = make_user("waiter1@example.com")
    u3_headers = make_user("waiter2@example.com")

    # Booking when sold out fails with 400
    sold_out = client.post(f"/api/events/{event['id']}/book", json={"tickets": 1}, headers=u2_headers)
    assert sold_out.status_code == 400

    # Both waiters join the waitlist
    w2 = client.post(f"/api/events/{event['id']}/waitlist", json={"tickets": 2}, headers=u2_headers)
    assert w2.status_code == 201
    w3 = client.post(f"/api/events/{event['id']}/waitlist", json={"tickets": 1}, headers=u3_headers)
    assert w3.status_code == 201

    # User 1 cancels 2 seats -> User 2 (first in FIFO queue needing 2 seats) is auto-promoted!
    cancel_res = client.post(f"/api/bookings/{b1['id']}/cancel", headers=user_headers)
    assert cancel_res.status_code == 200

    u2_bookings = client.get("/api/bookings/me", headers=u2_headers).json()
    assert len(u2_bookings) == 1
    assert u2_bookings[0]["status"] == "confirmed"
    assert u2_bookings[0]["tickets"] == 2
    assert u2_bookings[0]["total_price"] == 180.0

    # Seats are now allocated to promoted User 2 (0 left)
    events = client.get("/api/events", headers=user_headers).json()
    assert events[0]["seats_available"] == 0
