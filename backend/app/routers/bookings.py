import hashlib
import json
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.idempotency import IdempotencyRecord
from app.models.user import User
from app.routers.auth import get_current_user, require_admin
from app.schemas.booking import (
    AuditLogResponse,
    BookingCreate,
    BookingResponse,
    SeatHoldCreate,
    SeatHoldResponse,
    WaitlistCreate,
    WaitlistResponse,
)
from app.services.booking_service import (
    claim,
    confirm_seat_hold,
    give_seats,
    create_seat_hold,
    promote_waitlist,
    record_audit,
    release_expired_holds,
    to_utc,
)

router = APIRouter(prefix="/api", tags=["bookings"])


def _compute_payload_hash(user_id: int, event_id: int, tickets: int) -> str:
    canonical = json.dumps({"user_id": user_id, "event_id": event_id, "tickets": tickets}, sort_keys=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@router.post("/events/{event_id}/book", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def book_event_tickets(
    event_id: int,
    payload: BookingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
):
    if current_user.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admins cannot book tickets",
        )

    release_expired_holds(db, event_id=event_id)

    payload_hash = _compute_payload_hash(current_user.id, event_id, payload.tickets)
    if idempotency_key:
        existing_idem = (
            db.query(IdempotencyRecord)
            .filter(
                IdempotencyRecord.user_id == current_user.id,
                IdempotencyRecord.idempotency_key == idempotency_key,
            )
            .first()
        )
        if existing_idem:
            if existing_idem.payload_hash != payload_hash:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Idempotency-Key reused with a different booking payload",
                )
            existing_booking = db.query(Booking).filter(Booking.id == existing_idem.booking_id).first()
            if existing_booking:
                return existing_booking

    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot book tickets for a past event")

    if payload.tickets <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ticket count must be positive")

    updated = db.execute(
        text(
            "UPDATE events "
            "SET seats_available = seats_available - :tickets "
            "WHERE id = :event_id AND seats_available >= :tickets"
        ),
        {"tickets": int(payload.tickets), "event_id": int(event_id)},
    )
    if updated.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Not enough seats available")

    db.refresh(event)
    total_price = round(float(event.ticket_price) * int(payload.tickets), 2)

    booking = Booking(
        user_id=current_user.id,
        event_id=event.id,
        tickets=payload.tickets,
        total_price=total_price,
        status="confirmed",
    )
    db.add(booking)
    db.flush()

    if idempotency_key:
        db.add(
            IdempotencyRecord(
                idempotency_key=idempotency_key,
                user_id=current_user.id,
                payload_hash=payload_hash,
                booking_id=booking.id,
            )
        )

    record_audit(
        db,
        actor=current_user,
        action="BOOKING_CONFIRMED",
        target_type="booking",
        target_id=booking.id,
        details=f"Confirmed {booking.tickets} tickets for event {event.event_code} (total {booking.total_price})",
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        record = (
            db.query(IdempotencyRecord)
            .filter_by(user_id=current_user.id, idempotency_key=idempotency_key)
            .first()
        )
        if not record or record.payload_hash != payload_hash:
            raise HTTPException(status_code=409, detail="Conflicting booking request")
        return db.get(Booking, record.booking_id)
    db.refresh(booking)
    return booking


@router.get("/bookings/me", response_model=List[BookingResponse])
def get_my_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(Booking)
        .filter(Booking.user_id == current_user.id)
        .order_by(Booking.id.desc())
        .all()
    )


@router.post("/bookings/{booking_id}/cancel", response_model=BookingResponse)
def cancel_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found")

    if booking.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to cancel this booking")

    if booking.status == "cancelled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Booking is already cancelled")

    event = db.query(Event).filter(Event.id == booking.event_id).first()
    if event and to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot cancel a booking after the event has started",
        )

    if not claim(db, booking, "confirmed", "cancelled"):
        raise HTTPException(status_code=400, detail="Booking is already cancelled")
    if event:
        give_seats(db, event, booking.tickets)
        promote_waitlist(db, event)

    record_audit(
        db,
        actor=current_user,
        action="BOOKING_CANCELLED",
        target_type="booking",
        target_id=booking.id,
        details=f"Cancelled booking #{booking.id} and restored {booking.tickets} seats",
    )
    db.commit()
    db.refresh(booking)
    return booking


