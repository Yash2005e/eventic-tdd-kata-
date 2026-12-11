import threading
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import update
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models.booking import Booking
from app.models.event import Event
from app.models.idempotency import IdempotencyRecord
from app.models.user import User
from app.schemas.booking import AddSeatsRequest, BookingCreate, BookingResponse
from app.schemas.event import EventResponse
from app.services.auth_deps import get_current_user, require_admin

router = APIRouter(tags=["Bookings"])
_booking_lock = threading.Lock()


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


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
                existing_booking = (
                    db.query(Booking)
                    .options(joinedload(Booking.event))
                    .filter(Booking.id == existing_record.booking_id)
                    .first()
                )
                return existing_booking

        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        if _to_utc(event.date_time) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot book tickets for an event that has already started or passed",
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
                detail="Not enough seats available",
            )

        booking = Booking(
            user_id=current_user.id,
            event_id=event.id,
            tickets=payload.tickets,
            total_price=round(event.ticket_price * payload.tickets, 2),
            booked_at=datetime.now(timezone.utc),
            status="confirmed",
        )
        db.add(booking)
        db.flush()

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


@router.post("/api/events/{event_id}/add-seats", response_model=EventResponse)
def add_event_seats(
    event_id: int,
    payload: AddSeatsRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    with _booking_lock:
        event = db.query(Event).filter(Event.id == event_id).first()
        if not event:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

        event.seats_available += payload.seats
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
        db.commit()
        db.refresh(booking)
        return booking
