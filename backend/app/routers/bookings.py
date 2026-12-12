import threading
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import update
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.idempotency import IdempotencyRecord
from app.models.user import User
from app.models.wishlist import WishlistItem
from app.schemas.audit_log import AuditLogResponse
from app.schemas.booking import AddSeatsRequest, BookingCreate, BookingResponse
from app.schemas.event import EventResponse
from app.schemas.hold_waitlist import (
    SeatHoldCreate,
    SeatHoldResponse,
    WaitlistCreate,
    WaitlistResponse,
)
from app.services.auth_deps import get_current_user, require_admin
from app.services.pricing import PricingPolicy

router = APIRouter(tags=["Bookings"])
_booking_lock = threading.Lock()


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _record_audit(
    db: Session,
    action: str,
    details: str,
    actor_user_id: Optional[int] = None,
    event_id: Optional[int] = None,
) -> None:
    db.add(
        AuditLog(
            action=action,
            actor_user_id=actor_user_id,
            event_id=event_id,
            details=details,
            created_at=datetime.now(timezone.utc),
        )
    )


def _release_expired_holds(db: Session, event_id: Optional[int] = None) -> None:
    now = datetime.now(timezone.utc)
    query = db.query(SeatHold).filter(SeatHold.status == "active")
    if event_id is not None:
        query = query.filter(SeatHold.event_id == event_id)

    for hold in query.all():
        if _to_utc(hold.expires_at) <= now:
            hold.status = "expired"
            db.execute(
                update(Event)
                .where(Event.id == hold.event_id)
                .values(seats_available=Event.seats_available + hold.tickets)
            )


def _promote_waitlist(db: Session, event: Event) -> None:
    waiting_entries = (
        db.query(WaitlistEntry)
        .filter(WaitlistEntry.event_id == event.id, WaitlistEntry.status == "waiting")
        .order_by(WaitlistEntry.created_at.asc(), WaitlistEntry.id.asc())
        .all()
    )

    for entry in waiting_entries:
        db.refresh(event)
        if event.seats_available >= entry.tickets:
            result = db.execute(
                update(Event)
                .where(Event.id == event.id, Event.seats_available >= entry.tickets)
                .values(seats_available=Event.seats_available - entry.tickets)
            )
            if result.rowcount > 0:
                entry.status = "promoted"
                db.refresh(event)
                unit_price = PricingPolicy.calculate_unit_price(
                    event.ticket_price, event.seats_available, max(event.seats_available + entry.tickets, 1)
                )
                promoted_booking = Booking(
                    user_id=entry.user_id,
                    event_id=event.id,
                    tickets=entry.tickets,
                    total_price=round(unit_price * entry.tickets, 2),
                    booked_at=datetime.now(timezone.utc),
                    status="confirmed",
                )
                db.add(promoted_booking)
                _record_audit(
                    db,
                    action="WAITLIST_PROMOTED",
                    details=f"Promoted waitlist entry #{entry.id} for {entry.tickets} ticket(s)",
                    actor_user_id=entry.user_id,
                    event_id=event.id,
                )


@router.post("/api/events/{event_id}/book", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def book_event_tickets(
    event_id: int,
    payload: BookingCreate,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    with _booking_lock:
        fingerprint = f"event:{event_id}|tickets:{payload.tickets}"

        if idempotency_key:
            existing_record = (
                db.query(IdempotencyRecord)
                .filter(
                    IdempotencyRecord.user_id == current_user.id,
                    IdempotencyRecord.idempotency_key == idempotency_key,
                )
                .first()
            )
            if existing_record:
                if existing_record.request_fingerprint != fingerprint:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Idempotency-Key already used with a different booking payload",
                    )
                return (
                    db.query(Booking)
                    .options(joinedload(Booking.event))
                    .filter(Booking.id == existing_record.booking_id)
                    .first()
                )

        _release_expired_holds(db, event_id=event_id)

        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        if _to_utc(event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot book tickets for an event that has already started or passed",
            )

        if event.initial_seats is None:
            event.initial_seats = event.seats_available

        result = db.execute(
            update(Event)
            .where(Event.id == event_id, Event.seats_available >= payload.tickets)
            .values(seats_available=Event.seats_available - payload.tickets)
        )
        if result.rowcount == 0:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Not enough seats available",
            )

        db.refresh(event)
        baseline_seats = event.initial_seats or (event.seats_available + payload.tickets)
        unit_price = PricingPolicy.calculate_unit_price(
            base_price=event.ticket_price,
            seats_available=event.seats_available,
            initial_seats=baseline_seats,
        )

        booking = Booking(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            total_price=round(unit_price * payload.tickets, 2),
            booked_at=datetime.now(timezone.utc),
            status="confirmed",
        )
        db.add(booking)
        db.flush()

        _record_audit(
            db,
            action="BOOKING_CONFIRMED",
            details=f"Confirmed booking #{booking.id} for {payload.tickets} ticket(s) at ${unit_price}/ea",
            actor_user_id=current_user.id,
            event_id=event.id,
        )

        if idempotency_key:
            db.add(
                IdempotencyRecord(
                    user_id=current_user.id,
                    idempotency_key=idempotency_key,
                    request_fingerprint=fingerprint,
                    booking_id=booking.id,
                )
            )

        db.commit()
        db.refresh(booking)
        return booking


