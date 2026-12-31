# CLAUDE.md

Follow the project rules shared with Cursor:

- @.cursor/rules/default.mdc
- @.cursor/rules/karpathy-rules.mdc

## Layout

- `frontend/`: React + TypeScript (CRA), Observable Plot. See [frontend/README.md](frontend/README.md).
- `backend/`: FastAPI + PyPika SQL generation. See [backend/README.md](backend/README.md).
- `docs/`: user manual (Zensical, configured in `mkdocs.yml`). `doc/plans/`: design notes and open items per feature.

## Commands

Run from the repository root.

| Task | Command |
| --- | --- |
| Install dependencies | `make setup-dev` |
| Dev servers (frontend :3000, backend :8010) | `./dev.sh` |
| All tests | `make test` |
| Frontend tests, one area | `cd frontend && CI=true npm test -- --watchAll=false <path or name>` |
| Backend tests, one area | `cd backend && .venv/bin/python -m pytest tests/unit/<path>` |
| Frontend lint | `make lint` |
| Frontend type check | `cd frontend && npx tsc --noEmit` |
| Import cycles (CI gate) | `cd frontend && npm run check:cycles` |

- `npm test` without `CI=true` and `--watchAll=false` stays in watch mode.
- Use `backend/.venv`, never the system Python.
- The dev servers are usually already running. Don't stop or restart them.

## When the environment breaks

If `node`, `npm`, Python or a dev server fails for a reason unrelated to the
change, stop and ask. Don't look for workarounds and don't touch system tools
such as Homebrew.
