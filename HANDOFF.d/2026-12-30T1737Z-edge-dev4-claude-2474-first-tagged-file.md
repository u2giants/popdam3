---
issue: 2474
status: BLOCKED
owner: claude/issue-2474-handoff
summary: "Issue 2474: the product description fix is live. Only the first normally tagged file without a Style Group is left to check."
kind: ops
read-when: Closing issue 2474, or changing how AI tagging reads a product description
---

# HANDOFF: one proof left for issue 2474 (December 30, 2026, 12:40 PM EST, edge-dev4/claude)

## 0. Business decisions only the owner can make

None.

## 1. What this application is

[PopDAM](https://dam.designflow.app) is POP Creations' artwork library. A worker on Railway, from `apps/worker` in [popdam3](https://github.com/u2giants/popdam3), tags design files with a paid AI model. The database is Supabase; its structure is changed only in [shared-db](https://github.com/popcre/shared-db).

## 2. What we set out to do, and why

A file with a style number but no Style Group was tagged without its product description, because the worker read a schema that the database service does not expose. [Issue 2474](https://github.com/u2giants/popdam3/issues/2474) is finished when such a file is tagged with its description and no failing request is left.

## 3. Current state

- **Done:** the function `public.get_sku_human_description(text)`, service role only, is in production ([pull request 8677](https://github.com/popcre/shared-db/pull/8677)).
- **Done:** the worker uses it since December 30, 12:32 PM EST ([pull request 2745](https://github.com/u2giants/popdam3/pull/2745), commit `1be3ef1bf`).
- **Done:** a read-only check on live files, without calling a model ([evidence](https://github.com/u2giants/popdam3/issues/2474#issuecomment-8229192101)).
- **Waiting:** no file without a group has been tagged since the release.

## 4. What did not work

- Looking for a waiting file: the only untagged one with a picture is in a sort tier that the automatic check leaves out.
- `npm test` for the worker from a Windows prompt fails on its variables. Run the tests from Git Bash.

## 5. Key findings

- These files are rare: 6 were tagged in the 30 days before the release.
- A file in a group keeps using the group's stored description on purpose, so its wording did not change.
- A failed read is now logged as `ai-tag: prompt context not read`, with `product description`.

## 6. Exact next steps

1. Run `select id, ai_tagged_at from public.assets where style_group_id is null and sku is not null and ai_tagged_at > '2026-12-30 17:32:33+00'`. *Go on when it returns a file whose style number has a description.*
2. In the Supabase API log of that minute, find `POST /rest/v1/rpc/get_sku_human_description` answered 200. Check that no `GET /rest/v1/sku_human_description` came after the release. One query covers at most 24 hours.
3. Post both on issue 2474, close it, and delete this file. *Done when the issue is closed.*

## 7. Constraints

- Do not tag a file again for this proof: tagging is paid work.
- The repository is public: no style numbers, licensed names, staff names or secret values.
- Branch and pull request only. Never use `gh pr merge --auto` here: it merges without waiting for the checks.

## 8. Access

GitHub command line under the owner's login. The Supabase connector reads logs. Credentials are in the 1Password vault `vibe_coding`.

## 9. Open questions and risks

- There is no date for step 1. The way back for the worker is commit `c69bbe251`; the function can stay.
