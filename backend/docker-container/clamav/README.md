# ClamAV

## What it is

ClamAV is a free virus scanner. You send it a file and it answers "clean" or "found: <virus name>".

## Why Drive uses it

People upload files that others will open. A file from outside the company (a supplier, a
customer, an email attachment) can carry a virus. With ClamAV on, Drive checks every upload:

1. A file is uploaded.
2. Right after, in the background, the API sends it to ClamAV.
3. ClamAV answers:
   - **Clean**: nothing changes.
   - **Virus found**: the file stays in the list so people see what happened, but its contents
     are deleted and nobody can open or download it. It is written in the audit log.
   - **No answer** (scanner down or too slow): the file is marked "not scanned".

Files bigger than `CLAMAV_MAX_MB` are skipped and marked "Not scanned: too large".

## Do I need this folder?

Only if you want uploads scanned. When `CLAMAV_HOST` in `backend/.env` is empty, Drive does not
scan and everything else works the same. For files that only come from inside the company you can
skip it.

## Start

```bash
cp .env.example .env      # first time only
docker compose up -d      # start
docker compose logs -f    # wait for "clamd started"
docker compose down       # stop
```

The first start downloads the virus list and takes a few minutes before it answers. It needs about
1.5 GB of memory. The virus list updates by itself every few hours.

## Settings

| Here (`clamav/.env`) | In `backend/.env` |
|---|---|
| | `CLAMAV_HOST=localhost` |
| `CLAMAV_PORT=3310` | `CLAMAV_PORT=3310` |
| `CLAMAV_MAX_MB=100` | `CLAMAV_MAX_MB=100` |

Keep `CLAMAV_MAX_MB` the same on both sides: if the API sends a bigger file than ClamAV accepts,
the scan fails. `localhost` works also when the API runs in Docker: its container uses the
server's own network.

## Data

`./data` holds only the downloaded virus list. It is safe to delete; it downloads again.
The port is open only on this computer (127.0.0.1).
