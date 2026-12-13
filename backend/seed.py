import os
from datetime import datetime, timedelta, timezone
from app.database import Base, SessionLocal, engine
from app.models.event import Event
from app.models.user import User
from app.services.security import hash_password

Base.metadata.create_all(bind=engine)


def seed_data():
    db = SessionLocal()
    try:
        # 1. Seed Users
        users = [
            {
                "name": "Yash Patil",
                "email": "user@eventic.com",
                "hashed_password": hash_password("User123!"),
                "role": "user",
            },
        ]
        # The single admin comes from environment variables, never from the code.
        admin_email = os.getenv("ADMIN_EMAIL", "").strip().lower()
        admin_password = os.getenv("ADMIN_PASSWORD", "")
        if admin_email and len(admin_password) >= 12:
            admin = db.query(User).filter(User.email == admin_email).first()
            if not admin:
                admin = User(name="Eventic Admin", email=admin_email)
                db.add(admin)
            admin.role = "admin"
            admin.hashed_password = hash_password(admin_password)
        else:
            print("Admin not created: set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters).")

        for u in users:
            if not db.query(User).filter(User.email == u["email"]).first():
                db.add(User(**u))

        # 2. Seed Upcoming Events
        now = datetime.now(timezone.utc)
        events = [
            {
                "event_code": "EVT-CON-001",
                "name": "Arijit Singh Live in Concert",
                "venue": "DY Patil Stadium, Mumbai",
                "category": "concert",
                "date_time": now + timedelta(days=7, hours=19),
                "ticket_price": 149.0,
                "seats_available": 120,
            },
            {
                "event_code": "EVT-TEC-002",
                "name": "AI & Cloud Builders Summit 2026",
                "venue": "BIEC Convention Center, Bengaluru",
                "category": "conference",
                "date_time": now + timedelta(days=12, hours=10),
                "ticket_price": 89.0,
                "seats_available": 85,
            },
            {
                "event_code": "EVT-SPO-003",
                "name": "Premier T20 Night Clash",
                "venue": "Wankhede Stadium, Mumbai",
                "category": "sports",
                "date_time": now + timedelta(days=15, hours=19),
                "ticket_price": 110.0,
                "seats_available": 45,
            },
            {
                "event_code": "EVT-THE-004",
                "name": "The Phantom of the Opera",
                "venue": "NCPA Jamshed Bhabha Theatre, Mumbai",
                "category": "theatre",
                "date_time": now + timedelta(days=20, hours=18),
                "ticket_price": 75.0,
                "seats_available": 60,
            },
            {
                "event_code": "EVT-CON-005",
                "name": "Indie Acoustic Sunset Sessions",
                "venue": "Phoenix Marketcity Courtyard, Pune",
                "category": "concert",
                "date_time": now + timedelta(days=4, hours=17),
                "ticket_price": 35.0,
                "seats_available": 15,
            },
            {
                "event_code": "EVT-TEC-006",
                "name": "Full-Stack TDD & Craftsmanship Workshop",
                "venue": "Hyderabad HITEC Hub",
                "category": "conference",
                "date_time": now + timedelta(days=25, hours=9),
                "ticket_price": 49.0,
                "seats_available": 30,
            },
        ]
        for e in events:
            if not db.query(Event).filter(Event.event_code == e["event_code"]).first():
                city = next((c for c in ("Mumbai", "Bengaluru", "Hyderabad") if c in e["venue"]), "Pune")
                db.add(Event(**e, city=city))

        db.commit()
        print("Database seeded successfully!")
        print("User  Login: user@eventic.com  / User123!")
    finally:
        db.close()


if __name__ == "__main__":
    seed_data()
