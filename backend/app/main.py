from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.database import Base, engine
from app.models import audit_log, booking, event, hold_waitlist, idempotency, otp, user, wishlist  # noqa: F401
from app.routers import auth, bookings, events

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Eventic Ticket Booking API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(events.router)
app.include_router(bookings.router)


@app.get("/health")
def health_check():
    return {"status": "ok"}
