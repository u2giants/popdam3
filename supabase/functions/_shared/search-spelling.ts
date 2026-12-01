/**
 * Spelling help for typed searches, from what the catalog actually contains.
 *
 * Keyword search needs exact words, so "captian america" found nothing by words and
 * only picture lookalikes. Gibberish had the same problem in reverse: its picture leg
 * has no floor to fall below, so "xqzvplm" returned 2,000 lookalikes. A word is judged
 * against the corpus and the licensor, property and character names; no format rules.
 *
 * Browser and Deno shared code: keep this dependency-free.
 */

/** Words so rare in the corpus they are probably typos themselves. */
export const RARE_WORD_DOCS = 3;
export const SPELLING_LOOKUP_CONCURRENCY = 4;
export const SPELLING_MAX_WORDS = 16;
export const SPELLING_BUDGET_MS = 1500;
/**
 * The vocabulary is loaded once per isolate (then cached hourly) and gets its own, longer
 * budget: when every backend round trip is slow (Nov 17, 2026: single-row reads at ~750 ms
 * against ~160 ms on Nov 13), loading it and counting a misspelled word inside ONE 1.5 s budget
 * failed, and the search silently ran as typed ("batmn" found almost nothing).
 */
export const VOCABULARY_BUDGET_MS = 4000;
const MIN_CORRECTABLE_LENGTH = 5;
const TIE_BREAK_BUDGET_MS = 300;
const MAX_TIE_BREAK_CANDIDATES = 6;
const MAX_COOCCURRING_WORDS_PER_NAME = 16;

export interface SpellingContext {
  /** Directed adjacent word pairs in catalog names (`left\0right` -> count). */
  adjacentPairs: Map<string, number>;
  /** Undirected co-occurring word pairs in catalog names (`a\0b` with a < b -> count). */
  cooccurringPairs: Map<string, number>;
  /** Number of catalog names containing each word. */
  wordFrequency: Map<string, number>;
  /** Words that appear as a standalone word in at least one catalog name (vs joined-only). */
  standaloneWords: Set<string>;
}

export interface NearestWordOptions {
  context?: SpellingContext;
  leftNeighbor?: string | null;
  rightNeighbor?: string | null;
  otherWords?: ReadonlyArray<string>;
}

export function createSpellingContext(): SpellingContext {
  return {
    adjacentPairs: new Map(),
    cooccurringPairs: new Map(),
    wordFrequency: new Map(),
    standaloneWords: new Set(),
  };
}

export interface SpellingLookup {
  /** Documents holding this exact word, up to RARE_WORD_DOCS. */
  countDocs(word: string, signal?: AbortSignal): Promise<number>;
  /** Known names as word -> weight; a heavier word wins a tie. */
  vocabulary(signal?: AbortSignal): Promise<Map<string, number>>;
  /** Optional co-occurrence and frequency context built from catalog names. */
  context?(signal?: AbortSignal): Promise<SpellingContext>;
}

export interface SpellingResult {
  /** The query with typos replaced, when any were found. */
  corrected: string | null;
  /** False when no word is in the catalog or near a known name: skip the picture leg. */
  meaningful: boolean;
}

/** Edit distance counting a swap of neighbouring letters as one edit. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prev2[j - 2] + 1);
      }
      row.push(value);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

const allowedEdits = (word: string) => (word.length >= 8 ? 2 : 1);
const coKey = (a: string, b: string) => (a < b ? `${a}\0${b}` : `${b}\0${a}`);
const tokenWords = (raw: string) =>
  raw
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 2);

type CandidateScore = {
  distance: number;
  weight: number;
  adjacentHits: number;
  cooccurringHits: number;
  contextPairCount: number;
  standalone: number;
  frequency: number;
};

/** Negative if `a` beats `b`, positive if `b` beats `a`, 0 if tied before alphabetical order. */
function compareCandidateScores(a: CandidateScore, b: CandidateScore): number {
  if (a.distance !== b.distance) return a.distance - b.distance;
  if (a.weight !== b.weight) return b.weight - a.weight;
  if (a.adjacentHits !== b.adjacentHits) return b.adjacentHits - a.adjacentHits;
  if (a.cooccurringHits !== b.cooccurringHits) return b.cooccurringHits - a.cooccurringHits;
  if (a.contextPairCount !== b.contextPairCount) return b.contextPairCount - a.contextPairCount;
  if (a.standalone !== b.standalone) return b.standalone - a.standalone;
  if (a.frequency !== b.frequency) return b.frequency - a.frequency;
  return 0;
}

