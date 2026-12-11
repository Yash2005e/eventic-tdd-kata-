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


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    event_in: EventCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    existing = db.query(Event).filter(Event.event_code == event_in.event_code).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Event code '{event_in.event_code}' already exists",
        )
    new_event = Event(
        event_code=event_in.event_code,
        name=event_in.name,
        venue=event_in.venue,
        category=event_in.category,
        date_time=_to_utc(event_in.date_time),
        ticket_price=event_in.ticket_price,
        seats_available=event_in.seats_available,
    )
    db.add(new_event)
    db.commit()
    db.refresh(new_event)
    return new_event


@router.get("", response_model=List[EventResponse])
def list_upcoming_events(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    events = db.query(Event).order_by(Event.date_time.asc()).all()
    return [e for e in events if _to_utc(e.date_time) > now]


@router.get("/search", response_model=List[EventResponse])
def search_events(
    name: Optional[str] = Query(None),
    venue: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    start_date: Optional[datetime] = Query(None),
    end_date: Optional[datetime] = Query(None),
    min_price: Optional[float] = Query(None),
    max_price: Optional[float] = Query(None),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    query = db.query(Event)
    if name:
        query = query.filter(Event.name.ilike(f"%{name}%"))
    if venue:
        query = query.filter(Event.venue.ilike(f"%{venue}%"))
    if category:
        query = query.filter(Event.category.ilike(f"%{category}%"))
    if min_price is not None:
        query = query.filter(Event.ticket_price >= min_price)
    if max_price is not None:
        query = query.filter(Event.ticket_price <= max_price)

    results = query.order_by(Event.date_time.asc()).all()
    if start_date:
        start_utc = _to_utc(start_date)
        results = [e for e in results if _to_utc(e.date_time) >= start_utc]
    if end_date:
        end_utc = _to_utc(end_date)
        results = [e for e in results if _to_utc(e.date_time) <= end_utc]
    return results


@router.put("/{event_id}", response_model=EventResponse)
def update_event(
    event_id: int,
    event_in: EventUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    update_data = event_in.model_dump(exclude_unset=True)
    if "event_code" in update_data and update_data["event_code"] != event.event_code:
        dup = db.query(Event).filter(Event.event_code == update_data["event_code"]).first()
        if dup:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Event code '{update_data['event_code']}' already exists",
            )
    if "date_time" in update_data and update_data["date_time"] is not None:
        update_data["date_time"] = _to_utc(update_data["date_time"])

    for key, value in update_data.items():
        setattr(event, key, value)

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
