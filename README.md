# RepoMind

A read-only codebase intelligence platform in development. **Phase 1** provides a Next.js application, FastAPI, GitHub App OAuth and a personal workspace backed by PostgreSQL. The dashboard lists permitted repository metadata after login. Indexing, source retrieval and generated answers belong to later phases.

[Blueprint](BLUEPRINT.md) · [Verification record](docs/project-state.md) · [Decisions](docs/decisions/001-foundation.md) · [Evaluation rubric](evaluation/rubric.md)

## 1. Windows development without Docker

Use PowerShell 7.3 or newer on Windows x64. The native path uses Node 24, pnpm 11.25.0, Python 3.12, uv 0.14.0 and a checksum-verified portable PostgreSQL 17.12 distribution. It uses existing tools on PATH or the bundled runtime on this machine. The first run may need network access. No database service or WSL installation is required.

From the current user's Windows PowerShell, the following starts the bundled PowerShell 7 shell if `pwsh` is unavailable. Skip this step when already using PowerShell 7.3+.

```powershell
& "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe" -NoProfile
```

In the project directory, run the verification step before starting the frontend. On a clean machine with developer tools on PATH, the same script works without the bundled runtime.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Verify
```

This generates a local `.env` once, initializes a private database on 127.0.0.1 port 55432, creates a non-owner application role and migrates the dedicated `repomind_verify` database. It runs Ruff, pytest, the offline dataset validator, locked pnpm installation, peer checks, ESLint, Next.js type generation, TypeScript, Vitest, the production build and Compose configuration validation when the CLI is present. The script stops on a failed command. Stop an existing standalone production server before rebuilding on Windows since it holds a lock on its output directory.

To repeat the source and model checks, use the following commands. The first model run downloads approximately 2.3 GB of safetensors under `.local/hf`. It sends only fixed model download requests. The sample inputs are synthetic strings, no repository code is executed and no paid API key is needed.

```powershell
.\apps\backend\.venv\Scripts\python.exe .\evaluation\verify.py --fetch
pwsh -NoProfile -File .\scripts\Local.ps1 Model
```

Start FastAPI in terminal A. This migrates the local development database, separate from the verification database.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Api
```

Start Next.js in terminal B.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Web
```

Open [RepoMind](http://localhost:3000). Keep the browser hostname identical to `APP_ORIGIN` when testing sign-in. Use a third terminal to check the API and the same-origin proxy.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/internal/ready
Invoke-RestMethod http://localhost:3000/api/v1/health/live
Invoke-RestMethod http://localhost:3000/api/v1/openapi.json | Select-Object info
```

Expect `ready`, a live response with `status = ok` and the API title. With blank GitHub settings the landing page shows **Setup required**. This is intentional. Use Ctrl+C in each server terminal to stop them, then run the following from the root.

```powershell
pwsh -NoProfile -File .\scripts\Local.ps1 StopDatabase
```

## 2. Linux container stack

This alternative needs Docker Engine with the Compose plugin and Linux containers. On Windows use Docker Desktop with an operational Linux backend. Stop the native web server first to release port 3000. Compose exposes only the web port on loopback. The API connects to internal databases with no public database ports. Run the checks in a dedicated development project since they create test identities.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
docker version
docker compose version
.\scripts\Initialize.ps1
docker compose --profile checks config --quiet
docker compose up --build --detach --wait --wait-timeout 180
docker compose ps --all
docker compose --profile checks build verify
docker compose --profile checks run --rm verify
Invoke-RestMethod http://localhost:3000/api/v1/health/live
```

The migration container should exit successfully. The worker uses a Linux Celery process with a Redis broker. The verification container runs the backend suite, an isolated Qdrant lookup, a rolled-back Neo4j traversal and a Redis/Celery ping. Native tests use an in-memory Celery transport. A native pass does not certify the Compose stack.

```powershell
docker compose logs --tail 60 api worker migrate
docker compose --profile checks down
```

The shutdown command preserves volumes. Keep the generated `.env` paired with these volumes. Changing password variables alone will not rotate credentials inside an initialized database. Never use this development stack directly on the public internet.

## 3. GitHub App configuration

Local protocol tests work without a GitHub account. For the outstanding live check, configure a development GitHub App with read-only repository Contents access and required metadata only. Install it on a controlled selection of repositories. Register `http://localhost:3000/api/v1/auth/github/callback` as the callback URL. Put the client ID and secret in the root `.env` on the server, keep them out of Git and restart the API. No personal access token, GitHub App signing key or repository write permission is needed for this phase.

Use [GitHub's user authorization flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [installation endpoints](https://docs.github.com/en/rest/apps/installations) as the reference. Confirm login, access to a selected private repository, denial of an unselected repository, revocation and logout. The app uses the user's GitHub App grant on each metadata request. It does not persist a list of private repository names. Expired grants require signing in again.

| Environment name | Purpose |
| --- | --- |
| APP_ORIGIN | Public origin without trailing slash. HTTPS required outside localhost and 127.0.0.1. |
| GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET | Both blank for the unconfigured state, both set for GitHub OAuth. |
| SESSION_KEY | Random Fernet key for local grant and verifier encryption and signing CSRF tokens. Rotation invalidates active secrets. Use managed key storage before production. |
| POSTGRES_PASSWORD, APP_PASSWORD, GRAPH_PASSWORD | Independent local Compose credentials. Native PostgreSQL uses separate random credentials inside ignored `.local`. |
| MIGRATION_DATABASE_URL, DATABASE_URL | Constructed by the launcher or Compose. Administrative privileges belong only to bootstrap and migration commands. |
| API_ORIGIN | Build-time reverse proxy destination. Native default is loopback and the Docker build uses the internal API service. |
| REDIS_BROKER_URL, NEO4J_URI, QDRANT_URL | Worker broker and service verification addresses. The latter two default to Compose hostnames. |

## 4. Current HTTP surface

| Method and path | Purpose |
| --- | --- |
| GET /api/v1/health/live | Liveness and GitHub configuration flag |
| GET /internal/ready | Internal PostgreSQL role and RLS check |
| GET /api/v1/openapi.json | Generated route contract |
| GET /api/v1/auth/github/start | One-time state and S256 PKCE. Optional destination limited to / or /dashboard. |
| GET /api/v1/auth/github/callback | Exchange code, bind identity and rotate the session |
| GET /api/v1/me | Current personal workspace and CSRF token, or 401 |
| POST /api/v1/auth/logout | Validate Origin and X-CSRF-Token, delete session, expire cookie |
| GET /api/v1/github/installations | Page of readable installations for the current user |
| GET /api/v1/github/installations/{id}/repos | Page of permitted repository names, IDs and visibility |

## 5. Project map

- `apps/web` holds the App Router shell, themes, access view, query client, production Dockerfile and component tests.
- `apps/backend` holds request handlers, typed settings, the GitHub adapter, session management, PostgreSQL scope handling, migrations, worker configuration and integration tests.
- `services/inference` isolates the pinned CPU model compatibility check from the API environment.
- `evaluation` contains the frozen split, first 20 preliminary questions, source digests, rubric and validator.
- `scripts` and `compose.yaml` support native and container workflows. `.github/workflows/foundation.yml` defines CI. Model downloads in CI require manual workflow dispatch.

Never commit local credentials, database directories or model caches. There are no fabricated benchmark results. See the [phase ledger](docs/project-state.md) before starting another phase.
