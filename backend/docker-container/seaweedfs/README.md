# SeaweedFS

## What it is

SeaweedFS is file storage that speaks S3, the same language as Amazon S3. Programs save and read
files over the network through an S3 address instead of writing to a local folder.

## Why Drive uses it

Drive stores the contents of every uploaded file somewhere. It has two choices:

| `S3_ENDPOINT` in `backend/.env` | Where file contents go |
|---|---|
| Empty (default) | A folder on the API's computer: `backend/data/files` |
| Filled | SeaweedFS, or any other S3 service |

The local folder is fine for one server. SeaweedFS is useful when:

- files should live on another disk or another server than the API,
- you run more than one API container and they must see the same files, or
- you may move to a hosted S3 later: only the address and keys change.

## Do I need this folder?

No, unless one of the cases above is yours. Without it, Drive works the same; files just stay on
the API's computer.

## Start

```bash
cp .env.example .env      # first time only; set your own secret on a real server
docker compose up -d      # start
docker compose down       # stop (files stay in ./data)
```

It creates the bucket `drive` on start.

## Settings

| Here (`seaweedfs/.env`) | In `backend/.env` |
|---|---|
| `S3_ACCESS_KEY=drive` | `S3_ACCESS_KEY=drive` |
| `S3_SECRET_KEY=drive-local-key` | `S3_SECRET_KEY=drive-local-key` |
| `S3_PORT=8333` | `S3_ENDPOINT=http://localhost:8333` |
| | `S3_BUCKET=drive` |

The keys must be the same on both sides, or the API cannot save files. `localhost` works also
when the API runs in Docker: its container uses the server's own network. Write the `http://`.

## Good to know

- Files uploaded before you switch stay in `backend/data/files`; they are not moved.
- Back up `./data` together with the database.
- The port is open only on this computer (127.0.0.1).
