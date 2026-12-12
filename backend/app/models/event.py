from sqlalchemy import Column, DateTime, Float, Integer, String
from app.database import Base


class Event(Base):
    __tablename__ = "events"

    id = Column(Integer, primary_key=True, index=True)
    event_code = Column(String, unique=True, nullable=False, index=True)
    name = Column(String, nullable=False, index=True)
    venue = Column(String, nullable=False, index=True)
    city = Column(String, default="Pune", nullable=False, index=True)
    category = Column(String, nullable=False, index=True)
    image_url = Column(String, nullable=True)
    date_time = Column(DateTime(timezone=True), nullable=False, index=True)
    ticket_price = Column(Float, nullable=False)
    seats_available = Column(Integer, nullable=False)
    initial_seats = Column(Integer, nullable=True)
