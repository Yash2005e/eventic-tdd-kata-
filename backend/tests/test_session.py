from app.services.security import create_access_token


def test_token_cannot_open_another_account(client, db_session, user_headers):
    from app.models.user import User

    user = db_session.query(User).filter(User.email == "user@example.com").first()
    token = create_access_token({"sub": str(user.id), "email": "someone@else.com"})
    response = client.get("/api/users/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_api_responses_are_not_cached(client, user_headers):
    assert client.get("/api/users/me", headers=user_headers).headers["cache-control"] == "no-store"