export function wordContextOptions(
  words: ReadonlyArray<string>,
  index: number,
  context?: SpellingContext,
): NearestWordOptions | undefined {
  if (!context) return undefined;
  const leftTokens = index > 0 ? tokenWords(words[index - 1]) : [];
  const rightTokens = index + 1 < words.length ? tokenWords(words[index + 1]) : [];
  const otherWords = words.flatMap((w, i) => (i === index ? [] : tokenWords(w)));
  return {
    context,
    leftNeighbor: leftTokens.length ? leftTokens[leftTokens.length - 1] : null,
    rightNeighbor: rightTokens.length ? rightTokens[0] : null,
    otherWords,
  };
}

/**
 * Closest known words within allowed edits, ranked by distance, weight, catalog-name
 * co-occurrence with neighboring query words, standalone/frequency authority, then alphabetical.
 */
export function nearestWordCandidates(
  word: string,
  vocabulary: Map<string, number>,
  options?: NearestWordOptions,
): { candidates: string[]; best: string | null } {
  if (word.length < MIN_CORRECTABLE_LENGTH || !/^[a-z]+$/.test(word)) return { candidates: [], best: null };
  const max = allowedEdits(word);
  const ctx = options?.context;
  const left = options?.leftNeighbor?.toLowerCase() || null;
  const right = options?.rightNeighbor?.toLowerCase() || null;
  const others = options?.otherWords ? [...new Set(options.otherWords.map((w) => w.toLowerCase()).filter((w) => w.length >= 2))] : [];

  let bestScore: CandidateScore | null = null;
  let tied: string[] = [];

  for (const [candidate, weight] of vocabulary) {
    if (candidate === word) continue;
    const distance = editDistance(word, candidate, max);
    if (distance > max) continue;
    if (bestScore && distance > bestScore.distance) continue;

    let adjacentHits = 0;
    let cooccurringHits = 0;
    let contextPairCount = 0;
    let standalone = 0;
    let frequency = 0;
    if (ctx) {
      if (left) {
        const count = ctx.adjacentPairs.get(`${left}\0${candidate}`) ?? 0;
        if (count > 0) {
          adjacentHits += 1;
          contextPairCount += count;
        }
      }
      if (right) {
        const count = ctx.adjacentPairs.get(`${candidate}\0${right}`) ?? 0;
        if (count > 0) {
          adjacentHits += 1;
          contextPairCount += count;
        }
      }
      for (const other of others) {
        if (other === candidate) continue;
        const count = ctx.cooccurringPairs.get(coKey(other, candidate)) ?? 0;
        if (count > 0) {
          cooccurringHits += 1;
          contextPairCount += count;
        }
      }
      standalone = ctx.standaloneWords.has(candidate) ? 1 : 0;
      frequency = ctx.wordFrequency.get(candidate) ?? 0;
    }

    const score: CandidateScore = {
      distance,
      weight,
      adjacentHits,
      cooccurringHits,
      contextPairCount,
      standalone,
      frequency,
    };

    if (!bestScore) {
      bestScore = score;
      tied = [candidate];
      continue;
    }
    const cmp = compareCandidateScores(score, bestScore);
    if (cmp < 0) {
      bestScore = score;
      tied = [candidate];
    } else if (cmp === 0) {
      tied.push(candidate);
    }
  }

  tied.sort();
  return { candidates: tied, best: tied[0] ?? null };
}

