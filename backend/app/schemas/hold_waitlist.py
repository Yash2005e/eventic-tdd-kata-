from datetime import datetime
from pydantic import BaseModel, Field


class SeatHoldCreate(BaseModel):
    tickets: int = Field(..., ge=1)
    ttl_minutes: int = Field(default=10, ge=1, le=120)


class SeatHoldResponse(BaseModel):
    id: int
    user_id: int
    event_id: int
    tickets: int
    created_at: datetime
    expires_at: datetime
    status: str

    model_config = {"from_attributes": True}


class WaitlistCreate(BaseModel):
    tickets: int = Field(..., ge=1)


class WaitlistResponse(BaseModel):
    id: int
    user_id: int
    event_id: int
    tickets: int
    created_at: datetime
    status: str

    model_config = {"from_attributes": True}
