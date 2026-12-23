# Dev database

The test site, https://chalkline-test.canadacentral.cloudapp.azure.com, stores
boards in a PostgreSQL database on the same server. This page explains how to
look at it.

Most people don't need this. For everyday work, use your local database
(`make db-up`). Use the dev database only when you need to see what the test
site actually saved.

## What it is

| | |
| --- | --- |
| Server | `chalkline-test.canadacentral.cloudapp.azure.com` (Azure VM) |
| Database | PostgreSQL 17 in the Docker container `chalkline-db` |
| Database name and user | `chalkline` |
| Tables | `boards`, `board_snapshots`, `board_operations`, `goose_db_version` (migration history) |

The database isn't open to the internet. You reach it through SSH.

## Get access

1. Send Alan your **public** SSH key: the contents of `~/.ssh/id_ed25519.pub`.
   If you don't have one, make it with `ssh-keygen -t ed25519`. Never send the
   file without `.pub`; that's your private key.
2. Alan creates a login and tells you your username.

## Open the database

```sh
ssh YOUR_USERNAME@chalkline-test.canadacentral.cloudapp.azure.com
sudo docker exec -it chalkline-db psql -U chalkline -d chalkline
```

You don't need a database password. Useful commands inside `psql`:

| Command | Shows |
| --- | --- |
| `\dt` | All tables |
| `\d boards` | Columns and types of one table |
| `select id, created_at from boards;` | Saved boards |
| `\q` | Quit |

## Rules

- This database is shared by everyone using the test site. Look, don't change.
  Ask Evan or Alan before editing or deleting anything; deleting rows breaks
  boards for everyone.
- Never edit or clear `edit_key_hash` or `view_key_hash` in `boards`. They hold
  hashes of the board's share links. A board where both are empty can be edited by
  anyone.
- Each deploy backs the database up first, in `/opt/chalkline/releases/backups/`
  on the server. Those backups live on the same machine, so they are not a
  substitute for care.
- Never paste passwords, keys or database contents into Discord, issues or the
  repository.
