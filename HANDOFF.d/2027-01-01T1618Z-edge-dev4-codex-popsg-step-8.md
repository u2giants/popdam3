---
summary: "Resume PopSG Step 8 after the sample, with automatic tagging and acceptance checks outstanding."
kind: handoff
status: open
read-when: Verifying the forward-only PopSG vision tagging rollout.
issue: 2843
repo: u2giants/popdam3
owner: review-fix/2843
---

# PopSG Step 8

## 0. Owner review
Albert must review the frozen sample for at least 90% visual/Character accuracy and zero cross-Licensor leaks. [Q43](https://github.com/u2giants/popdam3/blob/main/docs/decisions/2027-01-01-popsg-vision-tagging-uses-muse-ember-forward-only.md) already settled the model and excluded bulk re-tagging.

## 1. Application
PopSG is the style guide library at https://sg.designflow.app. Its Railway worker tags artwork for staff.

## 2. Goal
Finish the forward-only Muse Ember 1.1 rollout. PR #2842 closed the plan before Step 8 passed.

## 3. Current state
Resume at the [plan’s Step 8 evidence](https://github.com/u2giants/popdam3/blob/main/plan_popsg_prompt_alignment.md#phase-2-closeout-evidence). Steps 1–7 are complete. The plan records the private archive and checksums for the 60 completed files.

## 4. First action
Automatic tagging was restored by removing the setting. Check live state and reapply the Step 8.1 hold before continuing. This documentation repair changed no live settings.

## 5. Model verification
Record the POP Admin Portal’s automatic `vision_tagging` assignment separately from the administrator run. Both must show `meta-direct/muse-ember-1.1`.

## 6. Search
Investigate the existing `cha-024` miss. Repeat the same scored cases until both PopSG surfaces meet baseline and reach 65/65. Demonstrate retrieval of updated sample tags through live PopSG. Keyword search excludes picture tags by design (#1499).

## 7. Sample review
Use the frozen evidence for owner review. Character exact match was 49/60. The 786 saved links and zero observed leaks alone cannot establish acceptance.

## 8. Constraints
Keep `vision-v2`. Never expand the sample or start a library re-tag. Keep private evidence out of Git.

## 9. Completion
Record the live results and owner review in Step 8. Clear sample configuration and restore automatic tagging only once all checks pass. Follow Step 8.5 to close the plan and remove this handoff.
