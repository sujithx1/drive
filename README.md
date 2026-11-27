# Drive

A simple company drive: folders, uploads, preview, sharing, stars and trash. Sign-in is MDS (phone + OTP), same as hrms-v2.

| Part | Folder | Port |
|---|---|---|
| API (Bun + Hono + Drizzle + Postgres) | `backend/` | 4800 |
| Web app (React + TSX + Tailwind, built with Bun + Vite) | `frontend/` | 4900 |

## What it does

- **My drive.** Folders and files. Drag files onto the page or use **New**. Up to `MAX_UPLOAD_MB` per file (default 1 GB).
- **Preview.** Images, PDF, video, audio and text files open in the browser. ← → step through files.
- **Share.** Pick a person, choose **Can view** or **Can edit**. Sharing a folder shares everything inside it. Only the owner shares.
- **Starred, Recent, Search.**
- **Trash.** Trashing a folder trashes what is inside. The owner restores or deletes for good. Items go after `TRASH_DAYS` (30).
- **People** (admins only). Who uses Drive, admin or user, access on or off. Add a phone to share with someone before their first sign-in.

Anyone with an active MDS staff account gets in on their first sign-in; customer accounts cannot. Phones in `BOOTSTRAP_ADMIN_PHONES` become admin.

## Where files are stored

- **`S3_ENDPOINT` empty (default):** on the computer the API runs on, in `backend/data/files`. Nothing else to install.
- **`S3_ENDPOINT` set:** in SeaweedFS (or any S3 service). See `backend/docker-container/seaweedfs`.

The database keeps only the file key. Back up the database together with `backend/data/files` (or the SeaweedFS data).

## Run it locally

You need Bun and Docker. Postgres first (skip this if you have one, and set `DATABASE_URL`):

```bash
cd backend/docker-container/postgres && docker compose up -d
```

API:

```bash
cd backend && cp .env.example .env && bun install && bun run db:migrate
```

```bash
cd backend && bun run dev
```

Web app:

```bash
cd frontend && bun install && bun run dev
```

Open http://localhost:4900 and sign in with MDS. Put your mobile number in `BOOTSTRAP_ADMIN_PHONES` in `backend/.env` before your first sign-in to become admin. Register the client name (`AUTH_CLIENT_ID`, default `drive`) in MDS auth, with `<web app address>/auth/callback` as the return address.

## Settings (`backend/.env`)

| Setting | What it does |
|---|---|
| `DATABASE_URL` | Postgres. The database is created on the first migrate if it is missing |
| `PORT` | API port (4800) |
| `MDS_AUTH_URL` | MDS auth API base, including `/api/v1` |
| `AUTH_CLIENT_ID` | This app's client name in MDS auth |
| `BOOTSTRAP_ADMIN_PHONES` | Phones that become admin on sign-in (comma separated) |
| `LOCAL_STORAGE_DIR` | Where files go when `S3_ENDPOINT` is empty |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION` | SeaweedFS / S3. Empty endpoint = local folder |
| `MAX_UPLOAD_MB` | Largest file per upload (1024) |
| `TRASH_DAYS` | Days before trash is deleted for good (30) |

Web app (`frontend/.env`): `VITE_API_URL`. Empty = this page's host on port 4800.

## Deploy

The backend has the only compose file needed, `backend/docker-compose.yml`. It builds the API, runs migrations on start, and keeps local files in `backend/data/files`.

```bash
cd backend && docker compose up -d --build
```

The web app is static files. Build it and host `frontend/dist` anywhere (Nginx, Cloudflare Pages). Set `VITE_API_URL` to the API address before building:

```bash
cd frontend && bun run build
```

Need Postgres or SeaweedFS on the server too? Each has its own compose file, with the use case written at the top, in [`backend/docker-container/`](backend/docker-container/README.md).

## Code layout

```
backend/
  src/
    index.ts            server, routes wired here
    config/env.ts       settings (zod)
    auth/               MDS client, session cache, signed file links
    middlewares/auth.ts who is calling
    routes/             auth, drive, files, users
    services/drive.ts   all drive rules (roles, trash, sharing)
    storage/            local folder or S3 (Bun's built-in S3 client)
    db/schema/          Drizzle tables
  drizzle/              migrations (bun run db:generate after a schema change)
  docker-compose.yml    deploy
  docker-container/     optional Postgres and SeaweedFS
frontend/
  src/
    api/                API client and calls
    components/         shell, dialogs, preview, upload tray, ui
    pages/              drive list, sign-in, callback, people
    lib/                formatting, upload queue
```
