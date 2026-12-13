# 🎟️ Eventic: Event Ticket Booking System

A full-stack ticket booking app with role-based access, oversell-safe booking and an interactive 3D seat preview. Built for the Incubyte TDD kata.

**🔗 Live demo:** https://incubyte-eventic-tdd.vercel.app

![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-4169E1?logo=postgresql&logoColor=white)

## 📸 Screenshots

| Login and 3D preview | Event listing |
|---|---|
| ![Login page]("D:\Screenshot 2026-12-13 140248.png") | ![Event listing]("D:\Screenshot 2026-12-13 140738.png") |

| Event details | My bookings |
|---|---|
| ![Event Booking Payment Simulation]("D:\Screenshot 2026-12-13 140905.png") ("D:\Screenshot 2026-12-13 140849.png") | ![My bookings]("D:\Screenshot 2026-12-13 151729.png") |

| Admin console | Mobile view |
|---|---|
| ![Admin console]("D:\Screenshot 2026-12-13 151943.png") | <img src=""D:\Screenshot_20261213_152237.jpg"" alt="Mobile view" width="260"> |

## ✨ Features

**Users**
- Register and sign in (password of at least 8 characters)
- Browse, search and filter upcoming events
- Book and cancel tickets, with seats returned to inventory
- Save events to your favorites
- Switch between Default, Dark and White themes
- Explore a sample 3D arena: hover a seat for details, click to see its view

**Admin**
- Create, edit and delete events, and add seats
- View analytics and audit logs

**Booking safety**
- Atomic conditional updates prevent overselling under parallel requests
- Temporary seat holds (5 minutes by default) and idempotency keys
- Events with bookings cannot be deleted
- Booking totals are stored at purchase time
- A login token only opens the account it was issued to

## 🧱 Tech stack

| Layer | Tools |
|---|---|
| Frontend | React, Vite, Tailwind CSS, Three.js |
| Backend | FastAPI, SQLAlchemy, Pydantic, JWT, bcrypt |
| Database | SQLite (local), Postgres (production) |
| Testing | Pytest, Vitest |
| Hosting | Vercel |

```
backend/    app/ (models, routers, schemas, services), tests/, seed.py
frontend/   src/ (App.jsx, components/, __tests__/)
prompts/    AI prompt log
```

## 🚀 Run locally

**Backend**

```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate      # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
export ADMIN_EMAIL="you@example.com"
export ADMIN_PASSWORD="at-least-12-characters"
python seed.py
uvicorn app.main:app --reload
```

API docs: http://localhost:8000/docs

**Frontend** (second terminal)

```bash
cd frontend
npm install
echo "VITE_API_URL=http://127.0.0.1:8000" > .env.local
npm run dev
```

Open http://localhost:5173.

## 🔑 Access

- **Demo user:** `user@eventic.com` / `User123!`
- **Admin:** created from private `ADMIN_EMAIL` and `ADMIN_PASSWORD` variables. It signs in through the same form.

## 🧪 Tests

```bash
cd backend && python -m pytest --cov=app
cd frontend && npx vitest run
```

47 backend tests and 2 frontend tests.

## ☁️ Deployment

One Vercel project serves both apps (see `vercel.json`); `/api/*` goes to FastAPI.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (for example, Neon) |
| `EVENTIC_SECRET_KEY` | Long random string for signing tokens |
| `ADMIN_EMAIL` | Admin login |
| `ADMIN_PASSWORD` | Admin password, 12+ characters |

Leave `VITE_API_URL` unset on Vercel.

## 🔭 Known limitations

- The 3D arena is illustrative; bookings are by quantity, not by seat.
- `App.jsx` should be split into pages and hooks.
- Money is stored as floating point.
- Frontend test coverage is small.

## 🤖 My AI usage

**Tools:** Gemini and Claude. Prompts are logged in [`prompts/`](prompts/).

- **Gemini:** project scaffolding, early test suites, UI, and troubleshooting Python and SQLite setup issues.
- **Claude:** code review, concurrency and validation fixes with regression tests, admin setup, the 3D seat preview, deployment fixes and this README.

**Reflection:** Early features were built test-first. Later review showed that passing tests had missed race conditions on seat holds, so AI output needs adversarial testing and human checks, not just a green run.
