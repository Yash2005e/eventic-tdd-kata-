import os
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

default_sqlite = "sqlite:////tmp/eventic.db" if os.getenv("VERCEL") else "sqlite:///./eventic.db"
DATABASE_URL = os.getenv("DATABASE_URL") or default_sqlite

# Hosted providers often give postgres:// URLs, which SQLAlchemy does not accept.
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()