from sqlalchemy import Column, DateTime, Float, Integer, String
from app.database import Base


class Event(Base):
    __tablename__ = "events"

    id = Column(Integer, primary_key=True, index=True)
    event_code = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, index=True, nullable=False)
    venue = Column(String, index=True, nullable=False)
    category = Column(String, index=True, nullable=False)
    date_time = Column(DateTime(timezone=True), nullable=False)
    ticket_price = Column(Float, nullable=False)
    seats_available = Column(Integer, nullable=False)
