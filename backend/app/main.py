from fastapi import FastAPI
from app.database import Base, engine
from app.models import event, user  # noqa: F401
from app.routers import auth, events

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Eventic Ticket Booking API", version="1.0.0")
app.include_router(auth.router)
app.include_router(events.router)


@app.get("/health")
def health_check():
    return {"status": "ok"}
