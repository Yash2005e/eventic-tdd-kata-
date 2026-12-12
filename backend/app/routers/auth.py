import random
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.booking import Booking
from app.models.otp import OtpCode
from app.models.user import User
from app.schemas.user import TokenResponse, UserCreate, UserLogin, UserResponse
from app.services.auth_deps import get_current_user, require_admin
from app.services.security import create_access_token, hash_password, verify_password

router = APIRouter(tags=["Authentication & Users"])


class OtpRequestPayload(BaseModel):
    identifier: str = Field(..., min_length=3)
    contact_no: Optional[str] = None


class OtpVerifyPayload(BaseModel):
    identifier: str = Field(..., min_length=3)
    otp: str = Field(..., min_length=4, max_length=8)


class UserProfileUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    age: Optional[int] = Field(default=None, ge=10, le=120)
    contact_no: Optional[str] = Field(default=None, max_length=30)
    location: Optional[str] = Field(default=None, max_length=80)
    interests: Optional[str] = Field(default=None, max_length=250)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.post("/api/auth/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_user(payload: UserCreate, db: Session = Depends(get_db)):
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
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token({"sub": str(user.id), "email": user.email, "role": user.role})
    return TokenResponse(access_token=token)


@router.post("/api/auth/otp/request")
def request_otp(payload: OtpRequestPayload, db: Session = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    code = f"{random.randint(100000, 999999)}"
    now = datetime.now(timezone.utc)

    otp_entry = OtpCode(
        identifier=ident,
        contact_no=payload.contact_no,
        code=code,
        expires_at=now + timedelta(minutes=5),
        used=False,
        created_at=now,
    )
    db.add(otp_entry)
    db.commit()

    return {
        "message": f"OTP sent to {ident}",
        "identifier": ident,
        "demo_otp": code,
        "expires_in_seconds": 300,
    }


@router.post("/api/auth/otp/verify", response_model=TokenResponse)
def verify_otp(payload: OtpVerifyPayload, db: Session = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    now = datetime.now(timezone.utc)

    record = (
        db.query(OtpCode)
        .filter(
            OtpCode.identifier == ident,
            OtpCode.code == payload.otp.strip(),
            OtpCode.used == False,  # noqa: E712
        )
        .order_by(OtpCode.id.desc())
        .first()
    )
    if not record or _to_utc(record.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired OTP code",
        )

    record.used = True

    email_addr = ident if "@" in ident else f"{ident}@eventic.local"
    user = db.query(User).filter(User.email == email_addr).first()
    if not user:
        display_name = email_addr.split("@")[0].replace(".", " ").title()
        user = User(
            name=display_name,
            email=email_addr,
            hashed_password=hash_password(f"otp-{random.randint(100000, 999999)}"),
            role="user",
            contact_no=record.contact_no or (ident if "@" not in ident else None),
            location="Pune",
        )
        db.add(user)
        db.flush()
    elif record.contact_no and not user.contact_no:
        user.contact_no = record.contact_no

    db.commit()
    db.refresh(user)

    token = create_access_token({"sub": str(user.id), "email": user.email, "role": user.role})
    return TokenResponse(access_token=token)


@router.get("/api/users/me")
def get_my_profile(current_user: User = Depends(get_current_user)):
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


@router.get("/api/admin/users")
def list_all_users_for_admin(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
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
