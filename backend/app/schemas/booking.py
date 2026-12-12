from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class BookingCreate(BaseModel):
    tickets: int = Field(..., ge=1)


class BookingResponse(BaseModel):
    id: int
    user_id: int
    event_id: int
    tickets: int
    total_price: float
    status: str
    booked_at: datetime

    model_config = {"from_attributes": True}


class SeatHoldCreate(BaseModel):
    tickets: int = Field(..., ge=1, le=10)
    ttl_minutes: int = Field(default=5, ge=1, le=15)


class SeatHoldResponse(BaseModel):
    id: int
    user_id: int
    event_id: int
    tickets: int
    expires_at: datetime
    status: str
    created_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class WaitlistCreate(BaseModel):
    tickets: int = Field(..., ge=1)


class WaitlistResponse(BaseModel):
    id: int
    user_id: int
    event_id: int
    tickets: int
    status: str
    created_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class AuditLogResponse(BaseModel):
    id: int
    action: str
    details: str
    actor_user_id: Optional[int] = None
    event_id: Optional[int] = None
    created_at: datetime

    model_config = {"from_attributes": True}