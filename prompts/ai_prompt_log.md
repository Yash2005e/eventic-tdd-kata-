# Tool = Gemini
  Complete Chat Link : https://share.gemini.google/ExccHFYEx3CP

# AI Prompt Log — Eventic TDD Kata

## 1. Architecture & Monorepo Setup
- **Prompt:** Scaffold a full-stack Event Ticket Booking platform (`backend/` with FastAPI + SQLAlchemy + Pytest, `frontend/` with React + Vite + Tailwind CSS) following strict Test-Driven Development (Red-Green-Refactor) with co-authored Git commits.
- **Outcome:** Initialized monorepo layout, `.gitignore`, and Python/React dependencies.

## 2. Stage 1 & 2 — Authentication (RED -> GREEN)
- **Prompt:** Write failing Pytest tests first for user registration (`POST /api/auth/register`), duplicate email rejection, and JWT login (`POST /api/auth/login`), then implement the minimal SQLAlchemy `User` model, `bcrypt` hashing, and JWT token endpoints.
- **Outcome:** Committed RED tests (`6e4a4ee`), implemented auth endpoints, resolved Windows SQLite teardown file locks with `engine.dispose()`, and committed GREEN (`8ed3d79`).

## 3. Stage 3 — Events CRUD, Role Guards & Search (RED -> GREEN)
- **Prompt:** Write failing tests for admin-only event creation/update/delete, unique `event_code` enforcement, upcoming-events filtering, and multi-parameter search (`name`, `venue`, `category`, price/date ranges), then implement the endpoints.
- **Outcome:** Committed RED tests (`8b36938`) and GREEN implementation (`8dd71eb`).

## 4. Stage 4 — Concurrency-Safe Bookings & Cancellations (RED -> GREEN)
- **Prompt:** Write failing tests for ticket booking, price snapshots, admin seat top-ups, booking cancellations, and a 10-thread concurrency stress test against 3 available seats, then implement atomic SQL updates and locking.
- **Outcome:** Committed RED tests (`41f51c7`) and GREEN implementation (`bd84f01`) with 17/17 tests passing and 91% coverage.

## 5. Stage 5 & 6 — Database Seed Script, React UI & Documentation
- **Prompt:** Create an idempotent `seed.py` script with pre-seeded admin/user credentials and upcoming events, a responsive React + Tailwind CSS frontend, and comprehensive `README.md` documentation.
- **Outcome:** Committed seed script (`67684c9`), frontend UI + README (`3479418`), pushed to GitHub, and generated `eventic-tdd-kata.bundle`.
