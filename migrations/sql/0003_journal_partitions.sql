-- 0003_journal_partitions.sql
--
-- The journal grows for as long as a customer keeps evidence, and every query against
-- it is bounded by time (an audit window, a task's entries, a retention sweep). So it
-- is partitioned by month: retention becomes DROP PARTITION rather than a long DELETE,
-- and a 400-day export never scans years of history.
--
-- Run this before volume grows. It rebuilds the table, so it takes a lock proportional
-- to the data already present; on an empty or small install it is instant.

-- The old table keeps its constraint and index names, which the partitioned table
-- needs, so rename them out of the way first. The old table is dropped at the end of
-- this migration; the renames exist only so both can coexist while rows are copied.
ALTER TABLE journal RENAME TO journal_unpartitioned;
ALTER TABLE journal_unpartitioned
    RENAME CONSTRAINT pk_journal TO pk_journal_unpartitioned;
ALTER TABLE journal_unpartitioned
    RENAME CONSTRAINT uq_journal_workspace_id_task_id_seq TO uq_journal_unpartitioned_seq;
ALTER INDEX IF EXISTS ix_journal_task RENAME TO ix_journal_unpartitioned_task;
ALTER INDEX IF EXISTS ix_journal_idempotency RENAME TO ix_journal_unpartitioned_idem;
ALTER INDEX IF EXISTS ix_journal_type_created RENAME TO ix_journal_unpartitioned_type;
ALTER INDEX IF EXISTS ix_journal_drill RENAME TO ix_journal_unpartitioned_drill;

CREATE TABLE journal (
    id BIGSERIAL NOT NULL,
    workspace_id VARCHAR(64) NOT NULL,
    task_id VARCHAR(64) NOT NULL,
    seq INTEGER NOT NULL,
    type VARCHAR(40) NOT NULL,
    line_id VARCHAR(64),
    idempotency_key VARCHAR(64),
    intent_id VARCHAR(64),
    work_order_id VARCHAR(64),
    drill_id VARCHAR(64),
    actor_id VARCHAR(64),
    tool VARCHAR(100),
    target VARCHAR(300),
    payload JSONB NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    prev_hash VARCHAR(64) NOT NULL,
    entry_hash VARCHAR(64) NOT NULL,
    cost_usd NUMERIC(18, 6) NOT NULL,
    amount_usd NUMERIC(18, 6),
    is_drill BOOLEAN NOT NULL,
    redacted_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    CONSTRAINT pk_journal PRIMARY KEY (id, created_at),
    -- The sequence is unique per task, which is what stops two writers forking a chain.
    CONSTRAINT uq_journal_workspace_id_task_id_seq
        UNIQUE (workspace_id, task_id, seq, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX ix_journal_task ON journal (workspace_id, task_id, seq);
CREATE INDEX ix_journal_idempotency ON journal (workspace_id, idempotency_key);
CREATE INDEX ix_journal_type_created ON journal (workspace_id, type, created_at);
CREATE INDEX ix_journal_drill ON journal (workspace_id, is_drill);

-- Create the partition a timestamp belongs to, if it does not exist yet. Called by the
-- maintenance job each month and by the writer as a safety net.
-- `SET search_path FROM CURRENT` pins the schema this migration ran in into the
-- function, so the partitions it creates always land beside the journal it belongs to
-- rather than wherever a later caller's search_path happens to point.
CREATE OR REPLACE FUNCTION muster_ensure_journal_partition(at timestamptz)
RETURNS text LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    start_at date := date_trunc('month', at)::date;
    end_at date := (date_trunc('month', at) + interval '1 month')::date;
    name text := format('journal_%s', to_char(start_at, 'YYYY_MM'));
BEGIN
    IF to_regclass(name) IS NULL THEN
        EXECUTE format(
            'CREATE TABLE %I PARTITION OF journal FOR VALUES FROM (%L) TO (%L)',
            name, start_at, end_at
        );
        EXECUTE format('GRANT SELECT, INSERT ON %I TO muster_app', name);
        EXECUTE format('GRANT SELECT ON %I TO muster_readonly', name);
    END IF;
    RETURN name;
END
$$;

-- Drop whole months once they are past the retention window. Evidence a customer has
-- committed to keeping lives in their export, not only in the live table.
CREATE OR REPLACE FUNCTION muster_drop_journal_partitions_before(cutoff date)
RETURNS integer LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    partition record;
    dropped integer := 0;
BEGIN
    FOR partition IN
        SELECT c.relname AS name
        FROM pg_class c
        JOIN pg_inherits i ON i.inhrelid = c.oid
        JOIN pg_class parent ON parent.oid = i.inhparent
        WHERE parent.relname = 'journal'
          AND c.relname < format('journal_%s', to_char(cutoff, 'YYYY_MM'))
    LOOP
        EXECUTE format('DROP TABLE %I', partition.name);
        dropped := dropped + 1;
    END LOOP;
    RETURN dropped;
END
$$;

-- This month, next month, and the month the existing rows came from.
SELECT muster_ensure_journal_partition(now());
SELECT muster_ensure_journal_partition(now() + interval '1 month');

DO $$
DECLARE
    moment timestamptz;
BEGIN
    FOR moment IN
        SELECT DISTINCT date_trunc('month', created_at) FROM journal_unpartitioned
    LOOP
        PERFORM muster_ensure_journal_partition(moment);
    END LOOP;
END
$$;

INSERT INTO journal (
    workspace_id, task_id, seq, type, line_id, idempotency_key, intent_id,
    work_order_id, drill_id, actor_id, tool, target, payload, payload_hash,
    prev_hash, entry_hash, cost_usd, amount_usd, is_drill, redacted_at, created_at
)
SELECT
    workspace_id, task_id, seq, type, line_id, idempotency_key, intent_id,
    work_order_id, drill_id, actor_id, tool, target, payload, payload_hash,
    prev_hash, entry_hash, cost_usd, amount_usd, is_drill, redacted_at, created_at
FROM journal_unpartitioned;

DROP TABLE journal_unpartitioned;

ALTER TABLE journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON journal;
CREATE POLICY tenant_isolation ON journal
    USING (workspace_id = muster_current_workspace())
    WITH CHECK (workspace_id = muster_current_workspace());
GRANT SELECT, INSERT ON journal TO muster_app;
GRANT SELECT ON journal TO muster_readonly;
GRANT UPDATE (payload, redacted_at) ON journal TO muster_migrator;
