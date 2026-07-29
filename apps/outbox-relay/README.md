# outbox-relay

Drains the `outbox` table with `SELECT ... FOR UPDATE SKIP LOCKED` and publishes to
the broker. Several relays run concurrently without stepping on each other.

**Created in S4.**
