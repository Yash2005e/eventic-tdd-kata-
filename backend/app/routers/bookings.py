import hashlib
from datetime import datetime, timezone
from threading import Lock
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.idempotency import IdempotencyRecord
from app.models.user import User
from app.models.wishlist import WishlistItem
from app.schemas.booking import (
    AuditLogResponse,
    BookingCreate,
    SeatHoldCreate,
    SeatHoldResponse,
    WaitlistCreate,
    WaitlistResponse,
)
from app.services.auth_deps import get_current_user, require_admin
from app.services.booking_service import (
    confirm_seat_hold,
    create_seat_hold,
    promote_waitlist,
    record_audit,
    release_expired_holds,
    to_utc,
)

router = APIRouter(tags=["Bookings, Holds, Waitlist & Insights"])
_booking_lock = Lock()


def _serialize_booking(booking: Booking, db: Session) -> dict:
    """Serialize a booking record along with its associated event summary."""
    ev = db.query(Event).filter(Event.id == booking.event_id).first()
    return {
        "id": booking.id,
        "user_id": booking.user_id,
        "event_id": booking.event_id,
        "tickets": booking.tickets,
        "total_price": booking.total_price,
        "status": booking.status,
        "booked_at": booking.booked_at,
        "event": (
            {
                "id": ev.id,
                "event_code": ev.event_code,
                "name": ev.name,
                "venue": ev.venue,
                "city": ev.city,
                "category": ev.category,
                "date_time": ev.date_time,
                "ticket_price": ev.ticket_price,
            }
            if ev
            else None
        ),
    }


@router.post("/api/events/{event_id}/book", status_code=status.HTTP_201_CREATED)
def book_event_tickets(
    event_id: int,
    payload: BookingCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Book tickets atomically with idempotency support and exact ticket_price * tickets pricing."""
    if payload.tickets < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ticket count must be at least 1",
        )

    idempotency_key = request.headers.get("Idempotency-Key")
    request_hash = hashlib.sha256(
        f"{current_user.id}:{event_id}:{payload.tickets}".encode("utf-8")
    ).hexdigest()

    with _booking_lock:
        if idempotency_key:
            existing_idem = (
                db.query(IdempotencyRecord)
                .filter(
                    IdempotencyRecord.idempotency_key == idempotency_key,
                    IdempotencyRecord.user_id == current_user.id,
                )
                .first()
            )
            if existing_idem:
                if existing_idem.payload_hash != request_hash:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Idempotency-Key reused with a different booking payload",
                    )
                cached_booking = (
                    db.query(Booking)
                    .filter(Booking.id == existing_idem.booking_id)
                    .first()
                )
                if cached_booking:
                    return _serialize_booking(cached_booking, db)

        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Event not found",
            )

        if to_utc(event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot book tickets for past events",
            )

        release_expired_holds(db, event_id=event.id)

        updated = db.execute(
            update(Event)
            .where(Event.id == event.id, Event.seats_available >= payload.tickets)
            .values(seats_available=Event.seats_available - payload.tickets)
        )
        if updated.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Insufficient seats available",
            )

        total_price = round(float(event.ticket_price) * int(payload.tickets), 2)
        booking = Booking(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            total_price=total_price,
            status="confirmed",
            booked_at=datetime.now(timezone.utc),
        )
        db.add(booking)
        db.flush()

        if idempotency_key:
            db.add(
                IdempotencyRecord(
                    idempotency_key=idempotency_key,
                    user_id=current_user.id,
                    payload_hash=request_hash,
                    booking_id=booking.id,
                )
            )

        record_audit(
            db,
            action="BOOKING_CONFIRMED",
            details=f"Confirmed booking #{booking.id} for {payload.tickets} ticket(s) (₹{total_price})",
            actor_user_id=current_user.id,
            event_id=event.id,
        )

        db.commit()
        db.refresh(booking)
        return _serialize_booking(booking, db)


@router.post("/api/events/{event_id}/hold", response_model=SeatHoldResponse, status_code=status.HTTP_201_CREATED)
def hold_event_seats(
    event_id: int,
    payload: SeatHoldCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Temporarily hold seats for a checkout window."""
    with _booking_lock:
        hold = create_seat_hold(
            db=db,
            event_id=event_id,
            user_id=current_user.id,
            tickets=payload.tickets,
            ttl_minutes=payload.ttl_minutes,
        )
        db.commit()
        db.refresh(hold)
        return hold


@router.post("/api/holds/{hold_id}/confirm", status_code=status.HTTP_201_CREATED)
def confirm_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Confirm a seat hold into a confirmed booking."""
    with _booking_lock:
        booking = confirm_seat_hold(db=db, hold_id=hold_id, user_id=current_user.id)
        db.commit()
        db.refresh(booking)
        return _serialize_booking(booking, db)


@router.post("/api/holds/{hold_id}/release", response_model=SeatHoldResponse)
def release_seat_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Release an active seat hold when a user cancels payment and refill seats."""
    with _booking_lock:
        hold = db.query(SeatHold).filter(SeatHold.id == hold_id).first()
        if not hold:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seat hold not found")
        if hold.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your seat hold")

        if hold.status == "active":
            hold.status = "released"
            db.execute(
                update(Event)
                .where(Event.id == hold.event_id)
                .values(seats_available=Event.seats_available + hold.tickets)
            )
            record_audit(
                db,
                action="HOLD_RELEASED",
                details=f"Released hold #{hold.id} and refilled {hold.tickets} seat(s)",
                actor_user_id=current_user.id,
                event_id=hold.event_id,
            )
            db.flush()
            event = db.query(Event).filter(Event.id == hold.event_id).first()
            if event:
                promote_waitlist(db, event)
            db.commit()
            db.refresh(hold)

        return hold


@router.post("/api/events/{event_id}/waitlist", response_model=WaitlistResponse, status_code=status.HTTP_201_CREATED)
def join_waitlist(
    event_id: int,
    payload: WaitlistCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Join the FIFO waitlist for an upcoming event."""
    if payload.tickets < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ticket count must be at least 1")

    with _booking_lock:
        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
        if to_utc(event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot join waitlist for past events",
            )

        entry = WaitlistEntry(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            status="waiting",
            created_at=datetime.now(timezone.utc),
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry


@router.post("/api/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Cancel a booking, restore seats, and promote FIFO waitlist entries."""
    with _booking_lock:
        booking = db.query(Booking).filter(Booking.id == booking_id).first()
        if not booking:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found")
        if booking.user_id != current_user.id and current_user.role != "admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized")
        if booking.status == "cancelled":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Booking is already cancelled")

        booking.status = "cancelled"
        db.execute(
            update(Event)
            .where(Event.id == booking.event_id)
            .values(seats_available=Event.seats_available + booking.tickets)
        )
        record_audit(
            db,
            action="BOOKING_CANCELLED",
            details=f"Cancelled booking #{booking.id} and restored {booking.tickets} seat(s)",
            actor_user_id=current_user.id,
            event_id=booking.event_id,
        )
        db.flush()

        event = db.query(Event).filter(Event.id == booking.event_id).first()
        if event:
            promote_waitlist(db, event)

        db.commit()
        db.refresh(booking)
        return _serialize_booking(booking, db)


@router.get("/api/bookings/me")
def my_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return bookings belonging to the authenticated user."""
    rows = (
        db.query(Booking)
        .filter(Booking.user_id == current_user.id)
        .order_by(Booking.id.desc())
        .all()
    )
    return [_serialize_booking(b, db) for b in rows]


@router.get("/api/admin/audit-logs", response_model=List[AuditLogResponse])
def get_audit_logs(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Return immutable audit log entries for admins."""
    return db.query(AuditLog).order_by(AuditLog.id.desc()).all()


@router.get("/api/wishlist")
def get_my_wishlist(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return wishlisted event IDs for the authenticated user."""
    items = db.query(WishlistItem).filter(WishlistItem.user_id == current_user.id).all()
    return {"event_ids": [i.event_id for i in items]}


@router.post("/api/wishlist/{event_id}")
def toggle_wishlist_item(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add or remove an event from the authenticated user's wishlist."""
    existing = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == current_user.id, WishlistItem.event_id == event_id)
        .first()
    )
    if existing:
        db.delete(existing)
    else:
        db.add(WishlistItem(user_id=current_user.id, event_id=event_id))
    db.commit()
    items = db.query(WishlistItem).filter(WishlistItem.user_id == current_user.id).all()
    return {"event_ids": [i.event_id for i in items]}


