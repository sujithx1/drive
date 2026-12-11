# Drive

A company drive: folders, uploads, preview, sharing with access rules, trash, audit log, vault folders and a mapped drive. Sign-in is MDS (phone + OTP), same as hrms-v2.

| Part | Folder | Port |
|---|---|---|
| API (Bun + Hono + Drizzle + Postgres) | `backend/` | 4800 |
| Web app (React + TSX + Tailwind, built with Bun + Vite) | `frontend/` | 4900 |

## What it does

**Everyday**
- **Home, My drive, Shared with me, Recent, Starred, Trash.** Recent is what you opened plus your own files that changed.
- **List or grid** (image thumbnails), sort, **Filter** box, **Details** panel (type, owner, your access, location, dates, who has access).
- **Select several** (tick boxes, Shift/Ctrl-click, Ctrl+A) to download, share, move or trash them together. Several items or a folder download as one **zip**.
- **Search files and commands**: `/` or Ctrl K. Full keyboard use (arrows, Space, Enter, Delete, Shift+F10, Esc, `?` for the list).
- **Copy link** to a file or folder; **Link to a web page**; **Help** page.
- Phone: bottom tabs and a round **+** button.

**Documents and spreadsheets**
- **Documents** (like Google Docs): headings, bold/italic/underline/strike, lists, quotes, code, links, tables, images; autosave; saved versions you can look at and restore; print; download as Word (.doc) or web page.
- **Spreadsheets** (like Google Sheets, on the open-source Univer grid): formulas, formatting, several sheets, freeze, sort, filter; autosave; saved versions; print; download as Excel (.xlsx) or CSV. Uploaded Excel/CSV files: **Open as spreadsheet**.
- One person edits at a time in practice: people who have it open are shown, and a save based on an older version is refused with "someone else changed this – reload" instead of overwriting their work. Access rules (edit, download, print) apply as for files.

**Files**
- Drag and drop files or whole folders (the folder tree is kept). Files over 32 MB go up in 8 MB pieces with retry and resume. Up to `MAX_UPLOAD_MB` (1.5 GB).
- Viewer: images (zoom, drag), PDF (pages, zoom, Find), video and audio (jump anywhere), text.
- **Virus scan** with ClamAV (optional): harmful files are blocked and their contents deleted.

**Sharing and security**
- Share with a person as **Can view** or **Can edit**; folders pass access down. **Transfer ownership**. **Request edit access**.
- **Access rules**: what each role may do (edit, download, print, share, external links), organisation-wide or per folder/file, per role or per person. Built-in: owners everything except external links; editors edit; viewers view.
- **Watermark** (name, contact, time, code) on previews when you may not download. **Print** only when allowed; blocked prints are recorded.
- **Personal device** sign-in: view only, everything watermarked.
- **External view links** for people outside the company: expiry, maximum opens, email list, revoke.
- **Storage limits**: organisation default and per person.
- **Vault folders**: files encrypted in the browser with a passphrase; the server keeps scrambled bytes only. A lost passphrase means lost files.

