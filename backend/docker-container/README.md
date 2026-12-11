# Extra software (optional)

Drive needs only Postgres. Everything here is optional. Each folder has a `README.md` (what it is,
why Drive uses it, when to skip it), a `docker-compose.yml` and a `.env.example`.

| Folder | What | When you need it |
|---|---|---|
| [`postgres/`](postgres/README.md) | Postgres 17 on port 5433 | You have no Postgres on your computer or server |
| [`seaweedfs/`](seaweedfs/README.md) | SeaweedFS (S3) on port 8333 | Files should live outside the API machine, or several API containers share files. Without it, files go to `backend/data/files` |
| [`clamav/`](clamav/README.md) | ClamAV virus scanner on port 3310 | Uploads should be scanned for viruses. Without it, nothing is scanned |

Start one from its folder (copy `.env.example` to `.env` the first time):

```bash
cd postgres && cp -n .env.example .env && docker compose up -d
```

```bash
cd seaweedfs && cp -n .env.example .env && docker compose up -d
```

```bash
cd clamav && cp -n .env.example .env && docker compose up -d
```

Each keeps its data in its own `data/` folder (git-ignored).
