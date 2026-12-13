# Portfolio Backend (FastAPI + PostgreSQL + Supabase Storage + Brevo SMTP)

Centralized REST API for `https://koppalanaveen.github.io/`, designed for deployment on **Render** with persistent **Supabase PostgreSQL**, persistent **Supabase Storage**, Argon2id authentication, and Brevo SMTP OTP password recovery.

## Local Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Fill in `backend/.env` with your PostgreSQL, Supabase Storage, JWT, and Brevo SMTP values, then:

```powershell
# Apply database migrations
alembic upgrade head

# Create the single centralized admin account (run once)
python -m scripts.create_admin --email your-admin-email@example.com

# Run automated backend tests (uses isolated SQLite, in-memory storage, mocked SMTP)
pytest -v

# Start local API server
uvicorn app.main:app --reload --port 8000
```

## Real Brevo SMTP Verification Procedure

1. In Brevo (**Transactional -> SMTP & API -> SMTP**), generate an SMTP Key and note your **SMTP Login** (`SMTP_USERNAME`) and **SMTP Key** (`SMTP_PASSWORD`).
2. Verify your sender email/domain under **Senders, Domains & Dedicated IPs** (`SMTP_FROM_EMAIL`).
3. Set `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, and `SMTP_FROM_NAME` in `backend/.env` (or Render Environment Variables).
4. Run:

```powershell
python -m scripts.test_brevo_smtp --to your-admin-email@example.com
```

5. Confirm the email arrives in your inbox (and check Brevo Transactional Logs).

## Supabase Database & Storage Setup

1. Create a Supabase project and copy the **Connection string (URI)** into `DATABASE_URL` (using `postgresql+psycopg://...`).
2. Create a storage bucket named `portfolio-media` (matching `SUPABASE_STORAGE_BUCKET`).
   - Enable **Public bucket** read access on `portfolio-media` so visitor browsers across Brave, Chrome, and mobile can render images and Resume PDFs via stable HTTPS URLs.
   - Do **not** add anonymous `INSERT`/`UPDATE`/`DELETE` RLS policies; all uploads and deletions run exclusively through the FastAPI backend using `SUPABASE_SERVICE_ROLE_KEY`.
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env` / Render.

## Render Deployment

1. Create a new **Web Service** on Render pointing to this repository with **Root Directory** = `backend` (or deploy via `backend/render.yaml`).
   - Build command: `pip install -r requirements.txt`
   - Pre-Deploy command: `alembic upgrade head`
   - Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - Health check path: `/health`
2. Add all environment variables from `.env.example` in the Render dashboard (`ENVIRONMENT=production`, `FRONTEND_ORIGIN=https://koppalanaveen.github.io`, `LOCAL_CORS_ORIGINS=""`).
3. Open Render Shell once and run:
   ```bash
   python -m scripts.create_admin --email your-admin-email@example.com
   ```
4. Verify `GET https://<your-render-service>.onrender.com/health` returns `"status": "ok"`, `"database": "ready"`, `"storageConfigured": true`, `"smtpConfigured": true`.

## Version-5 Backup Migration Workflow (Deliberate, Non-Destructive)

1. Dry-run first (CLI or Admin Dashboard **Backup & Restore -> Migrate Backup to Cloud**):
   ```powershell
   python -m scripts.migrate_backup --file ..\koppala-portfolio-backup.json --dry-run
   ```
2. Review the counts and warnings.
3. Execute migration:
   ```powershell
   python -m scripts.migrate_backup --file ..\koppala-portfolio-backup.json --execute --conflict skip
   ```
4. Confirm `failedVerificationAssetIds` is `[]` and verify the asset URLs load in a browser before updating `portfolio-config.js` on GitHub Pages.
