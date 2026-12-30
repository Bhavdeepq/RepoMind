# RepoMind

**Read-only codebase intelligence, 3D/2D dependency mapping, and source-verified AI chat for GitHub repositories.**

[![Live App](https://img.shields.io/badge/Live_App-repo--mind--tau.vercel.app-e04f26?style=for-the-badge)](https://repo-mind-tau.vercel.app)
[![API Status](https://img.shields.io/badge/API-repomind--z0ks.onrender.com-15803d?style=for-the-badge)](https://repomind-z0ks.onrender.com/api/v1/health/live)
[![Stack](https://img.shields.io/badge/Stack-Next.js_16_%7C_FastAPI_%7C_PostgreSQL_%7C_Tree--sitter-111315?style=for-the-badge)](#architecture)

---

## Live Links

| Resource | URL |
| --- | --- |
| **Live Web App** | https://repo-mind-tau.vercel.app |
| **AI Codebase Chat** | https://repo-mind-tau.vercel.app/ask |
| **Personal Workspace** | https://repo-mind-tau.vercel.app/workspace |
| **Backend Health Check** | https://repomind-z0ks.onrender.com/api/v1/health/live |
| **Privacy Policy** | https://repo-mind-tau.vercel.app/privacy |
| **GitHub Repository** | https://github.com/Bhavdeepq/RepoMind |

---

## Screenshots

### Home & Google Workspace Entry *(Dark & Light Themes)*
| Dark Mode *(Default)* | Light Mode |
| --- | --- |
| ![RepoMind Home Dark](docs/screenshots/home-dark.png) | ![RepoMind Home Light](docs/screenshots/home-light.png) |

### Interactive 3D Repository Map
![RepoMind 3D Map](docs/screenshots/map-3d.jpg)

### Conversational AI Codebase Chat (`/ask`)
![RepoMind AI Chat](docs/screenshots/ask-chat.png)

### Code Explorer, AST Outline & 2D Dependency Graph (`/workspace`)
![RepoMind Explorer](docs/screenshots/explorer.png)

---

## Key Features

- **Per-User Google Sign-In & Isolated Workspaces:** Each user signs in with Google OAuth (PKCE) and gets a private workspace where only they can import, explore, chat with, and delete their own repositories (enforced at both the database and API layers).
- **Interactive 3D & 2D Dependency Graphs:** Explore file clusters in a live 3D map with smooth camera easing, node pulse highlights, hover tooltips, and one-click **PNG** / **SVG** export.
- **Tree-sitter AST Parsing & BM25 Search:** Commit-pinned snapshots index Python, JavaScript, and TypeScript symbols, static imports, and call edges directly in PostgreSQL.
- **Fast Source-Verified AI Chat (`/ask`):** Powered by **Gemini 3.1 Flash-Lite** (`thinkingBudget: 0` for ~1s responses) with **Auto**, **Explain**, **Debug**, **Docs**, **Tests**, **Trace calls**, and **Compare** modes, collapsible source citations, persistent history, and **Export `.md`**.
- **Swiss Cartography UI & Keyboard Navigation:** Custom dark/light themes, `motion`-driven tactile keycap controls, **`Ctrl+K` / `⌘K`** file & route command palette, and **`?`** keyboard shortcuts overlay.
- **Hosted Safety Guards:** Public rate limits on imports/chat/search, read-only public repository scope, and per-user repository caps.

---

## Architecture

| Layer | Technology | Hosting |
| --- | --- | --- |
| **Frontend** | Next.js 16 (App Router), React 19, Tailwind CSS v4, Motion, Monaco Editor, Three.js | [Vercel](https://repo-mind-tau.vercel.app) |
| **Backend API & Worker** | FastAPI, SQLAlchemy, Alembic, Tree-sitter, HTTP/2 GitHub Client | [Render](https://repomind-z0ks.onrender.com/api/v1/health/live) |
| **Database** | PostgreSQL 17 with Row-Level Security & BM25/AST indexes | Neon |
| **AI Inference** | Google Gemini 3.1 Flash-Lite *(with local safetensors fallback)* | Google AI Studio |

---

## Quick Start (Local Development)

### Windows Native Setup (No Docker Required)

Run from the project root in PowerShell 7.3+:

```powershell
# 1. Verify backend, database migrations, and frontend build
pwsh -NoProfile -File .\scripts\Local.ps1 Verify -SkipCompose

# 2. Start Backend API + PostgreSQL + Indexing Worker (Terminal A)
pwsh -NoProfile -File .\scripts\Local.ps1 Api

# 3. Start Next.js Frontend (Terminal B)
pwsh -NoProfile -File .\scripts\Local.ps1 Web
```

Open http://127.0.0.1:3000.

### Docker Compose Stack

```powershell
.\scripts\Initialize.ps1
docker compose up --build --detach --wait
```

### Cloud Deployment

See [DEPLOY.md](DEPLOY.md) for the step-by-step free-tier deployment guide (**Neon + Render + Vercel + Google OAuth**).

---

## Repository Map

- `apps/web` — Next.js 16 frontend, Swiss Cartography design system, 3D/2D graphs, Monaco viewer, and Vitest component tests.
- `apps/backend` — FastAPI backend, Alembic migrations (`001`–`007`), Google/GitHub OAuth, Tree-sitter parser, retrieval/chat engine, and pytest suite.
- `services/inference` — Optional isolated local CPU inference runner (`answer.py`).
- `evaluation` — Retrieval benchmarks, annotated development split, and verification scripts.
- `docs` — Architecture decision records, project state, and screenshots.

---

## Additional Documentation

- [Deployment Guide](DEPLOY.md)
- [Architecture Blueprint](BLUEPRINT.md)
- [Project State & Verification Record](docs/project-state.md)
- [Evaluation Rubric](evaluation/rubric.md)
