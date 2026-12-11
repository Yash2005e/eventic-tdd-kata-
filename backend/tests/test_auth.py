import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.main import app

TEST_DATABASE_URL = "sqlite:///./test_eventic.db"
engine = create_engine(TEST_DATABASE_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(autouse=True)
def setup_db():
    Base.metadata.create_all(bind=engine)
    app.dependency_overrides[get_db] = override_get_db
    yield
    Base.metadata.drop_all(bind=engine)
    if os.path.exists("./test_eventic.db"):
        os.remove("./test_eventic.db")


client = TestClient(app)


def test_register_user_success():
    response = client.post(
        "/api/auth/register",
        json={
            "name": "Yash Patil",
            "email": "yash@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == "yash@example.com"
    assert data["name"] == "Yash Patil"
    assert data["role"] == "user"
    assert "password" not in data


def test_register_duplicate_email_fails():
    payload = {
        "name": "Yash Patil",
        "email": "yash@example.com",
        "password": "StrongPassword123!",
    }
    first = client.post("/api/auth/register", json=payload)
    assert first.status_code == 201

    duplicate = client.post("/api/auth/register", json=payload)
    assert duplicate.status_code == 400


def test_login_returns_jwt_token():
    client.post(
        "/api/auth/register",
        json={
            "name": "Yash Patil",
            "email": "yash@example.com",
            "password": "StrongPassword123!",
        },
    )
    response = client.post(
        "/api/auth/login",
        json={
            "email": "yash@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"


def test_login_invalid_credentials_fails():
    response = client.post(
        "/api/auth/login",
        json={
            "email": "nobody@example.com",
            "password": "WrongPassword!",
        },
    )
    assert response.status_code == 401