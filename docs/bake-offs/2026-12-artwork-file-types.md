---
summary: Three December 2026 artwork file-type tests, including the filename-first trial and independent blind judging.
kind: proof
status: current
read-when: comparing artwork file-type models or reusing the December 2026 test samples
---

# December 2026 artwork file-type bake-offs

## Four-way image comparison

400 licensed thumbnails, 100 each for tech packs, licensing or costing sheets, mockups, and packaging. The same image went to each model. Filename keywords supplied the reference labels. Unusable answers counted as misses.

| Model and route | Matched / 400 | Unusable | USD per 1,000 images |
|---|---:|---:|---:|
| OpenRouter `liquid/d1.3-ultra` | 286 | 0 | 0.027 |
| OpenRouter `google/gemini-decision-1` | 166 | 0 | 0.120 |
| OpenAI direct `gpt-6-luna` | 229 | 0 | 0.091 estimated |
| Anthropic direct `claude-haiku-5-5` | 224 | 0 | 0.132 estimated |
| OpenRouter `deepseek/deepseek-v4.1-flash` | 198 | 13 | 0.422 |
| OpenRouter `z-ai/glm-5.3-flash` | 178 | 71 | 0.193 |

Liquid matched 95 mockups, 92 packaging designs, 78 licensing or costing sheets, and 21 tech packs.

## Filename trial

200 fresh thumbnails, 50 per type, tested on Liquid D1.3 Ultra. Image only matched 142. Expanded definitions matched 138. Expanded definitions with filename type words removed matched 136. The full filename with the short prompt matched 196. The full filename with expanded definitions matched 158. Filename agreement favors the full-filename input because the filename also supplied the reference. Explicit filename classification shipped in [#1922](https://github.com/u2giants/popdam3/pull/1922).

## Blind comparison on recently tagged artwork

200 recent records without explicit keywords for the four focal file types. GPT-6.2 Sol at medium effort and Gemini 4 Neon High independently viewed anonymized thumbnails and gave a type and visible evidence. They agreed on a usable label for 166 images. PopDAM's saved type matched 136 and the image-only Liquid rerun matched 118 on those 166. For mockups, the counts were 42 and 28 of 50. For source art, they were 54 and 59 of 64. No tech pack and one licensing sheet qualified for scoring. Liquid was charged $0.00594 for all 200 calls. Comparable production and judge charges were unavailable.

Use the current PopDAM fallback. The results reflect agreement with the judges on the scored subset. PopDAM's stored results may have used more context than the Liquid rerun.

## Reuse

The owner Dropbox archive `ai/popdam-bakeoffs/2026-12-artwork-file-types.zip` contains the run inputs available at capture, model outputs, prompts, and scoring scripts. The first and third tests retain the exact thumbnail snapshots. The filename trial retains the candidate manifest and recorded outputs. Its selected image bytes were not retained.

SHA-256 `4564fab790ffff09b0b2c158105b2db08f1cfbe213376c425171fc3e660b02f2`.
