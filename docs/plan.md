# Python LangGraph Plan: Daily Briefing Multi-Agent Pipeline (Apps Script + LangGraph)

## Summary

Keep Gmail collection + deterministic cleanup in **Google Apps Script**, then run a **Python** LangGraph worker (scheduled via local cron/VM) that: loads cleaned newsletters from a Google Sheet, extracts **multi-topic** structured JSON per newsletter, de-duplicates/merges topics across the day with provenance, generates a <15-min audio-first script, and writes statuses/artifacts back to the Sheet with retry-safe `message_id` idempotency.

## Key Interface / Schema Decisions

- Unique key: `message_id` (idempotent across all steps).
- Stored per message: `raw_content`, `clean_content`, plus `status`, `error`, timestamps, and extraction outputs.
- LLM input: **only** `clean_content`.
- LLM output schema (validated in Python with Pydantic):
  ```json
  {
    "topics": [
      {
        "title": "short topic title",
        "summary": "2-4 sentence explanation",
        "key_facts": ["fact 1", "fact 2"]
      }
    ],
    "overall_summary": "short newsletter-level recap",
    "confidence": 0.0
  }
  ```

## Epic A - Apps Script Ingestion (minimal + idempotent)

### Story A1 - Stop truncating body text [COMPLETED]

- Removed truncation and now reads full `msg.getPlainBody()` into `raw_content` when it fits Sheets cell limits.
- For oversized bodies, content is stored losslessly in Drive (`.txt`) and referenced via `source_ref`.
- No body truncation is performed.

### Story A2 - Keep only required fields [COMPLETED]

- Ingestion payload fields are limited to `message_id`, `received_at`, `from`, `subject`, `raw_content`.
- `html_body` and `newsletter_id` are not stored.

### Story A3 - Add statuses and traceability columns [COMPLETED]

- Added columns: `clean_content`, `status`, `error`, `updated_at`, `source_ref` (plus required base fields).
- New rows are initialized with `status=collected` and `updated_at=<now>`.
- Message-level ingestion errors are captured with `status=failed` and populated `error`.
- Allowed statuses: `collected`, `cleaned`, `extracted`, `clustered`, `scripted`, `failed`.

## Epic B - Deterministic Cleanup in Apps Script (pre-LLM)

### Story B1 - New cleanup module (new file) [COMPLETED]

- Added `emailCleanup.js` with exported `cleanEmailText(rawContent)`.
- Deterministic cleanup only (no LLM/external calls).

### Story B2 - Cleanup rules (order-preserving) [COMPLETED]

- Added ordered deterministic pipeline: whitespace normalization -> reply/forwarded strip -> noise block filtering -> trailing signature strip -> final normalization.
- Added rule-based removal for unsubscribe/manage preferences/privacy/legal/tracking/footer fragments and forwarded/reply headers.
- Added promo/sponsor/ad block filtering with conservative guardrails to preserve meaningful paragraphs and sequence.

### Story B3 - Write `raw_content` + `clean_content`; advance status [COMPLETED]
- Ingestion now always writes `raw_content` when retrieval succeeds, then computes/writes `clean_content` via deterministic cleanup.
- On cleanup success: `status=cleaned`, `error` cleared, `updated_at` set.
- On cleanup/read error: `status=failed`, `error` populated, processing continues for other messages.

## Epic C 鈥?Python Worker Foundation (LangGraph + LangChain)

### Story C1 鈥?Create Python worker project + entrypoint

- Add a Python package with a CLI entrypoint `briefing_worker` supporting `--run-date YYYY-MM-DD` (default 鈥測esterday鈥?in configured timezone).
- Dependencies: `langgraph`, `langchain`, `langchain-openai` (or equivalent), `pydantic`, Google Sheets client (`google-api-python-client` or `gspread`), plus logging.

### Story C2 鈥?Sheets adapter (read/write by `message_id`)

- Load rows for the `run_date` tab and select eligible messages by status.
- Upsert updates by `message_id` (never duplicate rows).
- Write run-level metrics to a `runs` tab (run_date, counts per status, timing, failures).

