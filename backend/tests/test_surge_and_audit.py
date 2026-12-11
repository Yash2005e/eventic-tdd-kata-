from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def test_surge_pricing_applies_when_inventory_runs_low(client, admin_headers, user_headers):
    # Create event with 10 seats at $100 each
    event = client.post(
        "/api/events",
        json={
            "event_code": "SURGE-1",
            "name": "VIP Gala",
            "venue": "Grand Ballroom",
            "category": "concert",
            "date_time": future_iso(6),
            "ticket_price": 100.0,
            "seats_available": 10,
        },
        headers=admin_headers,
    ).json()

    # Book 8 seats -> 2 seats left (20% remaining -> <25%, so +15% surge = $115/ticket)
    b1 = client.post(f"/api/events/{event['id']}/book", json={"tickets": 8}, headers=user_headers)
    assert b1.status_code == 201
    assert b1.json()["total_price"] == 800.0

    # Book 1 more seat -> 1 seat left (10% remaining -> <25% surge = $115)
    b2 = client.post(f"/api/events/{event['id']}/book", json={"tickets": 1}, headers=user_headers)
    assert b2.status_code == 201
    assert b2.json()["total_price"] == 115.0


def test_admin_audit_logs_track_domain_actions_and_block_non_admin(client, admin_headers, user_headers):
    # Non-admin cannot view audit logs
    forbidden = client.get("/api/admin/audit-logs", headers=user_headers)
    assert forbidden.status_code == 403

    event = client.post(
        "/api/events",
        json={
            "event_code": "AUD-1",
            "name": "Architecture Talk",
            "venue": "Tech Hall",
            "category": "conference",
            "date_time": future_iso(4),
            "ticket_price": 50.0,
            "seats_available": 5,
        },
        headers=admin_headers,
    ).json()

    booking = client.post(f"/api/events/{event['id']}/book", json={"tickets": 2}, headers=user_headers).json()
    client.post(f"/api/bookings/{booking['id']}/cancel", headers=user_headers)

    logs_res = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert logs_res.status_code == 200
    actions = [entry["action"] for entry in logs_res.json()]
    assert "BOOKING_CONFIRMED" in actions
    assert "BOOKING_CANCELLED" in actions
