from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold


def _auth_headers(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _register_and_login(client: TestClient, name: str, email: str, password: str) -> dict:
    client.post("/api/auth/register", json={"name": name, "email": email, "password": password})
    return _auth_headers(client, email, password)


def test_cancel_booking_after_event_start_is_rejected(client: TestClient, db_session: Session):
    admin_headers = _auth_headers(client, "admin@eventic.com", "AdminPass123!")
    user_headers = _register_and_login(client, "Guard User A", "guard.a@example.com", "Pass123!")

    future_dt = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    ev_res = client.post(
        "/api/events",
        json={
            "event_code": "GRD-START-1",
            "name": "Start Guard Event",
            "venue": "Hall 1",
            "city": "Pune",
            "category": "concert",
            "date_time": future_dt,
            "ticket_price": 500.0,
            "seats_available": 10,
        },
        headers=admin_headers,
    )
    assert ev_res.status_code == 201
    event_id = ev_res.json()["id"]

    book_res = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=user_headers)
    assert book_res.status_code == 201
    booking_id = book_res.json()["id"]

    # Move event start time into the past
    event = db_session.query(Event).filter(Event.id == event_id).first()
    event.date_time = datetime.now(timezone.utc) - timedelta(minutes=10)
    db_session.commit()

    cancel_res = client.post(f"/api/bookings/{booking_id}/cancel", headers=user_headers)
    assert cancel_res.status_code == 400


def test_cancel_booking_owned_by_another_user_is_forbidden(client: TestClient):
    admin_headers = _auth_headers(client, "admin@eventic.com", "AdminPass123!")
    owner_headers = _register_and_login(client, "Owner User", "owner@example.com", "Pass123!")
    other_headers = _register_and_login(client, "Other User", "other@example.com", "Pass123!")

    future_dt = (datetime.now(timezone.utc) + timedelta(hours=5)).isoformat()
    ev_res = client.post(
        "/api/events",
        json={
            "event_code": "GRD-OWN-1",
            "name": "Ownership Event",
            "venue": "Arena",
            "city": "Mumbai",
            "category": "tech",
            "date_time": future_dt,
            "ticket_price": 800.0,
            "seats_available": 10,
        },
        headers=admin_headers,
    )
    assert ev_res.status_code == 201
    event_id = ev_res.json()["id"]

    book_res = client.post(f"/api/events/{event_id}/book", json={"tickets": 1}, headers=owner_headers)
    assert book_res.status_code == 201
    booking_id = book_res.json()["id"]

    forbidden_res = client.post(f"/api/bookings/{booking_id}/cancel", headers=other_headers)
    assert forbidden_res.status_code == 403


def test_confirm_hold_after_event_start_is_rejected(client: TestClient, db_session: Session):
    admin_headers = _auth_headers(client, "admin@eventic.com", "AdminPass123!")
    user_headers = _register_and_login(client, "Hold User", "hold.user@example.com", "Pass123!")

    future_dt = (datetime.now(timezone.utc) + timedelta(hours=4)).isoformat()
    ev_res = client.post(
        "/api/events",
        json={
            "event_code": "GRD-HOLD-1",
            "name": "Hold Start Guard Event",
            "venue": "Auditorium",
            "city": "Bengaluru",
            "category": "workshop",
            "date_time": future_dt,
            "ticket_price": 600.0,
            "seats_available": 8,
        },
        headers=admin_headers,
    )
    assert ev_res.status_code == 201
    event_id = ev_res.json()["id"]

    hold_res = client.post(f"/api/events/{event_id}/hold", json={"tickets": 2}, headers=user_headers)
    assert hold_res.status_code == 201
    hold_id = hold_res.json()["id"]

    event = db_session.query(Event).filter(Event.id == event_id).first()
    event.date_time = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()

    confirm_res = client.post(f"/api/holds/{hold_id}/confirm", headers=user_headers)
    assert confirm_res.status_code == 400
    hold = db_session.query(SeatHold).filter(SeatHold.id == hold_id).first()
    assert hold is not None
    bookings = db_session.query(Booking).filter(Booking.event_id == event_id).all()
    assert len(bookings) == 0