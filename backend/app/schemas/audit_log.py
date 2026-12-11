from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class AuditLogResponse(BaseModel):
    id: int
    action: str
    actor_user_id: Optional[int]
    event_id: Optional[int]
    details: str
    created_at: datetime

    model_config = {"from_attributes": True}
