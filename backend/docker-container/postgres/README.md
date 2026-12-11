# Postgres

## What it is

Postgres is a database. Drive keeps everything except the file contents in it: people, folders,
file names, sharing, versions, comments on files, the audit log and settings.

## Why Drive uses it

Drive cannot run without a database. This folder is only an easy way to get one: a Postgres 17
in Docker, on port 5433 (so it does not clash with a Postgres you may already have on 5432).

## Do I need this folder?

| Your case | What to do |
|---|---|
| Your computer or server has no Postgres | Use this folder |
| You already have a Postgres (on the server, or a hosted one) | Skip this folder. Create a database called `drive` there and put its address in `backend/.env` as `DATABASE_URL` |

## Start

```bash
cp .env.example .env      # first time only; change the password on a real server
docker compose up -d      # start
docker compose down       # stop (data stays in ./data)
```

Set the password **before the first start**. Postgres saves it when it creates the database;
changing `.env` later does not change it.

## Settings

| Here (`postgres/.env`) | In `backend/.env` |
|---|---|
| `POSTGRES_PASSWORD=postgres` | `DATABASE_URL=postgres://postgres:postgres@localhost:5433/drive` |

Use the same password in both. `localhost` works also when the API runs in Docker: its container
uses the server's own network.

## Data

Everything is in `./data`. Back up this folder (or use `pg_dump`) together with the uploaded files.
The port is open only on this computer (127.0.0.1).
