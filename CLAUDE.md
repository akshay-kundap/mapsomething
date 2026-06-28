# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the app

```bash
# Development (SQLite by default, port 5001)
python3 run.py

# Custom port
PORT=5003 python3 run.py

# Create an admin user (Flask CLI)
flask --app run create-admin
```

The app auto-selects config via `FLASK_ENV` (default: `development`). In dev mode, SQLite (`instance/dev.db`) is used automatically — no database setup required unless switching to PostgreSQL.

## Database migrations

```bash
flask --app run db migrate -m "description"
flask --app run db upgrade
flask --app run db downgrade
```

## Environment variables

Copy `.env.example` to `.env`. Required for production: `SECRET_KEY`, `JWT_SECRET_KEY`, `GOOGLE_MAPS_API_KEY`, `DATABASE_URL`. `FLASK_ENV` defaults to `development`.

## Architecture

**Backend** — Flask app factory pattern (`app/__init__.py`). Extensions (SQLAlchemy, Migrate, JWT, CORS, LoginManager) are initialised in `_init_extensions`, blueprints in `_register_blueprints`.

**Two parallel API surfaces** in `app/routes/api/issues.py`:
- `issues_bp` — legacy `/notes` routes consumed by the frontend JS (multipart form, snake_case fields matching `Issue.to_dict()`)
- `api_issues_bp` — REST API at `/api/issues` (JSON, camelCase aliases, paginated, status filter)

Both call the same service layer in `app/services/issue_service.py`. Add business logic there, not in routes.

**Issue model** (`app/models/issue.py`) — `status` is `open | in_review | resolved`. The frontend uses `resolved` to mean "fixed". `to_dict()` maps DB column names to the JS-facing field names (`latitude→lat`, `description→text`, etc.) — keep this mapping in sync when adding fields.

**Frontend** — ES modules. `index.html` loads a single `<script type="module" src="js/main.js">`; everything else is imported through the module graph (no global script ordering). CSS lives in `app/static/css/main.css`.

- `main.js` — entry point. Imports the modules (running their event-wiring side effects), exposes the functions that inline HTML `onclick`/`onchange`/`ondrop` attributes call on `window`, and bridges the Google Maps `callback=initMap` (with a fallback for the load race).
- `state.js` — exports a single `state` object holding all shared mutable runtime state (markers, open info window, report mode, etc.). Read/write via `state.x`; do **not** reintroduce loose globals.
- `util.js` — shared `showError` (toast) and `escHtml`.
- `map.js` — Google Maps init, road detection, polyline drawing, double-click/report menus, zoom indicator. Exports `initMap`, `clearFixedHighlight`.
- `notes.js` — marker/polyline creation, info window content, sidebar, issue counts, fixed-issue visibility.
- `ui.js` — add/edit modal, submit, delete confirmation, start modal, image helpers.

Cross-module calls go through named imports/exports. The map↔notes↔ui import cycle is fine because every cross-module reference is at call time and the shared functions are hoisted declarations. Inline HTML handlers still depend on the `window` assignments in `main.js` — add new ones there when wiring new inline handlers.

**Configurable content** — `app/static/start_message.txt`: first non-empty line is the welcome banner intro; remaining lines are bullet points.

**Admin panel** — Flask-Admin at `/admin`, protected by Flask-Login. `AdminUser` model with `set_password`/`check_password`. Create first admin via `flask create-admin`.

**Image uploads** — saved to `app/static/uploads/` (gitignored). `MAX_CONTENT_LENGTH` is 16 MB. Allowed types: png, jpg, jpeg, gif, webp.

## Key constraints

- The `/notes` routes must remain backward-compatible with the frontend JS — do not rename or remove them.
- `Issue.to_dict()` field names are the contract with the frontend — changing them breaks the JS without a coordinated frontend update.
- Google Maps API key is rendered server-side into `index.html` via Jinja (`{{ google_maps_api_key }}`).
- `openInfoWindow` in `state.js` tracks the currently open map popup — always null it when closing an InfoWindow programmatically (see `notes.js`).