@router.get("/api/admin/analytics")
def get_admin_analytics(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Return aggregate revenue, ticket sales, holds, waitlist, and category breakdown."""
    events = db.query(Event).all()
    confirmed = db.query(Booking).filter(Booking.status == "confirmed").all()
    cancelled_count = db.query(Booking).filter(Booking.status == "cancelled").count()
    active_holds_count = db.query(SeatHold).filter(SeatHold.status == "active").count()
    waiting_count = db.query(WaitlistEntry).filter(WaitlistEntry.status == "waiting").count()

    total_revenue = round(sum(b.total_price for b in confirmed), 2)
    total_tickets_sold = sum(b.tickets for b in confirmed)

    event_map = {e.id: e for e in events}
    cat_stats = {}
    event_rev = {}

    for b in confirmed:
        ev = event_map.get(b.event_id)
        cat = ev.category if ev else "other"
        cat_stats.setdefault(cat, {"category": cat, "revenue": 0.0, "tickets": 0})
        cat_stats[cat]["revenue"] = round(cat_stats[cat]["revenue"] + b.total_price, 2)
        cat_stats[cat]["tickets"] += b.tickets

        if ev:
            event_rev.setdefault(
                ev.id,
                {
                    "event_id": ev.id,
                    "name": ev.name,
                    "city": ev.city,
                    "revenue": 0.0,
                    "tickets_sold": 0,
                    "seats_left": ev.seats_available,
                },
            )
            event_rev[ev.id]["revenue"] = round(event_rev[ev.id]["revenue"] + b.total_price, 2)
            event_rev[ev.id]["tickets_sold"] += b.tickets

    return {
        "total_revenue": total_revenue,
        "total_tickets_sold": total_tickets_sold,
        "total_events": len(events),
        "confirmed_bookings": len(confirmed),
        "cancelled_bookings": cancelled_count,
        "active_holds": active_holds_count,
        "waitlist_waiting": waiting_count,
        "by_category": list(cat_stats.values()),
        "top_events": sorted(event_rev.values(), key=lambda x: x["revenue"], reverse=True),
    }