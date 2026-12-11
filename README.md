```markdown:Project Documentation:README.md
# Eventic — Event Ticket Booking System (TDD Kata)

A full-stack Event Ticket Booking platform built with **FastAPI**, **SQLAlchemy**, **React**, and **Tailwind CSS** using strict **Test-Driven Development (Red-Green-Refactor)** discipline.

---

## Features & Engineering Highlights

- **JWT Authentication & Role-Based Access Control (RBAC):**
  - Secure registration & login with `bcrypt` password hashing and Bearer JWT tokens.
  - Strict separation between `user` and `admin` privileges.
- **Event Management & Multi-Filter Search:**
  - Admin CRUD endpoints (`POST`, `PUT`, `DELETE`) with unique `event_code` validation.
  - Upcoming-events feed automatically filters out past events.
  - Flexible multi-parameter search (`name`, `venue`, `category`, `start_date`, `end_date`, `min_price`, `max_price`).
- **Concurrency-Safe Ticket Booking & Seat Inventory:**
  - Atomic conditional SQL updates + critical-section locking prevent overselling even under simultaneous multi-threaded booking bursts.
  - Price snapshots (`total_price`) preserve exact purchase amounts even if ticket prices change later.
  - Booking cancellations restore seats to inventory while preventing double-cancellations or post-event cancellations.
  - Admin seat top-ups (`POST /api/events/:id/add-seats`) dynamically replenish capacity.

---

## Quick Start

### 1. Backend Setup & Seed Data

```bash
cd backend
python -m venv .venv
# Windows Git Bash:
source .venv/Scripts/activate
# macOS/Linux:
# source .venv/bin/activate

python -m pip install -r requirements.txt
python seed.py
uvicorn app.main:app --reload
```

API runs at `http://localhost:8000` (Interactive Swagger Docs at `http://localhost:8000/docs`).

**Pre-seeded Demo Credentials:**
- **Admin:** `admin@eventic.com` / `Admin123!`
- **User:** `user@eventic.com` / `User123!`

### 2. Run Automated Test Suite & Coverage

```bash
cd backend
python -m pytest -v --cov=app --cov-report=term-missing
```

### 3. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

---

## My AI Usage

- **AI Assistant Used:** Gemini
- **How AI Was Used:**
  - Scaffolding the FastAPI + SQLAlchemy project architecture and React + Tailwind CSS user interface.
  - Designing comprehensive Pytest test suites following the Red-Green-Refactor workflow, including multi-threaded concurrency stress tests for seat reservations.
  - Troubleshooting Python 3.14 dependency wheel compatibility and Windows SQLite file-handle disposal in test teardown fixtures.
- **Reflection:** Writing failing tests before any endpoint implementation caught edge cases early (such as price-snapshot immutability, past-event booking blocks, and Windows SQLite connection pooling locks) and kept every module focused and verifiable.
```

---

### Final Verification & Submission Bundle Check

After saving `frontend/src/App.jsx` and `README.md`, run these final commands from `/d/eventic-tdd-kata-`:

```bash
cd /d/eventic-tdd-kata-

# 1. Commit the frontend and README
git add .
git commit -m "feat: add React Tailwind frontend UI and comprehensive README


Co-authored-by: Gemini <gemini@users.noreply.github.com>"

# 2. Verify test suite passes cleanly one final time
cd backend && python -m pytest -v --cov=app && cd ..

# 3. Inspect full TDD commit history (RED -> GREEN commits)
git log --oneline

# 4. Generate your submission git bundle (with full history!)
git bundle create eventic-tdd-kata.bundle --all
```

Once `git bundle create eventic-tdd-kata.bundle --all` completes (and you've pushed to GitHub if applicable), you are 100% ready to submit!