/** Closest known word within the allowed edits, or null. */
export function nearestWord(
  word: string,
  vocabulary: Map<string, number>,
  options?: NearestWordOptions,
): string | null {
  return nearestWordCandidates(word, vocabulary, options).best;
}

/** Add one name's words, and its two-word forms joined, to the vocabulary (and optional context). */
export function addNameToVocabulary(
  vocabulary: Map<string, number>,
  name: string,
  weight: number,
  context?: SpellingContext,
): void {
  const words = name
    .replace(/\(.*?\)/g, " ")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 2);
  const add = (word: string) => {
    if (word.length >= 4) vocabulary.set(word, Math.max(vocabulary.get(word) ?? 0, weight));
  };
  words.forEach(add);
  words.slice(1).forEach((word, index) => add(words[index] + word));

  if (!context) return;

  const freqTokens = new Set<string>();
  for (const word of words) {
    if (word.length >= 4) {
      context.standaloneWords.add(word);
      freqTokens.add(word);
    }
  }
  for (let i = 1; i < words.length; i++) {
    const joined = words[i - 1] + words[i];
    if (joined.length >= 4) freqTokens.add(joined);
  }
  for (const token of freqTokens) {
    context.wordFrequency.set(token, (context.wordFrequency.get(token) ?? 0) + 1);
  }

  if (words.length < 2) return;
  const seenAdjacent = new Set<string>();
  for (let i = 1; i < words.length; i++) {
    const key = `${words[i - 1]}\0${words[i]}`;
    if (seenAdjacent.has(key)) continue;
    seenAdjacent.add(key);
    context.adjacentPairs.set(key, (context.adjacentPairs.get(key) ?? 0) + 1);
  }

  const unique = [...new Set(words)];
  if (unique.length < 2 || unique.length > MAX_COOCCURRING_WORDS_PER_NAME) return;
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const key = coKey(unique[i], unique[j]);
      context.cooccurringPairs.set(key, (context.cooccurringPairs.get(key) ?? 0) + 1);
    }
  }
}

async function countWithTimeout(
  words: string[],
  lookup: SpellingLookup,
  counts: Map<string, number>,
  parentSignal: AbortSignal,
  timeoutMs: number,
): Promise<void> {
  if (parentSignal.aborted || timeoutMs <= 0) return;
  const tieController = new AbortController();
  const onParentAbort = () => tieController.abort();
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  let tieTimer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    tieTimer = setTimeout(() => {
      tieController.abort();
      resolve();
    }, timeoutMs);
  });
  let next = 0;
  const worker = async () => {
    while (next < words.length) {
      if (tieController.signal.aborted) return;
      const word = words[next++];
      try {
        const docs = await lookup.countDocs(word, tieController.signal);
        if (!tieController.signal.aborted) counts.set(word, docs);
      } catch {
        // Tie-break counts are optional; fall back to alphabetical order on error.
      }
    }
  };
  try {
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(words.length, SPELLING_LOOKUP_CONCURRENCY) }, worker)),
      timeout,
    ]);
  } finally {
    clearTimeout(tieTimer);
    tieController.abort();
    parentSignal.removeEventListener("abort", onParentAbort);
  }
}

