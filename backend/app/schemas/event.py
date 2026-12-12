from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class EventCreate(BaseModel):
    event_code: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=150)
    venue: str = Field(..., min_length=2, max_length=150)
    city: Optional[str] = Field(default="Pune", max_length=80)
    category: str = Field(..., min_length=2, max_length=60)
    image_url: Optional[str] = None
    date_time: datetime
    ticket_price: float = Field(..., ge=0)
    seats_available: int = Field(..., ge=0)


class EventUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    venue: Optional[str] = Field(default=None, min_length=2, max_length=150)
    city: Optional[str] = Field(default=None, max_length=80)
    category: Optional[str] = Field(default=None, min_length=2, max_length=60)
    image_url: Optional[str] = None
    date_time: Optional[datetime] = None
    ticket_price: Optional[float] = Field(default=None, ge=0)
    seats_available: Optional[int] = Field(default=None, ge=0)


class EventResponse(BaseModel):
    id: int
    event_code: str
    name: str
    venue: str
    city: str
    category: str
    image_url: Optional[str] = None
    date_time: datetime
    ticket_price: float
    seats_available: int
    initial_seats: Optional[int] = None

    model_config = {"from_attributes": True}
