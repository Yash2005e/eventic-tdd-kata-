from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import Table, MetaData, Column, Integer, insert, delete, select
from sqlalchemy.orm import Session

from app.database import Base, engine, get_db
from app.models import wishlist as wishlist_model
from app.models.booking import Booking
from app.models.user import User
from app.schemas.user import TokenResponse, UserCreate, UserLogin, UserResponse
from app.services.auth_deps import get_current_user, require_admin
from app.services.security import create_access_token, hash_password, verify_password

router = APIRouter(tags=["Authentication & Users"])


def _get_wishlist_table() -> Table:
    """Resolve the wishlist table across any model class naming."""
    for attr in dir(wishlist_model):
        obj = getattr(wishlist_model, attr)
        if hasattr(obj, "__table__"):
            return obj.__table__
    metadata = MetaData()
    return Table(
        "wishlist_items",
        metadata,
        Column("id", Integer, primary_key=True, autoincrement=True),
        Column("user_id", Integer, nullable=False, index=True),
        Column("event_id", Integer, nullable=False, index=True),
    )


def _get_user_wishlist_ids(db: Session, user_id: int) -> list[int]:
    tbl = _get_wishlist_table()
    Base.metadata.create_all(bind=engine)
    rows = db.execute(
        select(tbl.c.event_id).where(tbl.c.user_id == user_id)
    ).all()
    return [int(r[0]) for r in rows]


class UserProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    age: Optional[int] = Field(default=None, ge=10, le=120)
    contact_no: Optional[str] = Field(default=None, max_length=30)
    location: Optional[str] = Field(default=None, max_length=80)
    interests: Optional[str] = Field(default=None, max_length=250)


@router.post("/api/auth/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_user(payload: UserCreate, db: Session = Depends(get_db)):
    """Register a standard user account with a hashed password."""
    existing = db.query(User).filter(User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email is already registered",
        )

    user = User(
        name=payload.name,
        email=payload.email.lower(),
        hashed_password=hash_password(payload.password),
        role="user",
        location="Pune",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/api/auth/login", response_model=TokenResponse)
def login_user(payload: UserLogin, db: Session = Depends(get_db)):
    """Authenticate an existing user or admin using email and password."""
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token({"sub": str(user.id), "email": user.email, "role": user.role})
    return TokenResponse(access_token=token)


@router.get("/api/users/me")
def get_my_profile(current_user: User = Depends(get_current_user)):
    """Return the authenticated user's profile details."""
    return {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "role": current_user.role,
        "age": current_user.age,
        "contact_no": current_user.contact_no,
        "location": current_user.location or "Pune",
        "interests": current_user.interests or "",
    }


@router.put("/api/users/me")
def update_my_profile(
    payload: UserProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update allowed profile attributes for the authenticated user."""
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    return {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "role": current_user.role,
        "age": current_user.age,
        "contact_no": current_user.contact_no,
        "location": current_user.location or "Pune",
        "interests": current_user.interests or "",
    }


@router.get("/api/wishlist")
def get_my_wishlist(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return event IDs saved in the current user's wishlist."""
    return {"event_ids": _get_user_wishlist_ids(db, current_user.id)}


@router.post("/api/wishlist/{event_id}")
def toggle_my_wishlist(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Toggle an event in the current user's wishlist and return updated IDs."""
    tbl = _get_wishlist_table()
    Base.metadata.create_all(bind=engine)
    existing = db.execute(
        select(tbl.c.id).where(
            tbl.c.user_id == current_user.id,
            tbl.c.event_id == event_id,
        )
    ).first()

    if existing:
        db.execute(
            delete(tbl).where(
                tbl.c.user_id == current_user.id,
                tbl.c.event_id == event_id,
            )
        )
    else:
        db.execute(
            insert(tbl).values(
                user_id=current_user.id,
                event_id=event_id,
            )
        )
    db.commit()
    return {"event_ids": _get_user_wishlist_ids(db, current_user.id)}


@router.get("/api/admin/users")
def list_all_users_for_admin(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Return registered users and confirmed booking counts for admins."""
    users = db.query(User).order_by(User.id.asc()).all()
    results = []
    for u in users:
        bookings_count = (
            db.query(Booking)
            .filter(Booking.user_id == u.id, Booking.status == "confirmed")
            .count()
        )
        results.append(
            {
                "id": u.id,
                "name": u.name,
                "email": u.email,
                "role": u.role,
                "age": u.age,
                "contact_no": u.contact_no,
                "location": u.location or "Pune",
                "interests": u.interests or "",
                "bookings_count": bookings_count,
            }
        )
    return results