/** Fails open: a lookup error must never change results, only skip this help. */
export async function checkSpelling(query: string, lookup: SpellingLookup): Promise<SpellingResult> {
  const original = query.trim().replace(/\s+/g, " ");
  const words = original.split(" ");
  const unique = [...new Set(words.map((word) => word.toLowerCase()))];
  // Help is optional: oversized queries are searched IN FULL as typed. Do not
  // truncate the query or infer meaningfulness from a partial word sample.
  if (unique.length > SPELLING_MAX_WORDS) return { corrected: null, meaningful: true };
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = (ms: number) =>
    new Promise<never>((_, reject) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Spelling budget exceeded"));
      }, ms);
    });
  try {
    // The vocabulary decides meaning and correction for known words, so their
    // corpus counts are never consulted. Counting them anyway cost 0.5-2.3 s
    // per broad name search ("disney", "marvel": frequent lexemes in
    // dam_search_keys), on the critical path before the query embedding.
    const [vocabulary, context] = await Promise.race([
      Promise.all([
        lookup.vocabulary(controller.signal),
        lookup.context ? lookup.context(controller.signal).catch(() => undefined) : Promise.resolve(undefined),
      ]),
      budget(VOCABULARY_BUDGET_MS),
    ]);
    // Corpus counts get the ordinary budget, started once the vocabulary is in hand.
    const deadlineAt = Date.now() + SPELLING_BUDGET_MS;
    const deadline = budget(SPELLING_BUDGET_MS);
    deadline.catch(() => {});
    const counts = new Map<string, number>();
    for (const word of unique) {
      if (!/^[\p{L}\p{N}]+$/u.test(word)) counts.set(word, RARE_WORD_DOCS);
    }
    // A word with punctuation ("spider-man") already counts as present and is never corrected, so
    // it is not counted (#1037: its phrase count took 1.5-8 s and spent the whole budget).
    const needsCount = unique.filter((word) => !vocabulary.has(word) && !counts.has(word));
    let next = 0;
    const countWorker = async () => {
      while (next < needsCount.length) {
        if (controller.signal.aborted) throw new Error("Spelling budget exceeded");
        const word = needsCount[next++];
        counts.set(word, await lookup.countDocs(word, controller.signal));
      }
    };
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(needsCount.length, SPELLING_LOOKUP_CONCURRENCY) }, countWorker)),
      deadline,
    ]);
    let meaningful = false;
    let changed = false;
    const out = [...words];
    const tiedAt = new Map<number, string[]>();
    for (let i = 0; i < words.length; i++) {
      const raw = words[i];
      const word = raw.toLowerCase();
      const docs = counts.get(word) ?? 0;
      if (docs >= RARE_WORD_DOCS || vocabulary.has(word)) {
        meaningful = true;
        continue;
      }
      const match = nearestWordCandidates(word, vocabulary, wordContextOptions(out, i, context));
      if (match.best) {
        meaningful = true;
        changed = true;
        out[i] = match.best;
        if (match.candidates.length > 1) tiedAt.set(i, match.candidates);
        continue;
      }
      if (docs > 0) meaningful = true;
    }
    // Re-evaluate tied words once another word in the query was corrected so earlier words
    // also benefit from the corrected neighbor context.
    if (changed && tiedAt.size > 0 && context) {
      for (const i of [...tiedAt.keys()]) {
        const match = nearestWordCandidates(words[i].toLowerCase(), vocabulary, wordContextOptions(out, i, context));
        if (match.best) {
          out[i] = match.best;
          if (match.candidates.length > 1) tiedAt.set(i, match.candidates);
          else tiedAt.delete(i);
        }
      }
    }
    // Only when in-memory context and frequency still leave an exact tie, break it with
    // bounded corpus counts inside the remaining spelling budget.
    if (tiedAt.size > 0) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs > 50) {
        const tieCandidates = [...new Set([...tiedAt.values()].flatMap((list) => list.slice(0, MAX_TIE_BREAK_CANDIDATES)))];
        const toCount = tieCandidates.filter((candidate) => !counts.has(candidate));
        if (toCount.length > 0) {
          await countWithTimeout(toCount, lookup, counts, controller.signal, Math.min(remainingMs, TIE_BREAK_BUDGET_MS));
        }
        for (const [i, candidates] of tiedAt) {
          let bestCandidate = candidates[0];
          let bestDocs = counts.get(bestCandidate) ?? 0;
          for (const candidate of candidates.slice(1)) {
            const candidateDocs = counts.get(candidate) ?? 0;
            if (candidateDocs > bestDocs) {
              bestDocs = candidateDocs;
              bestCandidate = candidate;
            }
          }
          out[i] = bestCandidate;
        }
      }
    }
    return { corrected: changed ? out.join(" ") : null, meaningful };
  } catch (error) {
    console.error("spelling check failed; searching as typed", error instanceof Error ? error.message : error);
    return { corrected: null, meaningful: true };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
