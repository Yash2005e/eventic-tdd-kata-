def test_register_user_success(client):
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


def test_register_duplicate_email_fails(client):
    payload = {
        "name": "Yash Patil",
        "email": "yash@example.com",
        "password": "StrongPassword123!",
    }
    first = client.post("/api/auth/register", json=payload)
    assert first.status_code == 201

    duplicate = client.post("/api/auth/register", json=payload)
    assert duplicate.status_code == 400


def test_login_returns_jwt_token(client):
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


def test_login_invalid_credentials_fails(client):
    response = client.post(
        "/api/auth/login",
        json={
            "email": "nobody@example.com",
            "password": "WrongPassword!",
        },
    )
    assert response.status_code == 401


def test_register_rejects_password_shorter_than_8(client):
    body = {"name": "Om", "email": "om@example.com", "password": "1234567"}
    assert client.post("/api/auth/register", json=body).status_code == 422
    body["password"] = "12345678"
    assert client.post("/api/auth/register", json=body).status_code == 201