**Admin**
- **People** (access, admin, storage limit, mapped drive, person panel with devices and activity), **Files** (everything, and everyone's trash), **Access rules**, **External links**, **Audit log** (filters, CSV), **Storage** (pools), **API & webhooks**, **Health**.
- **Profile & security** for everyone: name, theme (System/Light/Dark), devices signed in, mapped drive app passwords.

**For other systems**
- **API keys**: `Authorization: Bearer drv_…`, acting as the person who made the key.
- **Webhooks**: signed JSON POSTs for uploads, downloads, changes, shares, link opens; retried with backoff.
- **Mapped drive** (WebDAV at `<API address>/dav/`): Windows "Map network drive" or Mac "Connect to Server", phone number + app password. An admin turns it on per person.

Anyone with an active MDS staff account gets in on their first sign-in; customer accounts cannot. Phones in `BOOTSTRAP_ADMIN_PHONES` become admin.

## Where files are stored

- **`S3_ENDPOINT` empty (default):** on the computer the API runs on, in `backend/data/files`. Nothing else to install.
- **`S3_ENDPOINT` set:** in SeaweedFS (or any S3 service). See `backend/docker-container/seaweedfs`.
- **More places:** admins add storage pools (another folder or S3) under Admin › Storage, pick the default, pin folders to a pool, and move files between pools.

The database keeps only file keys. Back up the database together with `backend/data/files` (and any pool folders or SeaweedFS data).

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
| `DATABASE_URL` | Postgres **18 or newer** (new ids are UUIDv7 from its `uuidv7()`). The database is created on the first migrate if it is missing |
| `PORT` | API port (4800) |
| `MDS_AUTH_URL` | MDS auth API base, including `/api/v1` |
| `AUTH_CLIENT_ID` | This app's client name in MDS auth |
| `BOOTSTRAP_ADMIN_PHONES` | Phones that become admin on sign-in (comma separated) |
| `PUBLIC_API_URL` | The API's public address behind a proxy on a sub-path, e.g. `https://dev-api.mgdh.in/drive`. Empty = from the proxy's `X-Forwarded-Proto/Host/Prefix` headers |
| `SESSION_CACHE_SECONDS`, `SESSION_GRACE_MINUTES` | A checked MDS sign-in is trusted 300 s; if MDS is down, sign-ins checked within 30 min keep working |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Optional Redis for that sign-in cache (port 6379 by default, password optional). Empty host = memory |
| `LOCAL_STORAGE_DIR` | Where files go when `S3_ENDPOINT` is empty |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION` | SeaweedFS / S3. Empty endpoint = local folder |
| `MAX_UPLOAD_MB` | Largest file per upload (1536) |
| `UPLOAD_TEMP_DIR` | Where pieces of big uploads wait (`./data/uploads`) |
| `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_MAX_MB` | Virus scanner. Empty host = no scanning |
| `TRASH_DAYS` | Days before trash is deleted for good (30) |

Everything else (access rules, storage limits, pools, API keys, webhooks) is set by admins in the app.

Web app (`frontend/.env`): `VITE_API_URL`. Empty = this page's host on port 4800.

## Deploy

The backend has the only compose file needed, `backend/docker-compose.yml`. It builds the API, runs migrations on start, and keeps `backend/data` (files and upload pieces).

```bash
cd backend && ./deploy.sh
```

`deploy.sh` pulls the latest code (fast-forward only), rebuilds and restarts the API, and waits until it is healthy; if it is not, it prints the last log lines. `./deploy.sh --no-pull` deploys the code already there. It never touches `.env` or `data/`. (By hand: `docker compose up -d --build`.)

The web app is static files. Build it and host `frontend/dist` anywhere (Nginx, Cloudflare Pages). Set `VITE_API_URL` to the API address before building:

```bash
cd frontend && bun run build
```

Put HTTPS in front of both (vault folders need it: browsers allow their encryption only on https or localhost). Need Postgres, SeaweedFS or ClamAV on the server too? Each has its own compose file, with the use case written at the top, in [`backend/docker-container/`](backend/docker-container/README.md).

## Code layout

```
backend/
  src/
    index.ts              server, routes wired here
    config/env.ts         settings (zod)
    auth/                 MDS client, session cache, signed file links
    middlewares/auth.ts   who is calling (MDS session or API key), sign-in records
    routes/               auth, drive, files, links, users, admin, me, webdav
    services/drive.ts     drive rules (roles, trash, sharing, vaults)
    services/contents.ts  documents and spreadsheets (contents, versions, who is here)
    services/policy.ts    access rules (abilities per role / person / folder)
    services/…            audit, scan, chunked uploads, zip, quota, external links, pools, integrations
    storage/              local folder or S3, and storage pools
    db/schema/            Drizzle tables
  drizzle/                migrations (bun run db:generate after a schema change)
  docker-compose.yml      deploy
  docker-container/       optional Postgres, SeaweedFS, ClamAV
frontend/
  src/
    api/                  API client and calls
    components/           shell, file list, details, viewer, PDF viewer, dialogs, security, vault, admin
    pages/                drive views, home, sign-in, admin pages, account, public link
    editors/              document editor (TipTap), spreadsheet editor (Univer), Excel/CSV conversion
    lib/                  actions, uploads, vault crypto, theme, formatting
```
