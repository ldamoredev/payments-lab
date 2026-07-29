# psp-simulator

The fake PSP. The most important piece after the ledger: without it the resilience
slices are decorative.

Must be able to: inject configurable latency, fail at a configurable rate, time out
without answering, return 500 *after* having charged, and duplicate callbacks.

**Created in S6.**
