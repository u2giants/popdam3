---
issue: 2347
status: OPEN
owner: unassigned; pick up from issue 2347
---

# Live proof: a file tagged before it joins a product gets its character links

## 0. Business decisions only the owner can make

None. The sweep of sections 1 to 9 found no open owner question.

## 1. What this application is

PopDAM is POP Creations' library of product artwork files. AI tagging names the characters in each picture.
A character name becomes a real link only when the file belongs to a product (a "style group") with a known licensor.

## 2. What we set out to do, and why

[Issue 2347](https://github.com/u2giants/popdam3/issues/2347): files tagged before they joined a product never got
their character links, so character search missed them. Two parts: a fix for new files, and filling in the 560 older files.

## 3. Current state (December 25, 2026, 12:55 PM EST)

- **Fix for new files: live since 4:09 AM EST, December 25.** After the nightly product rebuild, a step adds the links.
  Pull requests [2428](https://github.com/u2giants/popdam3/pull/2428) and [2431](https://github.com/u2giants/popdam3/pull/2431), both merged.
  Code: [late-join-characters.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/late-join-characters.ts),
  tests: [late-join-characters.test.ts](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/late-join-characters.test.ts).
- **The 560 older files: done.** 443 have links (724 links), 84 show no listed character, 33 had only unsure picks and
  stay without a link. All verified live. [Result](https://github.com/u2giants/popdam3/issues/2347#issuecomment-8070827674).
- **Not proved: the fix working on a real new file.** At 12:53 PM EST no file had been tagged since the release, so
  there was nothing to prove it on. The last nightly rebuild ended 1:53 AM EST, before the release.
- The nightly check ran only inside the closed session. Nothing checks this automatically now.

## 4. What did not work

- The first release used every name marked as a character. It would have linked names from half-saved tagging, so 2431
  narrowed it to tags whose evidence holds a `position N` entry, which only complete new taggings write. Older files
  have no such entry, so the step skips them by design. Do not use an older file as proof.
- Adding links for 17 files in one write hit the database time limit and saved nothing. Each link refreshes search
  records. Write one file at a time.

## 5. Root causes and key findings

- Tagging needs the product's licensor to match a character. A file with no product yet had none, and nothing retried.
- Some characters have two records with the same name. The backfill used the record the library already uses most.

## 6. Exact next steps

1. After a nightly rebuild (it ends about 2:00 AM EST) that follows new tagging, run the read-only query below.
   Dropbox `ai/popdam-character-links-2026-12-24/cross-licensor-149/prove2347.py` runs the same query and remembers
   which files were waiting. It worked if it returns rows.

   ```sql
   select a.id, a.ai_tagged_at, a.style_group_changed_at, g.licensor_name, g.is_licensed,
     (select count(*) from public.asset_characters x where x.asset_id = a.id) as links
   from public.assets a
   left join public.style_groups g on g.id = a.style_group_id
   where not a.is_deleted
     and a.ai_tagged_at > '2026-12-25 08:54+00'
     and exists (select 1 from public.asset_tags t where t.asset_id = a.id
                 and t.evidence @> '["named character"]' and t.evidence::text ~ 'position [0-9]');
   ```

2. **Pass:** one file with `ai_tagged_at` before `style_group_changed_at`, `links` above 0, and the same `ai_tagged_at`
   as before it was linked (so tagging did not run again). Open its picture and confirm the characters.
3. **Fail:** a file that joined a licensed product before the last rebuild still has 0 links. First check that its
   character names belong to that licensor; if they do, the step has a fault.
4. **No rows:** no complete new tagging has happened yet. Run it again after the next night with new tagging.
5. On a pass, comment on issue 2347 with counts only, close it, and delete this file.

## 7. Constraints and gotchas

- The repository is public: no character names, item numbers or file names in issues, commits or pull requests.
- The check is read-only. Any change to live data needs Albert's yes.
- Times in the database are UTC; quote EST to people.

## 8. Access and environment

- Database password: 1Password vault `vibe_coding`. See [AGENTS.md](https://github.com/u2giants/popdam3/blob/main/AGENTS.md). The Dropbox script reads it from the variable `PGPASSWORD`.
- Private records are in the same Dropbox folder: `issue-2347-existing-files.md` (what was done and how to undo it),
  `before-560.json` (state before), `plan20c.json` and `plan540.json` (every link added).

## 9. Open questions and risks

- How soon a file is tagged before it joins a product is unknown, so the proof may take several nights.
- 122 of the 560 files had unsure picks left out. That was the approved rule, not a fault.
