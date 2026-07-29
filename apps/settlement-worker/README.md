# settlement-worker

Consumer side: inbox deduplication by `message_id`, exponential retry with jitter,
DLQ after N attempts. Later the saga orchestrator for `authorize -> capture -> settle`.

**Created in S5**, extended in S6.
