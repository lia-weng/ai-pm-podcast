# briefing-worker

Python worker for the daily AI newsletter briefing pipeline.

## Repository Layout

- `briefing_worker/`: Python worker package and CLI entrypoint.
- `docs/plan.md`: implementation plan and epics.
- `pyproject.toml`: package metadata and console script config.
- `requirements.txt`: base dependency list.
- `senderQuery.js`, `emailCleanup.js`, `newsletterSenders.js`, `appsscript.json`: Google Apps Script ingestion and cleanup layer.

## Run From Repo Root

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e .
```

Run with default date (yesterday in configured timezone):

```powershell
briefing_worker
```

Run with explicit date:

```powershell
briefing_worker --run-date YYYY-MM-DD
```

Alternative module form:

```powershell
python -m briefing_worker --run-date YYYY-MM-DD
```

If `--run-date` is omitted, the worker defaults to yesterday in the configured timezone (`BRIEFING_TIMEZONE`, default `America/New_York`).

Optional timezone override (PowerShell):

```powershell
$env:BRIEFING_TIMEZONE = "America/Los_Angeles"
briefing_worker
```
