from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.user import User

DEFAULT_HOLD_TTL_MINUTES = 5
MAX_HOLD_TTL_MINUTES = 15


def to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def record_audit(
    db: Session,
    *,
    action: str,
    target_type: str = "",
    target_id: int = 0,
    details: str = "",
    actor: Optional[User] = None,
    actor_user_id: Optional[int] = None,
) -> AuditLog:
    resolved_user_id = actor_user_id if actor_user_id is not None else (actor.id if actor else None)
    prefix_parts = [p for p in (target_type, f"#{target_id}" if target_id else "") if p]
    prefix = f"[{' '.join(prefix_parts)}] " if prefix_parts else ""
    entry = AuditLog(
        actor_user_id=resolved_user_id,
        action=action,
        details=f"{prefix}{details}".strip(),
    )
    db.add(entry)
    return entry


def take_seats(db: Session, event: Event, tickets: int) -> bool:
    """Atomically reserve seats. False if not enough are left."""
    result = db.execute(
        update(Event)
        .where(Event.id == event.id, Event.seats_available >= tickets)
        .values(seats_available=Event.seats_available - tickets)
    )
    db.refresh(event)
    return result.rowcount == 1


def give_seats(db: Session, event: Event, tickets: int) -> None:
    db.execute(update(Event).where(Event.id == event.id).values(seats_available=Event.seats_available + tickets))
    db.refresh(event)


def claim(db: Session, row, old: str, new: str) -> bool:
    """Move a row from one status to another; only one concurrent caller wins."""
    model = type(row)
    result = db.execute(update(model).where(model.id == row.id, model.status == old).values(status=new))
    db.refresh(row)
    return result.rowcount == 1


def promote_waitlist(db: Session, event: Event) -> int:
    """Promote queued waitlist entries in FIFO order while seats and future window allow."""
    if to_utc(event.date_time) <= datetime.now(timezone.utc):
        return 0

    promoted_count = 0
    waiting_entries = (
        db.query(WaitlistEntry)
        .filter(WaitlistEntry.event_id == event.id, WaitlistEntry.status == "waiting")
        .order_by(WaitlistEntry.id.asc())
        .all()
    )

    for entry in waiting_entries:
        if take_seats(db, event, entry.tickets):
            if not claim(db, entry, "waiting", "promoted"):
                give_seats(db, event, entry.tickets)
                continue
            total_price = round(float(event.ticket_price) * int(entry.tickets), 2)
            booking = Booking(
                user_id=entry.user_id,
                event_id=event.id,
                tickets=entry.tickets,
                total_price=total_price,
                status="confirmed",
            )
            db.add(booking)
            db.flush()
            promoted_count += 1
            record_audit(
                db,
                actor_user_id=entry.user_id,
                action="WAITLIST_PROMOTED",
                target_type="booking",
                target_id=booking.id,
                details=f"FIFO promoted waitlist #{entry.id} into booking #{booking.id} ({entry.tickets} tickets)",
            )

    return promoted_count


def release_expired_holds(db: Session, event_id: Optional[int] = None) -> int:
    """Release any active seat holds past expires_at and refill seats."""
    now = datetime.now(timezone.utc)
    query = db.query(SeatHold).filter(SeatHold.status == "active")
    if event_id is not None:
        query = query.filter(SeatHold.event_id == event_id)

    active_holds = query.all()
    released = 0
    for hold in active_holds:
        if to_utc(hold.expires_at) <= now:
            if not claim(db, hold, "active", "expired"):
                continue
            ev = db.query(Event).filter(Event.id == hold.event_id).first()
            if ev:
                give_seats(db, ev, hold.tickets)
                promote_waitlist(db, ev)
            record_audit(
                db,
                actor_user_id=hold.user_id,
                action="HOLD_EXPIRED",
                target_type="hold",
                target_id=hold.id,
                details=f"Expired hold #{hold.id} and restored {hold.tickets} seats",
            )
            released += 1
    return released


def create_seat_hold(
    db: Session,
    *,
    user: User,
    event: Event,
    tickets: int,
    ttl_minutes: int = DEFAULT_HOLD_TTL_MINUTES,
) -> SeatHold:
    bounded_ttl = max(1, min(int(ttl_minutes), MAX_HOLD_TTL_MINUTES))
    now = datetime.now(timezone.utc)
    if not take_seats(db, event, tickets):
        raise HTTPException(status_code=400, detail="Not enough seats available for hold")

    hold = SeatHold(
        user_id=user.id,
        event_id=event.id,
        tickets=tickets,
        expires_at=now + timedelta(minutes=bounded_ttl),
        status="active",
    )
    db.add(hold)
    db.flush()
    record_audit(
        db,
        actor=user,
        action="SEAT_HOLD_CREATED",
        target_type="hold",
        target_id=hold.id,
        details=f"Held {tickets} seats for event {event.event_code} ({bounded_ttl}m TTL)",
    )
    return hold


def confirm_seat_hold(
    db: Session,
    *,
    hold: SeatHold,
    event: Event,
    user: User,
) -> Booking:
    if not claim(db, hold, "active", "confirmed"):
        raise HTTPException(status_code=400, detail="Hold is no longer active")
    total_price = round(float(event.ticket_price) * int(hold.tickets), 2)
    booking = Booking(
        user_id=user.id,
        event_id=event.id,
        tickets=hold.tickets,
        total_price=total_price,
        status="confirmed",
    )
    db.add(booking)
    db.flush()
    record_audit(
        db,
        actor=user,
        action="HOLD_CONFIRMED",
        target_type="booking",
        target_id=booking.id,
        details=f"Confirmed hold #{hold.id} into booking #{booking.id} (total {total_price})",
    )
    return booking