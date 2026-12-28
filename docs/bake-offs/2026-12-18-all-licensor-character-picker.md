---
summary: Round two of the character picker, all licensors; Gemini Decision 2 is best, about 92% exact once the licensing team corrected the answer key.
kind: decision
status: current
read-when: choosing a model to identify licensed characters in artwork, or pre-filling Characters on new licensed styles
---

# All-licensor character picker (2026-12-18, round 2)

**Question:** what is the cheapest decision model that picks a design's characters exactly right 95% of the time?
Albert set the goal and named the candidates. On 2026-12-18 he widened it from Marvel to every licensor. The use
is to pre-fill Characters on new licensed styles, with a person checking uncertain ones.

This replaces the [Marvel-only first round](2026-12-18-marvel-character-picker.md).
Issue: [#2004](https://github.com/u2giants/popdam3/issues/2004).

> **Corrected 2026-12-24.** The licensing team checked the answer key. Gemini Decision 2 is still the best, but it
> scores about 92%, not 95%. No setup reaches the 95% goal. The figures from here to "Method" use the old,
> unchecked key; see [Check by the licensing team](#check-by-the-licensing-team-2026-12-24).

## Result on held-out designs

201 designs holding 456 characters, none used for tuning. Settings were frozen before the first held-out call.
"Exact" means every character found and nothing extra. Cells show run 1 / run 2.

| Setup | Type | Exact of 201 | Characters found | Wrong picks | Same answer twice | p50 s | p95 s | USD per 1,000 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Gemini Decision 2** | decision | **192 / 191** (95.5% / 95.0%) | 99.1% / 98.9% | 6 / 6 | 199 | 0.9 / 0.9 | 2.0 / 2.1 | 0.22 |
| Two steps: Liquid, then Gemini if unsure | decision | 189 / 190 (94.0% / 94.5%) | 98.9% / 98.9% | 9 / 8 | 199 | 0.3 / 0.4 | 2.1 / 1.7 | 0.10 |
| GLM 5.3 Flash | LLM | 189 / 185 (94.0% / 92.0%) | 97.6% / 97.4% | 6 / 11 | 177 | 0.9 / 0.9 | 3.5 / 2.6 | 0.12-0.13 |
| Muse Ember 1.1 | LLM | 186 / 183 (92.5% / 91.0%) | 98.7% / 97.6% | 21 / 25 | 182 | 1.2 / 1.3 | 5.4 / 5.9 | 0.20-0.22 |
| Liquid D1.3 Ultra alone | decision | 171 (one run) | 94.1% | 27 | | 0.4 | | 0.06 |
| SubQ Snap 1.3 alone | decision | 164 (one run) | 88.8% | 37 | | 0.5 | | 0.07 |

No setup in the table returned an error.

| Exact by type, run 1 / run 2 | Marvel (68) | Other licensors (133) | None shown (20) | One (95) | Several (86) |
|---|---:|---:|---:|---:|---:|
| Gemini Decision 2 | 66 / 66 | 126 / 125 | 20 / 20 | 92 / 92 | 80 / 79 |
| Two steps | 63 / 64 | 126 / 126 | 19 / 19 | 93 / 93 | 77 / 78 |
| GLM 5.3 Flash | 64 / 61 | 125 / 124 | 20 / 20 | 94 / 92 | 75 / 73 |

Gemini by licensor, exact, run 1: Marvel 66/68, Disney 40/41, Warner 31/34, NBCUniversal 19/21, Star Wars 10/10,
Viacom 8/8, Sega 5/5, Care Bears 3/3, Paw Patrol 3/3, Strawberry Shortcake 2/3, Peanuts 2/2, One Piece 2/2,
Sesame Street 1/1. Run 2 differed by one Care Bears design. Most licensors have too few designs to judge alone.

**How sure is this?** The two runs use the same designs, so they are one measurement, not two. 192 of 201 has a 95% confidence interval of about 92% to 98%. One or two changed
designs would put Gemini just under 95%. The gaps between the top three are small. Gemini's clearest lead is on
several-character art and repeatability.

## Decision

- **Recommended:** Gemini Decision 2. It scored best in both runs. (Its 95% did not survive the 2026-12-24 key check.)
- **Cheaper, just short:** the two-step setup costs under half as much and missed the target by one or two
  designs. At a few thousand styles a year, the difference is under a dollar.
- **Person check:** flag a design when any character scores from 0.20 up to 0.95. That flagged 33 of 201
  held-out designs, and 166 of the other 168 were exactly right. It caught 7 of the 9 wrong designs in run 1 and 8 of 10 in run 2. This band was compared on both halves, so confirm it on new designs.
- **Nothing in production changed.**

## What made the difference

Scores are exact designs of 201 on the tuning half, at each setup's best cutoff.

| Change | SubQ | Liquid | Drex | Gemini |
|---|---:|---:|---:|---:|
| Full instruction repeated in every question | 163 | 164 | | 188 |
| Instruction stated once, short questions | 162 | 169 | 156 | 189 |
| Plus all candidate names listed once | 160 | 167 | 160 | 195 |
| Plus "not a look-alike" wording | 164 | 163 | 158 | 195 |
| Plus minimal question ("Elsa shown?") | 159 | 170 | | 195 |
| Plus a written description of each character | 162 | 169 | | |
| Plus a larger picture (1,400 px) | 167 | 172 | | |
| Item description left out | 156 | 162 | | 186 |

- Property lists cut the questions from 96 to about 22 a design. Stating the instruction once cut SubQ's cost
  from $0.38 to about $0.05 per 1,000.
- Smaller pictures did not lower Gemini's cost. It charges about 1,220 tokens per design plus about 47 per character.
- Gemini refuses `multi_choice`. It accepts yes/no, single-choice and score questions.
- Not tried: one question per look-alike family, counting first, picture tiles, score questions and a cutoff per character. The target was met first.
- ScaleDown was not rerun. It was the slowest, dearest and least accurate decision model in round 1.

## Second opinions

Gemini Neon High agreed with the recommendation and reasoned from the totals only. It warned that one or two key
corrections would drop Gemini below 95%, and that live character lists are a larger risk than the model. Its
suggested routing (send group art and description mismatches straight to Gemini) was simulated on the tuning
half and did not beat the simpler two-step rule.

GLM-5.4 also picked Gemini alone and advised against the two-step setup. Its verdict was "revise": call the result the
best measured, not a proven 95%; publish scores by licensor; and report how many wrong designs the person check catches.
All three are done above. It also suggested routing by design type, which the same simulation did not support.

## Before adoption

1. **Character lists.** Most non-Marvel properties have few or no usable characters stored. A character missing
   from its property's list can never be picked. This is the largest gap.
2. **A person should check a sample of the answer key,** ideally Ilona or Laura: every design a model got
   wrong, plus about 50 that every model got right.
3. **Wire it in** with the two-sided person check above and run it beside current practice before relying on it.

## Method

- **Sample:** 402 designs: the 136 scored Marvel designs from round 1, plus 266 new ones. New ones: Disney 83,
  Warner 67, NBCUniversal 41, Star Wars 21, Viacom 16, Sega 10, Peanuts, One Piece, Strawberry Shortcake, Care
  Bears and Paw Patrol 5 each, Sesame Street 3. Properties were sampled by the square root of their size, with near-duplicate pictures removed.
- **Excluded:** four new designs with a blank or wrong picture or filed under the wrong property. Properties built on real people or with
  no characters were not sampled: WWE, JoJo Siwa, Friends, The Office, Scarface, Game of Thrones, NASA and
  Coca-Cola. They are untested.
- **Split:** 201 tuning and 201 held-out, balanced by property and by none, one or several characters.
- **Candidate lists (test only):** non-Marvel lists were written by Claude for this test. Marvel lists are the
  licensing team's green rows plus each property's obvious cast. Green rows alone left out 64 of 400 shown
  characters. With the additions, 5 of 971 characters across the sample fall outside their list and count as misses.
- **Answer key:** labeled by Claude Opus 5.5 from the pictures before any model in this round ran. No person
  had checked it then; the licensing team corrected it on 2026-12-24. It was not changed after results were seen, even where several models agreed against it.
  Doubtful characters count neither way.
- **Input:** the PopDAM thumbnail, property and item description. Descriptions often name the character.
- **Routes:** `google/gemini-decision-2`, `liquid/d1.3-ultra` and `nace-ai/drex-max-v2` on OpenRouter
  `/api/alpha/decisions`; `subq-snap-1.3` on SubQ `/v1/systemone`; `z-ai/glm-5.3-flash` and `meta/muse-ember-1.1`
  on OpenRouter chat with low reasoning. Hosts were not pinned.
- **Settings:** Gemini cutoff 0.86, all names listed once, question "NAME shown?". Two steps: Liquid first; if any
  score is from 0.40 up to 0.70, Gemini is asked about names Liquid scored 0.25 or more; otherwise Liquid's picks at 0.70 or more stand. Liquid alone is shown at 0.70.
- **Cost:** OpenRouter's reported charges. SubQ is its token count at its list price of $0.04 per million input tokens and $0 output.
- **Gemini Decision 2 access:** it now answers on the PopDAM key. The rule "DAM vision for ai tagging" was updated
  on 2026-12-18. This session changed no guardrail.
- **Free models:** Gemma 4 31B free returned 429 and Nemotron 3.5 Super VL free returned 503 on every design
  finished before the run was stopped (12 each). Neither could be scored.

## Check against real submissions (2026-12-19)

The saved Gemini answers were compared with the characters staff ticked on past Disney OPA submissions of the same
designs. 86 Marvel designs had a readable form (six more were cut short and left out). No model ran again.

| Compared | Exact match |
|---|---|
| Gemini with this record's answer key | 84 of 86 |
| Gemini with what staff ticked | 62 of 86 (72%) |
| This record's answer key with what staff ticked | 60 of 86 (70%) |

**72% is an agreement rate, not an accuracy figure.** The 24 mismatches were then checked one by one against the
picture, each under one main cause:

| Main cause | Designs |
|---|---|
| Model wrong: missed a character, or added one | 4 |
| Character in the art was not on the list the model was given | 4 |
| Form incomplete: cut off, blank, or only the main character ticked | 8 |
| Form ticked characters that are not in the art, usually the whole team or the property's hero | 4 |
| Saved picture does not show the art (blank plate, or too small) | 4 |

- Where the form and picture can both be used, the model matched 62 of 70 (89%). Counting only the model's own
  errors it is 62 of 66 (94%). One AI session judged the causes by eye, so neither number is proof.
- All four model errors were on designs the 0.20 to 0.95 band already sends to a person. (Corrected 2026-12-20:
  one design first counted as a model error was a list gap.)
- The list gaps were mostly guest characters (for example Hulk on a Spider-Man cover). The model cannot flag a name it
  was never offered, so these are silent misses.
- The answer key was wrong on at least one of the 24 too: it also missed a guest villain. That is why people check it.

**Until people have checked the answer key, every pre-filled character must be confirmed by a person, even when the
model is sure.**

Ilona and Laura were sent 141 pictures to check on 2026-12-19: the 91 designs that at least one model missed and 50
that every model got right. The scores above will be redone from their answers.

## Re-test on wider Marvel lists (2026-12-20)

**Why:** the live lists offered only the licensing team's picks, so a Spider-Man design could not name Hulk.

**How it is scored now.** Only main characters count. Source, Albert Hazan (owner), 2026-12-20: "missing ancillary
characters that are hard to see is fine. you can drop those. i think marvel mainly wants to know the main characters
in the art when we submit." and, on a visible character that was never offered to the model, "that's a problem."

**The new list:** licensing picks, then common guest stars from past forms (ticked on at least three Marvel styles),
then the property's scraped portal characters. Costume and name variants fold into one character. A scraped list over
60 names is cut to names staff have used. Offering every scraped name was tried first: it found fewer characters,
because rare names ("Masked Marvel", "Superior Spider-Man") drew false maybes, and it flagged twice as many designs.

| Marvel designs, Gemini Decision 2 | Live list before | Wider list |
|---|---|---|
| Fully right, the 70 designs with a usable form and picture | 60 | **69** |
| Flagged for a person, same 70 | 11 | 16 |
| Wrong with no flag, same 70 | 5 | **0** |
| Fully right, all 136 Marvel designs | 101 | **133** |
| Main characters found, all 136 | 328 of 425 | **422 of 425** |
| Wrong picks, all 136 | 0 | 0 |
| Flagged, all 136 | 38 | 58 |
| Cost per 1,000 designs | $0.18 | $0.55 |

- Two settings changed with it. The prompt now asks for the main characters, and the maybe band starts at 0.50
  instead of 0.20. On the 266 non-Marvel designs (lists unchanged) the change gave 259 fully right instead of 255,
  3 wrong picks instead of 6, 58 flagged instead of 59, and 1 wrong design with no flag both times.
- Most new flags are the rule working: a character not on the licensing team's list always goes to a person.
- **Limit:** 30 characters the old lists could not name were added to the answer key after seeing the new picks, each
  checked against the picture by one AI session. No person has checked the key, so treat "0 wrong picks" as
  "none found", not as proof. The Black Panther in Avengers Doomsday art is Shuri, and either name counts as right.
- **Guest stars:** past forms usually file the whole design under Marvel Universe when a guest from another family
  appears. The person is told so.

**Live since 2026-12-20, 2:58 PM EST.** All 92 new licensed styles were asked again; none had been confirmed by a person.
The 15 of 16 Marvel styles that show a character now name the right main ones, checked by eye. Eight Avengers Doomsday
styles had no characters to choose from before. Seven now do, and the eighth shows only text. Most Marvel styles
(14 of 16) still go to a person, because Doomsday, Venom and guest characters are not on the licensing team's list.

## Check by the licensing team (2026-12-24)

Ilona and Laura answered all 141 pictures. They agreed with the answer key on 126 and corrected 15. The saved model
answers were scored again with their corrections. No model ran again.

| Held-out 201 designs, exact, run 1 / run 2 | Old key | Licensing team's key |
|---|---:|---:|
| **Gemini Decision 2** | 192 / 191 | **185 / 184** (92.0% / 91.5%) |
| Two steps: Liquid, then Gemini if unsure | 189 / 190 | 183 / 184 |
| GLM 5.3 Flash | 190 / 186 | 184 / 181 |
| Muse Ember 1.1 | 186 / 184 | 180 / 179 |
| Liquid D1.3 Ultra alone | 171 | 167 |
| SubQ Snap 1.3 alone | 158 | 153 |

The rescoring script reproduces the published old-key figures for Gemini, the two steps and Liquid. It differs for GLM
(published 189 / 185), Muse (186 / 183) and SubQ (164), because it folds name variants differently.

- **The live setup** (wider Marvel lists, maybe band from 0.50) gets 376 of all 402 designs right (93.5%): 120 of 136
  Marvel and 256 of 266 others. It finds 973 of 995 characters, adds 23 wrong ones, and flags 95 designs. **Nine wrong
  designs carried no flag.** This includes the tuning half, so it is not a clean held-out figure.
- On the 141 checked designs alone it gets 119 right (84%). Those were picked because models missed them, so 84%
  is not the everyday rate.
- Every model had agreed with the old key on 60 of the checked designs. The team corrected 3 of them, so agreement
  between models is not proof.
- Most corrections were guest characters the key had missed. Some were rulings on a body part or prop shown alone.
- **Limit:** 261 designs have still not been checked by a person. If they hold errors like those 3 in 60, the true
  score is lower.

**Decision:** keep Gemini Decision 2. Every suggestion stays confirmed by a person until accuracy reaches 95%.

## Can it tell a movie poster or photograph from other art? (2026-12-28)

**Decision: no. Nothing was built.** The licensing team uses the "As Portrayed By Robert Englund" entry for Freddy
Krueger when the art is a movie poster or features photography of the character
([rule](https://github.com/popcre/shared-db/blob/main/docs/business-rules/licensing-master-data.md#freddy-krueger-and-venom-which-submission-character-entry)).
The live model was asked about all 41 PopDAM pictures of related designs, with two added questions: "Is the artwork a
movie poster?" and "Is Fred Krueger shown as a photograph of the actor, rather than drawn, painted or a silhouette?"
A design switched to the actor entry when either scored 0.86 or more.

- Eight pictures have a known answer from the licensing team. The three plain ones stayed plain, but only **2 of the 5**
  actor ones switched. The other three are treated photographs that look like one the team files as plain.
- Of the five designs that switched, **three show the 2010 film's poster**, where another actor played Freddy. Robert
  Englund's name would be wrong there.
- One poster passed on one product (0.90) and failed on another (0.74).
- The team's rule asked as one question scored 0.92 on a design the team files as plain.

Two full runs gave the same five switches. The plain entry stays the suggestion and a person changes it.

## Evidence archive

The licensing team's answers and the rescoring script are in
`Dropbox/ai/bake-offs/popdam3/2026-12-24-character-picker-staff-rescore.zip`, SHA-256 starting `3597d670d05b9f55`.


`Dropbox/ai/bake-offs/popdam3/2026-12-18-all-licensor-character-picker-r2.zip` (migrated from 1Password `vibe_coding` document `cbhdwanbxd5oqvd7yzf5gaeqji` on 2026-12-21). The 70-file zip has a SHA-256 starting `0e6de87c70c3d7b1`. It
holds the harness, sample, lists, answer key, split, frozen settings and raw results. Integrity and digest
were verified. It contains no artwork files or keys. The Marvel pictures' sample file is in the round 1 archive.

The wider-list re-test (raw scores, lists, scoring scripts) is in the private Dropbox folder "Character check", file
`wider-marvel-list-retest-2026-12-20.zip`, SHA-256 starting `995d6af5f6c9253c`. It contains no artwork or keys.

The 2026-12-28 poster and photograph test (scripts, scores) is in
`Dropbox/ai/bake-offs/popdam3/2026-12-28-krueger-poster-photo-test.zip`, SHA-256 starting `885f499278125ef1`. It contains
no artwork or keys.
