from datetime import datetime, timedelta, timezone


def future_iso(days: int = 5) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def test_otp_login_and_profile_update_visible_to_admin(client, admin_headers):
    # 1. Request OTP for a new user via email + contact_no
    req = client.post(
        "/api/auth/otp/request",
        json={"identifier": "rohan.sharma@example.com", "contact_no": "+919876543210"},
    )
    assert req.status_code == 200
    otp_code = req.json()["demo_otp"]
    assert len(otp_code) == 6

    # 2. Verify OTP -> issues JWT access_token
    ver = client.post(
        "/api/auth/otp/verify",
        json={"identifier": "rohan.sharma@example.com", "otp": otp_code},
    )
    assert ver.status_code == 200
    headers = {"Authorization": f"Bearer {ver.json()['access_token']}"}

    # 3. User updates profile details (name, age, location, interests, contact_no)
    prof = client.put(
        "/api/users/me",
        json={
            "name": "Rohan Sharma",
            "age": 24,
            "contact_no": "+919876543210",
            "location": "Pune",
            "interests": "concerts,tech,sports",
        },
        headers=headers,
    )
    assert prof.status_code == 200
    assert prof.json()["location"] == "Pune"
    assert prof.json()["age"] == 24

    # 4. Admin sees registered user details in /api/admin/users
    users_res = client.get("/api/admin/users", headers=admin_headers)
    assert users_res.status_code == 200
    rohan = next(u for u in users_res.json() if u["email"] == "rohan.sharma@example.com")
    assert rohan["name"] == "Rohan Sharma"
    assert rohan["age"] == 24
    assert rohan["location"] == "Pune"
    assert rohan["interests"] == "concerts,tech,sports"


def test_payment_abandonment_releases_hold_and_refills_seats(client, admin_headers, user_headers):
    ev = client.post(
        "/api/events",
        json={
            "event_code": "PAY-GUARD-1",
            "name": "Arijit Live in Pune",
            "venue": "Mahalaxmi Lawns, Pune",
            "city": "Pune",
            "category": "concert",
            "image_url": "https://images.unsplash.com/photo-1501281668745-f7f57925c3b4",
            "date_time": future_iso(10),
            "ticket_price": 150.0,
            "seats_available": 4,
        },
        headers=admin_headers,
    ).json()

    # Clicking Book opens payment popup -> locks 2 seats via hold
    hold = client.post(
        f"/api/events/{ev['id']}/hold",
        json={"tickets": 2, "ttl_minutes": 5},
        headers=user_headers,
    ).json()

    # Seats drop from 4 -> 2 during checkout
    events_mid = client.get("/api/events", headers=user_headers).json()
    assert events_mid[0]["seats_available"] == 2

    # User closes payment popup -> calls /api/holds/{id}/release -> seats immediately refill to 4!
    rel = client.post(f"/api/holds/{hold['id']}/release", headers=user_headers)
    assert rel.status_code == 200
    assert rel.json()["status"] == "released"

    events_after = client.get("/api/events", headers=user_headers).json()
    assert events_after[0]["seats_available"] == 4


def test_wishlist_and_admin_analytics_insights(client, admin_headers, user_headers):
    ev = client.post(
        "/api/events",
        json={
            "event_code": "ANL-1",
            "name": "Tech Summit Bengaluru",
            "venue": "BIEC, Bengaluru",
            "city": "Bengaluru",
            "category": "conference",
            "date_time": future_iso(8),
            "ticket_price": 200.0,
            "seats_available": 10,
        },
        headers=admin_headers,
    ).json()

    # Toggle wishlist favourite
    fav = client.post(f"/api/wishlist/{ev['id']}", headers=user_headers)
    assert fav.status_code == 200
    assert ev["id"] in fav.json()["event_ids"]

    # Book 3 tickets so analytics reflects revenue & occupancy
    client.post(f"/api/events/{ev['id']}/book", json={"tickets": 3}, headers=user_headers)

    analytics = client.get("/api/admin/analytics", headers=admin_headers)
    assert analytics.status_code == 200
    data = analytics.json()
    assert data["total_revenue"] == 600.0
    assert data["total_tickets_sold"] == 3
    assert len(data["by_category"]) >= 1
