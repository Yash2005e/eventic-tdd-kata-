from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry

MAX_HOLD_TICKETS = 10
MAX_HOLD_TTL_MINUTES = 15


def to_utc(dt: datetime) -> datetime:
    """Normalize any datetime to timezone-aware UTC so IST (+05:30) and other offsets never drift."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def record_audit(
    db: Session,
    action: str,
    details: str,
    actor_user_id: Optional[int] = None,
    event_id: Optional[int] = None,
) -> None:
    """Append an immutable domain audit log entry."""
    db.add(
        AuditLog(
            action=action,
            details=details,
            actor_user_id=actor_user_id,
            event_id=event_id,
            created_at=datetime.now(timezone.utc),
        )
    )


def release_expired_holds(db: Session, event_id: Optional[int] = None) -> None:
    """Release any active seat holds whose TTL has expired and return seats to inventory."""
    now = datetime.now(timezone.utc)
    query = db.query(SeatHold).filter(SeatHold.status == "active")
    if event_id is not None:
        query = query.filter(SeatHold.event_id == event_id)

    for hold in query.all():
        if to_utc(hold.expires_at) <= now:
            hold.status = "expired"
            db.execute(
                update(Event)
                .where(Event.id == hold.event_id)
                .values(seats_available=Event.seats_available + hold.tickets)
            )
            record_audit(
                db,
                action="HOLD_EXPIRED",
                details=f"Expired hold #{hold.id} returned {hold.tickets} seat(s)",
                actor_user_id=hold.user_id,
                event_id=hold.event_id,
            )


def promote_waitlist(db: Session, event: Event) -> None:
    """Promote waiting FIFO entries only when the event is in the future and has available seats."""
    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        return

    waiting_entries = (
        db.query(WaitlistEntry)
        .filter(WaitlistEntry.event_id == event.id, WaitlistEntry.status == "waiting")
        .order_by(WaitlistEntry.created_at.asc(), WaitlistEntry.id.asc())
        .all()
    )

    for entry in waiting_entries:
        db.refresh(event)
        if event.seats_available < entry.tickets:
            continue

        updated = db.execute(
            update(Event)
            .where(Event.id == event.id, Event.seats_available >= entry.tickets)
            .values(seats_available=Event.seats_available - entry.tickets)
        )
        if updated.rowcount == 0:
            continue

        total_price = round(float(event.ticket_price) * int(entry.tickets), 2)
        booking = Booking(
            user_id=entry.user_id,
            event_id=event.id,
            tickets=entry.tickets,
            total_price=total_price,
            status="confirmed",
            booked_at=datetime.now(timezone.utc),
        )
        db.add(booking)
        entry.status = "promoted"

        record_audit(
            db,
            action="WAITLIST_PROMOTED",
            details=f"Promoted waitlist #{entry.id} into booking for {entry.tickets} ticket(s) (₹{total_price})",
            actor_user_id=entry.user_id,
            event_id=event.id,
        )


def create_seat_hold(
    db: Session,
    event_id: int,
    user_id: int,
    tickets: int,
    ttl_minutes: int = 5,
) -> SeatHold:
    """Atomically lock seats for a short checkout window with strict bounds and future-event guard."""
    if tickets < 1 or tickets > MAX_HOLD_TICKETS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Hold quantity must be between 1 and {MAX_HOLD_TICKETS} tickets",
        )
    if ttl_minutes < 1 or ttl_minutes > MAX_HOLD_TTL_MINUTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Hold duration must be between 1 and {MAX_HOLD_TTL_MINUTES} minutes",
        )

    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot hold seats for past events",
        )

    release_expired_holds(db, event_id=event.id)

    updated = db.execute(
        update(Event)
        .where(Event.id == event.id, Event.seats_available >= tickets)
        .values(seats_available=Event.seats_available - tickets)
    )
    if updated.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Not enough seats available to place hold",
        )

    now = datetime.now(timezone.utc)
    hold = SeatHold(
        user_id=user_id,
        event_id=event.id,
        tickets=tickets,
        expires_at=now + timedelta(minutes=ttl_minutes),
        status="active",
        created_at=now,
    )
    db.add(hold)
    record_audit(
        db,
        action="HOLD_CREATED",
        details=f"Held {tickets} seat(s) for {ttl_minutes} min(s)",
        actor_user_id=user_id,
        event_id=event.id,
    )
    return hold


def confirm_seat_hold(db: Session, hold_id: int, user_id: int) -> Booking:
    """Convert an active non-expired seat hold into a confirmed booking at exact ticket_price * tickets."""
    hold = db.query(SeatHold).filter(SeatHold.id == hold_id).first()
    if not hold:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seat hold not found")
    if hold.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your seat hold")
    if hold.status != "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot confirm hold with status '{hold.status}'",
        )

    now = datetime.now(timezone.utc)
    if to_utc(hold.expires_at) <= now:
        hold.status = "expired"
        db.execute(
            update(Event)
            .where(Event.id == hold.event_id)
            .values(seats_available=Event.seats_available + hold.tickets)
        )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Seat hold has expired")

    event = db.query(Event).filter(Event.id == hold.event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    total_price = round(float(event.ticket_price) * int(hold.tickets), 2)
    booking = Booking(
        user_id=user_id,
        event_id=event.id,
        tickets=hold.tickets,
        total_price=total_price,
        status="confirmed",
        booked_at=now,
    )
    db.add(booking)
    db.flush()

    hold.status = "confirmed"
    record_audit(
        db,
        action="BOOKING_CONFIRMED",
        details=f"Confirmed booking #{booking.id} from hold #{hold.id} for {hold.tickets} ticket(s) (₹{total_price})",
        actor_user_id=user_id,
        event_id=event.id,
    )
    return booking