from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.event import Event
from app.models.user import User
from app.schemas.event import EventCreate, EventResponse, EventUpdate
from app.services.auth_deps import get_current_user, require_admin

router = APIRouter(prefix="/api/events", tags=["Events"])


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _infer_city(venue: str, explicit_city: Optional[str]) -> str:
    if explicit_city and explicit_city.strip():
        return explicit_city.strip()
    parts = [p.strip() for p in venue.split(",") if p.strip()]
    return parts[-1] if parts else "Pune"


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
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
        date_time=_to_utc(payload.date_time),
        ticket_price=payload.ticket_price,
        seats_available=payload.seats_available,
        initial_seats=payload.seats_available,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.get("", response_model=List[EventResponse])
def list_upcoming_events(
    city: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    events = db.query(Event).order_by(Event.date_time.asc()).all()
    upcoming = [ev for ev in events if _to_utc(ev.date_time) > now]
    if city:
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
    events = db.query(Event).order_by(Event.date_time.asc()).all()
    results = []

    start_utc = _to_utc(start_date) if start_date else None
    end_utc = _to_utc(end_date) if end_date else None

    for ev in events:
        ev_dt = _to_utc(ev.date_time)
        if name and name.lower() not in ev.name.lower():
            continue
        if venue and venue.lower() not in ev.venue.lower():
            continue
        if city and city.lower() not in (ev.city or "").lower():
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
    _: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    updates = payload.model_dump(exclude_unset=True)
    if "date_time" in updates and updates["date_time"] is not None:
        updates["date_time"] = _to_utc(updates["date_time"])

    for field, value in updates.items():
        setattr(event, field, value)

    db.commit()
    db.refresh(event)
    return event


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(
    event_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    db.delete(event)
    db.commit()
    return None