### Story C3 鈥?Graph state model (Pydantic)

- Define a shared state object containing: `run_date`, newsletters `{message_id, clean_content}`, per-message extractions, canonical topics, script, metrics, and errors.

## Epic D 鈥?Extract Topics per Newsletter (Map node, parallel)

### Story D1 鈥?Pydantic schema + strict JSON validation

- Implement `TopicExtraction` model (matches the schema) and parse/validate every model response.
- Record validation failures as `failed` for that message (do not block the run).

### Story D2 鈥?Prompting + structured output

- Prompt uses only `clean_content` (optionally includes `subject` for context).
- Run extraction per `message_id` with concurrency limits.
- Persist `extraction_json`, `model_confidence`, and computed `final_confidence`; set `status=extracted`.

### Story D3 鈥?Compute `final_confidence` (rules + model)

- Combine deterministic checks (schema validity, topic count, non-empty titles/summaries, key_facts density, internal consistency) with model-provided confidence into a single `final_confidence` (0鈥?).
- Low-confidence: log to a review tab/row; do not block.

## Epic E 鈥?Daily Aggregation & De-duplication (Reduce node)

### Story E1 鈥?Pool all extracted topics for the day

- Build a flat list of `(message_id, topic)` across all extracted newsletters.

### Story E2 鈥?Cluster similar topics (semantic + overlap)

- Use embeddings similarity plus title/fact overlap heuristics.
- Deterministic tie-breakers and stable ordering so reruns produce the same cluster structure for unchanged inputs.

### Story E3 鈥?Merge into canonical topics + provenance map

- Produce `canonical_topics[{canonical_topic_id, title, summary, key_facts, sources[]}]`.
- Persist provenance mapping `message_id -> canonical_topic_id` (and optionally topic-level provenance).
- Set message statuses to `clustered` once the day-level clustering artifacts are persisted.

## Epic F 鈥?Script Generation + QA/Revision Loop

### Story F1 鈥?Generate audio-first script from canonical topics

- Narrative order: biggest updates 鈫?secondary insights 鈫?closing 鈥渨atch next鈥?
- Enforce length budget ~1,700鈥?,000 words max.

### Story F2 鈥?QA gate node (code checks)

- Compute `metrics`: word_count, estimated minutes, repetition score, and simple coherence checks.
- If QA fails: run a constrained rewrite node to fix only the failing dimensions; cap revision attempts.

### Story F3 鈥?Persist outputs

- Write final script + metrics + canonical topics snapshot to a `script_<run_date>` (or equivalent).
- Mark messages as `scripted` once the script is successfully persisted.

## Epic G 鈥?Operational Reliability

### Story G1 鈥?Resume-safe execution

- Graph skips nodes for items already at/above the required status.
- Rerunning the same `run_date` is safe and does not duplicate work/artifacts.

### Story G2 鈥?Non-blocking error handling

- Per-message failures go to `failed` with `error`; the run completes for remaining messages.
- Low-confidence items are logged for review; the run still produces a script when enough signal exists.

## Test Plan (acceptance scenarios)

- Ingestion rerun: no duplicate `message_id`; content is not truncated.
- Cleanup: boilerplate removed; meaningful paragraphs preserved; deterministic output.
- Extraction: schema always validated; bad outputs don鈥檛 block; low-confidence is logged.
- Clustering: two newsletters on same story 鈫?one canonical topic with provenance to both.
- Script: <2,000 words; correct ordering; QA gate triggers rewrite when over budget.
- Resume: crash after extraction 鈫?rerun continues at clustering/script without re-extracting.

## Assumptions / Defaults

- Worker runs on a local cron/VM with `OPENAI_API_KEY` and Google credentials available.
- Google Sheet uses per-day tabs named `YYYY-MM-DD`; additional tabs are allowed for `runs`, `review`, and scripts/canonical topics.
- Deterministic cleanup remains in Apps Script as the source of truth before any LLM calls.