@router.post("/api/events/{event_id}/hold", response_model=SeatHoldResponse, status_code=status.HTTP_201_CREATED)
def create_seat_hold(
    event_id: int,
    payload: SeatHoldCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    with _booking_lock:
        _release_expired_holds(db, event_id=event_id)

        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        if _to_utc(event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot hold seats for an event that has already started or passed",
            )

        result = db.execute(
            update(Event)
            .where(Event.id == event_id, Event.seats_available >= payload.tickets)
            .values(seats_available=Event.seats_available - payload.tickets)
        )
        if result.rowcount == 0:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Not enough seats available to hold",
            )

        now = datetime.now(timezone.utc)
        hold = SeatHold(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            created_at=now,
            expires_at=now + timedelta(minutes=payload.ttl_minutes),
            status="active",
        )
        db.add(hold)
        db.commit()
        db.refresh(hold)
        return hold


@router.post("/api/holds/{hold_id}/confirm", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def confirm_seat_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    with _booking_lock:
        hold = db.query(SeatHold).filter(SeatHold.id == hold_id).first()
        if not hold:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seat hold not found")

        if hold.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your seat hold")

        _release_expired_holds(db, event_id=hold.event_id)
        db.refresh(hold)

        if hold.status != "active":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot confirm hold with status '{hold.status}'",
            )

        event = db.query(Event).filter(Event.id == hold.event_id).first()
        hold.status = "confirmed"
        booking = Booking(
            user_id=current_user.id,
            event_id=event.id,
            tickets=hold.tickets,
            total_price=round(event.ticket_price * hold.tickets, 2),
            booked_at=datetime.now(timezone.utc),
            status="confirmed",
        )
        db.add(booking)
        _record_audit(
            db,
            action="BOOKING_CONFIRMED",
            details=f"Confirmed hold #{hold.id} into booking for {hold.tickets} ticket(s)",
            actor_user_id=current_user.id,
            event_id=event.id,
        )
        db.commit()
        db.refresh(booking)
        return booking


@router.post("/api/events/{event_id}/waitlist", response_model=WaitlistResponse, status_code=status.HTTP_201_CREATED)
def join_event_waitlist(
    event_id: int,
    payload: WaitlistCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    with _booking_lock:
        _release_expired_holds(db, event_id=event_id)
        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        entry = WaitlistEntry(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            created_at=datetime.now(timezone.utc),
            status="waiting",
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry


@router.post("/api/events/{event_id}/add-seats", response_model=EventResponse)
def add_event_seats(
    event_id: int,
    payload: AddSeatsRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    with _booking_lock:
        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        event.seats_available += payload.seats
        event.initial_seats = (event.initial_seats or event.seats_available) + payload.seats
        _record_audit(
            db,
            action="SEATS_ADDED",
            details=f"Admin added {payload.seats} seats",
            actor_user_id=admin_user.id,
            event_id=event.id,
        )
        _promote_waitlist(db, event)
        db.commit()
        db.refresh(event)
        return event


@router.get("/api/bookings/me", response_model=List[BookingResponse])
def get_my_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(Booking)
        .options(joinedload(Booking.event))
        .filter(Booking.user_id == current_user.id)
        .order_by(Booking.booked_at.desc())
        .all()
    )


@router.post("/api/bookings/{booking_id}/cancel", response_model=BookingResponse)
def cancel_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    with _booking_lock:
        booking = (
            db.query(Booking)
            .options(joinedload(Booking.event))
            .filter(Booking.id == booking_id)
            .first()
        )
        if not booking:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found")

        if booking.user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only cancel your own bookings",
            )

        if booking.status == "cancelled":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Booking is already cancelled",
            )

        if booking.event and _to_utc(booking.event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot cancel a booking after the event has started",
            )

        booking.status = "cancelled"
        db.execute(
            update(Event)
            .where(Event.id == booking.event_id)
            .values(seats_available=Event.seats_available + booking.tickets)
        )
        _record_audit(
            db,
            action="BOOKING_CANCELLED",
            details=f"Cancelled booking #{booking.id} and restored {booking.tickets} seat(s)",
            actor_user_id=current_user.id,
            event_id=booking.event_id,
        )
        db.flush()

        event = db.query(Event).filter(Event.id == booking.event_id).first()
        if event:
            _promote_waitlist(db, event)

        db.commit()
        db.refresh(booking)
        return booking


@router.get("/api/admin/audit-logs", response_model=List[AuditLogResponse])
def list_audit_logs(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    return db.query(AuditLog).order_by(AuditLog.id.desc()).all()


@router.post("/api/holds/{hold_id}/release", response_model=SeatHoldResponse)
def release_seat_hold(
    hold_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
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
            _record_audit(
                db,
                action="HOLD_RELEASED",
                details=f"Released hold #{hold.id} and refilled {hold.tickets} seat(s)",
                actor_user_id=current_user.id,
                event_id=hold.event_id,
            )
            db.flush()
            event = db.query(Event).filter(Event.id == hold.event_id).first()
            if event:
                _promote_waitlist(db, event)
            db.commit()
            db.refresh(hold)

        return hold


@router.get("/api/wishlist")
def get_my_wishlist(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    items = db.query(WishlistItem).filter(WishlistItem.user_id == current_user.id).all()
    return {"event_ids": [i.event_id for i in items]}


@router.post("/api/wishlist/{event_id}")
def toggle_wishlist_item(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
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
            event_rev.setdefault(ev.id, {"event_id": ev.id, "name": ev.name, "city": ev.city, "revenue": 0.0, "tickets_sold": 0, "seats_left": ev.seats_available})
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
