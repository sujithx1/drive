# Extra software (optional)

Drive needs only Postgres. Everything here is optional; each folder has its own `docker-compose.yml`
with the use case written at the top.

| Folder | What | When you need it |
|---|---|---|
| `postgres/` | Postgres 17 on port 5433 | You have no Postgres on your computer or server |
| `seaweedfs/` | SeaweedFS (S3) on port 8333 | Files should live outside the API machine, or several API containers share files. Without it, files go to `backend/data/files` |

Start one from its folder:

```bash
cd postgres && docker compose up -d
```

```bash
cd seaweedfs && docker compose up -d
```

Each keeps its data in its own `data/` folder (git-ignored).
