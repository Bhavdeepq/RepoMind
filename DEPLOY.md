# Live Deployment Guide (100% Free Stack)

Deploy **RepoMind** publicly using **Neon** (PostgreSQL) + **Hugging Face Spaces** (Docker Backend) + **Vercel** (Next.js Frontend) + **Gemini 3.1 Flash-Lite** (AI).

---

## 1. Database — Neon.tech (Free)
1. Create a free project at https://neon.tech.
2. Copy the connection string and change the prefix from `postgresql://` to `postgresql+psycopg://`:
   ```text
   postgresql+psycopg://<user>:<password>@<host>/<db>?sslmode=require
   ```

---

## 2. Backend API — Hugging Face Spaces (Free, 16 GB RAM)
1. Create a new **Space** at https://huggingface.co/new-space:
   - **SDK:** `Docker` (Blank)
   - **Hardware:** `CPU basic (2 vCPU · 16 GB)` (Free)
2. Push or connect the `apps/backend` folder (or mirror `Bhavdeepq/RepoMind` and set `Dockerfile` path to `apps/backend/Dockerfile`).
3. In **Space Settings → Variables & Secrets**, add:
   - `DATABASE_URL` = your Neon `postgresql+psycopg://...` URL
   - `APP_ORIGIN` = `https://<your-vercel-app>.vercel.app`
   - `SESSION_KEY` = any random 32+ character string
   - `LOCAL_PUBLIC_INDEX` = `true`
   - `INDEX_WORKER` = `true`
   - `PUBLIC_HOSTED` = `true`
   - `REPOMIND_PREFER_BACKUP` = `true`
   - `REPOMIND_BACKUP_URL` = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent`
   - `REPOMIND_BACKUP_HOST` = `generativelanguage.googleapis.com`
   - `REPOMIND_BACKUP_MODEL` = `gemini-3.1-flash-lite-preview`
   - `REPOMIND_BACKUP_KEY` = your Gemini API key from https://aistudio.google.com/apikey
4. Once running, copy your Space's direct URL (e.g., `https://<user>-repomind.hf.space`).

---

## 3. Frontend — Vercel (Free)
1. Import `Bhavdeepq/RepoMind` at https://vercel.com/new.
2. Set **Root Directory** to `apps/web`.
3. Add Environment Variable:
   - `API_ORIGIN` = `https://<user>-repomind.hf.space`
4. Click **Deploy**.
5. Make sure `APP_ORIGIN` on your backend matches your final `https://<your-app>.vercel.app` URL.
