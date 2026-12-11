---
summary: "Observed (uncontrolled) Luna High vs Luna Extra High effort comparison during the #4297 review recovery, 2026-10-14; decision: High is the default for bounded mechanical work"
kind: bakeoff
status: done
read-when: choosing a reasoning-effort level for bounded mechanical shared-db work
---

# Luna High vs Luna Extra High — review recovery #4297 (October 14, 2026)

Source: moved from `plan_review_recovery_4297.md` §14 on 2026-12-11.

- **Compared:** Luna High vs Luna Extra High (two lanes each).
- **Sample:** the #4297 reviewer failure-accounting recovery lanes (not identical work per lane).
- **Decision:** High is the default for scoped mechanical work; no controlled benefit shown for Extra High.

## Observations

The original delegation split two Luna High and two Luna Extra High lanes, but the lanes covered different work and did not expose comparable token or cost measurements. That is not a controlled effort-level comparison. The follow-through used Luna High for CI diagnosis, reconciliation, independent audit and live-proof preparation. High found a concrete historical carried-slot replacement defect after initial reconciliation, and supplied a bounded repair with behavioral regression coverage. Extra High therefore has no demonstrated advantage on this job; High is the default for scoped mechanical work, with coordinator decisions and independent formal review retained. A stronger effort setting should be selected only when a comparable task shows fewer material errors or less coordinator correction at an acceptable measured cost. These observations do not establish a general speed or quality ranking.
