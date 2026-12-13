from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class EventCreate(BaseModel):
    event_code: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    venue: str = Field(..., min_length=1, max_length=200)
    city: Optional[str] = Field(default="Pune", max_length=100)
    category: str = Field(..., min_length=1, max_length=100)
    date_time: datetime
    ticket_price: float = Field(..., gt=0)
    seats_available: int = Field(..., ge=0)
    image_url: Optional[str] = Field(default=None)
    description: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("event_code", "name", "venue", "category")
    @classmethod
    def non_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Field must not be blank")
        return v.strip()


class EventUpdate(BaseModel):
    event_code: Optional[str] = Field(default=None, min_length=1, max_length=64)
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    venue: Optional[str] = Field(default=None, min_length=1, max_length=200)
    city: Optional[str] = Field(default=None, min_length=1, max_length=100)
    category: Optional[str] = Field(default=None, min_length=1, max_length=100)
    date_time: Optional[datetime] = None
    ticket_price: Optional[float] = Field(default=None, gt=0)
    seats_available: Optional[int] = Field(default=None, ge=0)
    image_url: Optional[str] = None
    description: Optional[str] = Field(default=None, max_length=2000)

    @model_validator(mode="before")
    @classmethod
    def reject_nulls(cls, data):
        if isinstance(data, dict):
            nulls = [k for k, v in data.items() if v is None and k != "image_url"]
            if nulls:
                raise ValueError(f"Fields cannot be null: {', '.join(nulls)}")
        return data

    @field_validator("event_code", "name", "venue", "category")
    @classmethod
    def non_blank_if_provided(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            raise ValueError("Field must not be null or blank")
        return v.strip() if v is not None else None


class EventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_code: str
    name: str
    venue: str
    city: Optional[str] = "Pune"
    category: str
    date_time: datetime
    ticket_price: float
    seats_available: int
    initial_seats: Optional[int] = None
    image_url: Optional[str] = None
    description: Optional[str] = Field(default=None, max_length=2000)
    created_by_user_id: Optional[int] = None

    @field_validator("date_time", mode="after")
    @classmethod
    def ensure_utc(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            return v.replace(tzinfo=timezone.utc)
        return v.astimezone(timezone.utc)


class AddSeatsRequest(BaseModel):
    seats: Optional[int] = Field(default=None, gt=0)
    additional_seats: Optional[int] = Field(default=None, gt=0)

    @property
    def resolved_seats(self) -> int:
        val = self.seats if self.seats is not None else self.additional_seats
        if val is None or val <= 0:
            raise ValueError("seats must be a positive integer")
        return val