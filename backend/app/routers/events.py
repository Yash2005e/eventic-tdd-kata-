from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status, Response
from sqlalchemy import asc, desc
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold_waitlist import SeatHold, WaitlistEntry
from app.models.user import User
from app.models.wishlist import WishlistItem
from app.routers.auth import get_current_user, require_admin
from app.schemas.event import AddSeatsRequest, EventCreate, EventResponse, EventUpdate
from app.services.booking_service import give_seats, promote_waitlist, record_audit, to_utc

router = APIRouter(prefix="/api/events", tags=["events"])


def _ensure_owner(event: Event, admin: User) -> None:
    if event.created_by_user_id not in (None, admin.id):
        raise HTTPException(status_code=403, detail="You can only manage your own events")


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    existing = db.query(Event).filter(Event.event_code == payload.event_code).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Event with event_code '{payload.event_code}' already exists",
        )

    event = Event(
        event_code=payload.event_code,
        name=payload.name,
        venue=payload.venue,
        city=payload.city or "Pune",
        category=payload.category,
        date_time=to_utc(payload.date_time),
        ticket_price=payload.ticket_price,
        seats_available=payload.seats_available,
        initial_seats=payload.seats_available,
        image_url=payload.image_url,
        description=payload.description,
        created_by_user_id=current_user.id,
    )
    db.add(event)
    db.flush()
    record_audit(
        db,
        actor=current_user,
        action="EVENT_CREATED",
        target_type="event",
        target_id=event.id,
        details=f"Created event {event.event_code} ({event.name}) with {event.seats_available} seats",
    )
    db.commit()
    db.refresh(event)
    return event


@router.get("", response_model=List[EventResponse])
def list_upcoming_events(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    query = db.query(Event)
    if current_user.role == "admin":
        rows = query.order_by(asc(Event.date_time)).all()
        return [ev for ev in rows if ev.created_by_user_id in (current_user.id, None)]
    rows = query.order_by(asc(Event.date_time)).all()
    return [ev for ev in rows if to_utc(ev.date_time) > now]


@router.get("/search", response_model=List[EventResponse])
def search_events(
    keyword: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    venue: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None, ge=0),
    max_price: Optional[float] = Query(default=None, ge=0),
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
    available_only: bool = Query(default=False),
    sort_by: str = Query(default="date_time"),
    sort_order: str = Query(default="asc"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    sort_column_map = {
        "date_time": Event.date_time,
        "ticket_price": Event.ticket_price,
        "seats_available": Event.seats_available,
        "name": Event.name,
    }
    col = sort_column_map.get(sort_by, Event.date_time)
    order_fn = desc if sort_order.lower() == "desc" else asc

    items = db.query(Event).order_by(order_fn(col)).all()
    filtered = []
    start_utc = to_utc(start_date) if start_date else None
    end_utc = to_utc(end_date) if end_date else None

    for ev in items:
        ev_dt = to_utc(ev.date_time)
        if current_user.role == "admin":
            if ev.created_by_user_id not in (current_user.id, None):
                continue
        else:
            if ev_dt <= now:
                continue

        if keyword and keyword.strip():
            kw = keyword.strip().lower()
            haystack = f"{ev.name} {ev.venue} {ev.city or ''} {ev.category} {ev.event_code}".lower()
            if kw not in haystack:
                continue
        if category and category.strip() and ev.category.lower() != category.strip().lower():
            continue
        if venue and venue.strip() and venue.strip().lower() not in ev.venue.lower():
            continue
        if city and city.strip() and city.strip().lower() not in (ev.city or "").lower():
            continue
        if min_price is not None and ev.ticket_price < min_price:
            continue
        if max_price is not None and ev.ticket_price > max_price:
            continue
        if start_utc is not None and ev_dt < start_utc:
            continue
        if end_utc is not None and ev_dt > end_utc:
            continue
        if available_only and ev.seats_available <= 0:
            continue
        filtered.append(ev)

    return filtered


@router.get("/{event_id}", response_model=EventResponse)
def get_event_by_id(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    return event


@router.put("/{event_id}", response_model=EventResponse)
def update_event(
    event_id: int,
    payload: EventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    _ensure_owner(event, current_user)

    updates = payload.model_dump(exclude_unset=True)
    if "event_code" in updates and updates["event_code"] != event.event_code:
        duplicate = (
            db.query(Event)
            .filter(Event.event_code == updates["event_code"], Event.id != event.id)
            .first()
        )
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Event with event_code '{updates['event_code']}' already exists",
            )

    if "date_time" in updates and updates["date_time"] is not None:
        updates["date_time"] = to_utc(updates["date_time"])

    for field, val in updates.items():
        setattr(event, field, val)

    record_audit(
        db,
        actor=current_user,
        action="EVENT_UPDATED",
        target_type="event",
        target_id=event.id,
        details=f"Updated event {event.event_code}: {', '.join(updates.keys())}",
    )
    db.commit()
    db.refresh(event)
    return event


@router.post("/{event_id}/add-seats", response_model=EventResponse)
def add_seats_to_event(
    event_id: int,
    payload: AddSeatsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    _ensure_owner(event, current_user)

    added = payload.resolved_seats
    give_seats(db, event, added)
    if event.initial_seats is None or event.seats_available > event.initial_seats:
        event.initial_seats = event.seats_available

    if to_utc(event.date_time) > datetime.now(timezone.utc):
        promote_waitlist(db, event)

    record_audit(
        db,
        actor=current_user,
        action="SEATS_ADDED",
        target_type="event",
        target_id=event.id,
        details=f"Added {added} seats to {event.event_code}",
    )
    db.commit()
    db.refresh(event)
    return event



@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    _ensure_owner(event, current_user)

    if db.query(Booking).filter(Booking.event_id == event.id).first():
        raise HTTPException(status_code=409, detail="Cannot delete an event that has bookings")
    for model in (SeatHold, WaitlistEntry, WishlistItem):
        db.query(model).filter(model.event_id == event.id).delete()

    record_audit(
        db,
        actor=current_user,
        action="EVENT_DELETED",
        target_type="event",
        target_id=event.id,
        details=f"Deleted event {event.event_code} ({event.name})",
    )
    db.delete(event)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)