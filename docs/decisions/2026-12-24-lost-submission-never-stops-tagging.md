---
summary: "Owner ruling 2026-12-24: a provider submission with an unknown outcome never stops tagging; small duplicate charges are accepted."
kind: decision
status: current
read-when: changing how lost, ambiguous or unfinished AI submissions are held, retried or released
---

# A lost submission never stops tagging

**Date:** 2026-12-24, about 3:22 PM EST. One submission with an unknown outcome had stopped the tagging of new files since December 17 ([#2091](https://github.com/u2giants/popdam3/issues/2091)). Albert approved restarting it and adding an alert, and said: "why would it not tag new files because of a fear of double-tagging old ones? that behavior has to stop."

- One submission with an unknown outcome may set aside only its own files, for at most 30 minutes. They are then retried automatically.
- It never blocks a whole job, a lane, or a provider account.
- Results are still never applied to the wrong file.
- A small duplicate charge is accepted. This replaces the earlier rule "automatic resubmission is forbidden".

How it works: [Bulk jobs](../BULK_JOBS.md#explicit-asset-lists).
