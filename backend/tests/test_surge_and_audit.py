from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def test_exact_pricing_consistency_between_direct_booking_and_hold(client, admin_headers, user_headers):
    event = client.post(
        "/api/events",
        json={
            "event_code": "PRICE-1",
            "name": "VIP Gala",
            "venue": "Grand Ballroom, Pune",
            "category": "concert",
            "date_time": future_iso(6),
            "ticket_price": 1000.0,
            "seats_available": 10,
        },
        headers=admin_headers,
    ).json()

    # Direct booking of 2 tickets -> exact 2 * 1000 = 2000.0
    b1 = client.post(f"/api/events/{event['id']}/book", json={"tickets": 2}, headers=user_headers)
    assert b1.status_code == 201
    assert b1.json()["total_price"] == 2000.0

    # Hold + confirm of 2 tickets -> exact 2 * 1000 = 2000.0
    hold = client.post(
        f"/api/events/{event['id']}/hold",
        json={"tickets": 2, "ttl_minutes": 5},
        headers=user_headers,
    ).json()
    b2 = client.post(f"/api/holds/{hold['id']}/confirm", headers=user_headers)
    assert b2.status_code == 201
    assert b2.json()["total_price"] == 2000.0


def test_admin_audit_logs_track_domain_actions_and_block_non_admin(client, admin_headers, user_headers):
    event = client.post(
        "/api/events",
        json={
            "event_code": "AUD-1",
            "name": "Audit Test Concert",
            "venue": "Main Arena, Mumbai",
            "category": "concert",
            "date_time": future_iso(4),
            "ticket_price": 800.0,
            "seats_available": 5,
        },
        headers=admin_headers,
    ).json()

    booking = client.post(f"/api/events/{event['id']}/book", json={"tickets": 2}, headers=user_headers).json()
    client.post(f"/api/bookings/{booking['id']}/cancel", headers=user_headers)

    forbidden = client.get("/api/admin/audit-logs", headers=user_headers)
    assert forbidden.status_code == 403

    logs_res = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert logs_res.status_code == 200
    actions = [entry["action"] for entry in logs_res.json()]
    assert "BOOKING_CONFIRMED" in actions
    assert "BOOKING_CANCELLED" in actions