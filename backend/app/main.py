import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text
from app.database import Base, engine
from app.models import audit_log, booking, event, hold_waitlist, idempotency, user, wishlist  # noqa: F401
from app.routers import auth, bookings, events

Base.metadata.create_all(bind=engine)


def _ensure_columns():
    """Safely add any new columns and backfill renamed columns on existing DBs."""
    inspector = inspect(engine)
    migrations = {
        "users": {
            "age": "INTEGER",
            "contact_no": "VARCHAR",
            "location": "VARCHAR DEFAULT 'Pune'",
            "interests": "VARCHAR DEFAULT ''",
        },
        "events": {
            "city": "VARCHAR DEFAULT 'Pune'",
            "image_url": "VARCHAR",
            "description": "VARCHAR",
            "initial_seats": "INTEGER",
            "created_by_user_id": "INTEGER",
            "created_at": "DATETIME",
        },
        "idempotency_records": {
            "payload_hash": "VARCHAR",
        },
    }
    with engine.begin() as conn:
        for table_name, cols in migrations.items():
            if not inspector.has_table(table_name):
                continue
            existing = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_type in cols.items():
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))

        if inspector.has_table("idempotency_records"):
            idem_cols = {c["name"] for c in inspector.get_columns("idempotency_records")}
            if "payload_hash" in idem_cols and "request_hash" in idem_cols:
                conn.execute(
                    text(
                        "UPDATE idempotency_records "
                        "SET payload_hash = request_hash "
                        "WHERE payload_hash IS NULL AND request_hash IS NOT NULL"
                    )
                )


_ensure_columns()

# Vercel never runs seed.py itself, so create the admin and sample events on startup.
if os.getenv("VERCEL"):
    from sqlalchemy.exc import IntegrityError
    from seed import seed_data

    try:
        seed_data()
    except IntegrityError:
        pass  # another instance seeded at the same moment

app = FastAPI(title="Eventic Ticket Booking API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def never_cache(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def deployment_check():
    return {
        "persistent_database": bool(os.getenv("DATABASE_URL")),
        "stable_secret": bool(os.getenv("EVENTIC_SECRET_KEY") or os.getenv("JWT_SECRET_KEY")),
    }


app.include_router(auth.router)
app.include_router(events.router)
app.include_router(bookings.router)


@app.get("/health")
def health_check():
    return {"status": "ok"}