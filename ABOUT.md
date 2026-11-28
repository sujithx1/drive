# Drive — the MDS records room

> Every company has a records room: shelves of folders, a clerk who knows who may take what out, and a rubber stamp for anything that leaves.
> **Drive is that room, rebuilt for MDS on the web.**

---

## In one breath

Drive is the company's own file drive. Staff sign in with their MDS phone number and a one-time code, keep their files in folders, open them right in the browser, and share them with colleagues. Admins decide who may view, edit, download, print or send things outside, and every move is written in the audit log.

It feels like Google Drive. It behaves like a careful records clerk.

---

## A day in Drive

**9:05.** Priya from accounts opens **Home**. Her recent files are waiting: yesterday's sales sheet, a vendor PDF and the GST folder. She opens the sheet, fixes two formulas, and it saves itself.

**11:30.** She shares the *Vendor contracts* folder with the purchase team as **Can view**. Everything inside follows the folder's access.

**14:10.** A teammate opens one of those contracts on their personal phone. Drive shows it **view only**, with their name, contact and the time stamped across every page as a watermark. There's no download button.

**16:45.** A supplier needs one invoice. Priya makes an **external link** that expires in 3 days, opens at most 5 times, and works only for their email address.

**17:30.** The admin opens the **Audit log** and can see who opened, downloaded, printed or shared what today. Even the print someone tried on a view-only file, and was refused, is recorded there.

---

## What's on the shelves

| Shelf | What you get |
|---|---|
| **Everyday** | Home, My drive, Shared with me, Recent, Starred, Trash · list or grid · search with `/` or `Ctrl K` · full keyboard use |
| **Documents** | A Google Docs-style editor (TipTap): autosave, saved versions, print, download as Word |
| **Spreadsheets** | A Google Sheets-style grid (Univer): formulas, several sheets, sort and filter, open uploaded Excel or CSV files, download as `.xlsx` |
| **Files** | Drag in whole folders · resumable uploads up to 1.5 GB · built-in viewer for images, PDF, video, audio and text · optional ClamAV virus scan |
| **Sharing** | Can view / Can edit · access passes down through folders · transfer ownership · request edit access |
| **Outside the company** | External view links with an expiry date, a maximum number of opens, an email list and revoke |
| **For other systems** | API keys · signed webhooks · **mapped drive** (WebDAV), so Drive opens as a network drive in Windows Explorer or the Mac Finder |

---

## The rubber stamps 🔏

Drive's personality lives in how it guards files. Each guard is a stamp that shows on screen wherever it applies:

- **`Watermarked`**: whenever you may view but not download, every page carries your name, contact, the time and a code. A leaked copy can be traced back.
- **`View only`**: downloads and prints are blocked by an access rule, or because you signed in on a **personal device**.
- **`Encrypted vault`**: vault folders encrypt files *in your browser* with a passphrase, so the server only ever stores scrambled bytes. If the passphrase is lost, the files are lost too.
- **Access rules**: what each role (owner, editor, viewer) or person may do, set for the whole company or per folder or file.
- **Audit log**: every sign-in, upload, download, share, print and link open, with filters and CSV export.

---

## How it's built

```mermaid
flowchart LR
  U[Staff browser<br/>React + Tailwind] -->|HTTPS| API[Drive API<br/>Bun + Hono]
  PC[Windows / Mac<br/>mapped drive] -->|WebDAV /dav/| API
  EXT[Other systems] -->|API keys · webhooks| API
  API --> AUTH[MDS auth<br/>phone + OTP]
  API --> DB[(Postgres<br/>Drizzle)]
  API --> FILES[(Files<br/>local folder · S3 · SeaweedFS)]
  API -.optional.-> AV[ClamAV<br/>virus scan]
```

| Part | Stack | Folder | Port |
|---|---|---|---|
| API | Bun · Hono · Drizzle · Postgres | `backend/` | 4800 |
| Web app | React 19 · TanStack Router & Query · Tailwind 4 · Vite | `frontend/` | 4900 |
| Editors | TipTap (documents) · Univer (spreadsheets) · pdf.js | `frontend/src/editors/` | |
| Storage | Local folder by default, or S3 / SeaweedFS, plus extra storage pools | `backend/src/storage/` | |

The database keeps only file keys and records; the file contents live in storage. Back up both together.

---

## Who holds the keys

- **Anyone with an active MDS staff account** gets in on their first sign-in. Customer accounts can't.
- **Admins** get the back office: People, Files, Access rules, External links, Audit log, Sessions, Storage, API & webhooks and Health.
- The first admins come from `BOOTSTRAP_ADMIN_PHONES` in `backend/.env`. After that, admins promote others from the People page.

---

## Open the doors locally

```bash
cd backend/docker-container/postgres && docker compose up -d
```

```bash
cd backend && cp .env.example .env && bun install && bun run db:migrate && bun run dev
```

```bash
cd frontend && bun install && bun run dev
```

Then visit **http://localhost:4900** and sign in with MDS.
Full settings, deploy steps and the code layout are in [README.md](README.md).

---

<sub>Drive · built for MDS · one records room, many careful stamps.</sub>