@router.post("/events/{event_id}/hold", response_model=SeatHoldResponse, status_code=status.HTTP_201_CREATED)
def hold_seats(
    event_id: int,
    payload: SeatHoldCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admins cannot hold seats")

    release_expired_holds(db, event_id=event_id)
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot hold seats for a past event")

    if payload.tickets <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ticket count must be positive")

    if event.seats_available < payload.tickets:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Not enough seats available for hold")

    hold = create_seat_hold(db, user=current_user, event=event, tickets=payload.tickets, ttl_minutes=payload.ttl_minutes)
    db.commit()
    db.refresh(hold)
    return hold


@router.post("/holds/{hold_id}/confirm", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def confirm_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    hold = db.query(SeatHold).filter(SeatHold.id == hold_id).first()
    if not hold:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hold not found")
    if hold.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your seat hold")

    event = db.query(Event).filter(Event.id == hold.event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot confirm hold after event has started")

    if hold.status != "active":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Hold is already {hold.status}")

    if to_utc(hold.expires_at) <= datetime.now(timezone.utc):
        if claim(db, hold, "active", "expired"):
            give_seats(db, event, hold.tickets)
            promote_waitlist(db, event)
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Seat hold has expired")

    booking = confirm_seat_hold(db, hold=hold, event=event, user=current_user)
    db.commit()
    db.refresh(booking)
    return booking


@router.post("/holds/{hold_id}/release", response_model=SeatHoldResponse)
def release_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    hold = db.query(SeatHold).filter(SeatHold.id == hold_id).first()
    if not hold:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hold not found")
    if hold.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to release this hold")

    if claim(db, hold, "active", "released"):
        event = db.query(Event).filter(Event.id == hold.event_id).first()
        if event:
            give_seats(db, event, hold.tickets)
            if to_utc(event.date_time) > datetime.now(timezone.utc):
                promote_waitlist(db, event)
        record_audit(
            db,
            actor=current_user,
            action="HOLD_RELEASED",
            target_type="hold",
            target_id=hold.id,
            details=f"Released hold #{hold.id} ({hold.tickets} seats)",
        )
        db.commit()
        db.refresh(hold)
    return hold


@router.post("/events/{event_id}/waitlist", response_model=WaitlistResponse, status_code=status.HTTP_201_CREATED)
def join_waitlist(
    event_id: int,
    payload: WaitlistCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admins cannot join waitlist")

    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot join waitlist for a past event")

    if payload.tickets <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ticket count must be positive")

    entry = WaitlistEntry(
        user_id=current_user.id,
        event_id=event.id,
        tickets=payload.tickets,
        status="waiting",
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


@router.get("/admin/analytics")
def get_admin_analytics(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    confirmed_bookings = db.query(Booking).filter(Booking.status == "confirmed").all()
    events_by_id = {ev.id: ev for ev in db.query(Event).all()}

    total_revenue = round(sum(float(b.total_price or 0.0) for b in confirmed_bookings), 2)
    total_tickets_sold = sum(int(b.tickets or 0) for b in confirmed_bookings)
    by_category: dict = {}

    for b in confirmed_bookings:
        ev = events_by_id.get(b.event_id)
        cat = (ev.category if ev and ev.category else "general")
        if cat not in by_category:
            by_category[cat] = {"revenue": 0.0, "tickets": 0, "bookings": 0}
        by_category[cat]["revenue"] = round(by_category[cat]["revenue"] + float(b.total_price or 0.0), 2)
        by_category[cat]["tickets"] += int(b.tickets or 0)
        by_category[cat]["bookings"] += 1

    return {
        "total_revenue": total_revenue,
        "total_tickets_sold": total_tickets_sold,
        "confirmed_bookings_count": len(confirmed_bookings),
        "by_category": by_category,
    }


@router.get("/admin/audit-logs", response_model=List[AuditLogResponse])
def list_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    return db.query(AuditLog).order_by(AuditLog.id.desc()).all()