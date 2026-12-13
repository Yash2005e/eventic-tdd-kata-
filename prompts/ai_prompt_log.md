# Tool = Gemini
  Complete Chat Link : https://share.gemini.google/ExccHFYEx3CP

Gemini is primarily used for, 

Primary Usage:
Database Migration & Backend Stability: Diagnosed `sqlite3.OperationalError: no such column: events.created_at` during `POST /api/events` and added `"created_at": "DATETIME"` to `_ensure_columns()` in `backend/app/main.py`. Provided commands to run backend `pytest`, frontend `npm test` and `npm run build`, commit updates, push to GitHub, and create/verify `eventic-tdd-kata.bundle`.
Git History, Identity & Metadata Cleanup: Helped set Git author and committer identity to `Yash Patil <yashpatil030305@gmail.com>` across commits to replace `@example.com` placeholder emails. Provided `git filter-branch` commands to append `Co-authored-by: Gemini <gemini@users.noreply.github.com>` to target commits (`8c30671` and `f6eb330`), handle unstaged working changes first, force-push `origin main`, and rebuild the bundle.
Security & Environment Configuration: Guided replacing the hardcoded `SECRET_KEY` in `backend/app/services/security.py` with environment variable lookup (`EVENTIC_SECRET_KEY` / `JWT_SECRET_KEY` with a fallback) and caught a bug where the old secret literal was passed to `os.getenv(...)` instead of the environment variable name. Covered removing `database.py.py` from the repository.
TDD Guard, Null & Delete Tests + Test Fixes: Created tests in `test_guards_and_rules.py` covering post-start booking cancellation rejection, cross-user cancellation authorization (`403`), and post-start seat hold confirmation rejection. Created regression tests in `test_null_and_delete_regressions.py` for `null` event payload fields (`422`) and admin-only event deletion (`DELETE /api/events/{event_id}` returning `204` with `403` for non-admins). Updated the new tests to use `admin_headers` and `user_headers` fixtures from `conftest.py` and pass `headers=admin_headers` on the post-delete `GET` check, bringing the backend suite to `31/31` passing alongside passing frontend Vitest tests.
Frontend Refactoring Guidance: Outlined splitting `App.jsx` into focused components (`LoginView`, `EventListView`, `BookingModalOrPanel`, and `AdminConsoleView`) for final submission readiness.


# Tool = Claude
  Complete Chat Link : https://claude.ai/share/ec2130c0-4677-45f5-a88c-3abbaaa63b08

Claude is primarily used for overall project quality verification and final minor modifications.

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
