-- D1 budget (06.12): three queries on the translation queue read the whole
-- table every 5 min (~1.34M rows/day, 40% of NEWS reads; daily usage 68–72%).
-- The Editor also creates these at runtime (ensureJobs / ensureLatencyTable).
-- Database: NEWS. Additive and idempotent; rollback: DROP INDEX for each.
CREATE INDEX IF NOT EXISTS translation_jobs_state_updated ON translation_jobs(state, updated_ms);
CREATE INDEX IF NOT EXISTS translation_jobs_state_created ON translation_jobs(state, created_ms);
CREATE INDEX IF NOT EXISTS translation_latency_kind_discovered ON translation_latency(kind, discovered_ms);
