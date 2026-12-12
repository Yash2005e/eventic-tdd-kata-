from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.user import User
from app.models.wishlist import WishlistItem
from app.schemas.event import EventCreate, EventResponse, EventUpdate
from app.services.auth_deps import get_current_user, require_admin
from app.services.booking_service import promote_waitlist, record_audit, to_utc

router = APIRouter(prefix="/api/events", tags=["Events"])


class AddSeatsPayload(BaseModel):
    seats: int = Field(..., ge=1, le=500)


def _infer_city(venue: str, explicit_city: Optional[str]) -> str:
    """Infer city from explicit input or trailing comma segment of venue."""
    if explicit_city and explicit_city.strip():
        return explicit_city.strip()
    parts = [p.strip() for p in venue.split(",") if p.strip()]
    return parts[-1] if parts else "Pune"


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Create a new event (admin only)."""
    existing = db.query(Event).filter(Event.event_code == payload.event_code).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Event code already exists",
        )

    event = Event(
        event_code=payload.event_code,
        name=payload.name,
        venue=payload.venue,
        city=_infer_city(payload.venue, payload.city),
        category=payload.category,
        image_url=payload.image_url,
        date_time=to_utc(payload.date_time),
        ticket_price=payload.ticket_price,
        seats_available=payload.seats_available,
        initial_seats=payload.seats_available,
    )
    db.add(event)
    db.flush()
    record_audit(
        db,
        action="EVENT_CREATED",
        details=f"Created event {event.event_code} ({event.name})",
        actor_user_id=current_user.id,
        event_id=event.id,
    )
    db.commit()
    db.refresh(event)
    return event


@router.get("", response_model=List[EventResponse])
def list_upcoming_events(
    city: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """List upcoming events in UTC order, optionally filtered by city."""
    now = datetime.now(timezone.utc)
    events = db.query(Event).order_by(Event.date_time.asc()).all()
    upcoming = [ev for ev in events if to_utc(ev.date_time) > now]
    if city and city.lower() != "all cities":
        upcoming = [ev for ev in upcoming if city.lower() in (ev.city or "").lower()]
    return upcoming


@router.get("/search", response_model=List[EventResponse])
def search_events(
    name: Optional[str] = Query(default=None),
    venue: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
    min_price: Optional[float] = Query(default=None),
    max_price: Optional[float] = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Search upcoming events across name, venue, city, category, date range, and price."""
    now = datetime.now(timezone.utc)
    events = db.query(Event).order_by(Event.date_time.asc()).all()
    results = []

    start_utc = to_utc(start_date) if start_date else None
    end_utc = to_utc(end_date) if end_date else None

    for ev in events:
        ev_dt = to_utc(ev.date_time)
        if ev_dt <= now:
            continue
        if name and name.lower() not in ev.name.lower():
            continue
        if venue and venue.lower() not in ev.venue.lower():
            continue
        if city and city.lower() != "all cities" and city.lower() not in (ev.city or "").lower():
            continue
        if category and category.lower() != ev.category.lower():
            continue
        if start_utc and ev_dt < start_utc:
            continue
        if end_utc and ev_dt > end_utc:
            continue
        if min_price is not None and ev.ticket_price < min_price:
            continue
        if max_price is not None and ev.ticket_price > max_price:
            continue
        results.append(ev)

    return results


@router.put("/{event_id}", response_model=EventResponse)
def update_event(
    event_id: int,
    payload: EventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Update an existing event safely without allowing null required fields (admin only)."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    raw_updates = payload.model_dump(exclude_unset=True)
    for required_non_null in ("name", "venue", "category"):
        if required_non_null in raw_updates and not raw_updates[required_non_null]:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Field '{required_non_null}' cannot be null or empty",
            )

    if "date_time" in raw_updates and raw_updates["date_time"] is not None:
        raw_updates["date_time"] = to_utc(raw_updates["date_time"])

    for field, value in raw_updates.items():
        if value is not None:
            setattr(event, field, value)

    record_audit(
        db,
        action="EVENT_UPDATED",
        details=f"Updated event {event.event_code}",
        actor_user_id=current_user.id,
        event_id=event.id,
    )
    db.commit()
    db.refresh(event)
    return event


@router.post("/{event_id}/add-seats", response_model=EventResponse)
def add_event_seats(
    event_id: int,
    payload: AddSeatsPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Add seats to an event and auto-promote eligible FIFO waitlist entries if upcoming."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    event.seats_available += payload.seats
    event.initial_seats = max(event.initial_seats or event.seats_available, event.seats_available)
    record_audit(
        db,
        action="SEATS_ADDED",
        details=f"Added {payload.seats} seat(s) to {event.event_code}",
        actor_user_id=current_user.id,
        event_id=event.id,
    )
    db.flush()
    promote_waitlist(db, event)
    db.commit()
    db.refresh(event)
    return event


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(
    event_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Delete an event only when no active confirmed bookings exist for it."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    active_bookings = (
        db.query(Booking)
        .filter(Booking.event_id == event_id, Booking.status == "confirmed")
        .count()
    )
    if active_bookings > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete an event that has active confirmed bookings",
        )

    db.query(SeatHold).filter(SeatHold.event_id == event_id).delete()
    db.query(WaitlistEntry).filter(WaitlistEntry.event_id == event_id).delete()
    db.query(WishlistItem).filter(WishlistItem.event_id == event_id).delete()
    db.delete(event)
    db.commit()
    return None