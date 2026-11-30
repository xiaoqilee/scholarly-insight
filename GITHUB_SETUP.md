# Working on Scholarly Insight with GitHub

## Get the code

```bash
git clone https://github.com/xiaoqilee/scholarly-insight.git
cd scholarly-insight
```

Then follow **Run it locally** in the [README](README.md): backend on port 8000, frontend on port 5173.

## Day-to-day workflow

```bash
git checkout main && git pull
git checkout -b feature/short-description
# ...work...
cd backend && python -m pytest && cd ../frontend && npm run build   # both must pass
git add . && git commit -m "Describe the change"
git push -u origin feature/short-description
```

Open a pull request on GitHub and have a teammate review it before merging to `main`.

## Adding teammates

Repo → Settings → Collaborators → Add people.

## Never commit

`.env`, `.env.local`, `*.db` and `node_modules/` (already in `.gitignore`). Firebase **web** config values are public by design, but keep backend secrets such as `SMTP_PASSWORD` and database URLs out of git.
