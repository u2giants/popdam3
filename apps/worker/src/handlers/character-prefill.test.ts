import test from "node:test";
import assert from "node:assert/strict";
import { askableCharacters, buildSuggestion, maybeSuggestCharacters, suggestCharacters, type Candidate, type CharacterPrefillDeps } from "./character-prefill.js";
import { decideYesNo } from "../decisions.js";
import { resetProviderRegistryForTests, setProviderRegistryForTests } from "../provider-registry.js";

const c = (name: string, over: Partial<Candidate> = {}): Candidate => ({
  role: "character", prompt_name: null, source: "licensing_team", licensor_site: "disney_opa",
  site_property_id: "1", site_property_name: "P", site_character_id: name, site_character_name: name, ...over,
});

test("a sure answer is suggested and keeps the licensor's own ids", () => {
  const s = buildSuggestion([c("Hero ( P )", { prompt_name: "Hero" }), c("Other")], { Hero: 0.97, Other: 0.01 });
  assert.equal(s.status, "suggested");
  assert.deepEqual(s.picks.map((p) => [p.name, p.siteCharacterId, p.score]), [["Hero", "Hero ( P )", 0.97]]);
});

test("any score from 0.50 up to 0.95 goes to a person, 0.86 is still picked", () => {
  for (const [score, status, picked] of [[0.49, "needs_review", 0], [0.5, "needs_review", 0], [0.85, "needs_review", 0], [0.86, "needs_review", 1], [0.94, "needs_review", 1], [0.95, "suggested", 1]] as const) {
    const s = buildSuggestion([c("Hero")], { Hero: score });
    assert.equal(s.status, status, String(score));
    assert.equal(s.picks.length, picked, String(score));
  }
  const sure = buildSuggestion([c("Hero"), c("Other")], { Hero: 0.99, Other: 0.5 });
  assert.match(sure.review_reason ?? "", /Not sure about: Other/);
  // Owner ruling 2026-12-20: a hard-to-see extra does not flag a design by itself.
  assert.equal(buildSuggestion([c("Hero"), c("Other")], { Hero: 0.99, Other: 0.49 }).status, "suggested");
});

test("property label is always ticked, fallback only when nobody is recognized", () => {
  const label = c("Label", { role: "property_label" });
  assert.deepEqual(buildSuggestion([label], {}).status, "suggested");
  assert.deepEqual(buildSuggestion([label, c("Hero")], { Hero: 0.99 }).picks.map((p) => p.name), ["Label", "Hero"]);
  const fallback = c("General", { role: "fallback" });
  assert.deepEqual(buildSuggestion([fallback, c("Hero")], { Hero: 0.99 }).picks.map((p) => p.name), ["Hero"]);
  const none = buildSuggestion([fallback, c("Hero")], { Hero: 0.01 });
  assert.deepEqual([none.status, none.picks.map((p) => p.name)], ["needs_review", ["General"]]);
});

test("a name only seen on past submissions always goes to a person", () => {
  const s = buildSuggestion([c("Hero", { source: "past_submission" })], { Hero: 0.99 });
  assert.equal(s.status, "needs_review");
  assert.match(s.review_reason ?? "", /licensing team/);
});

const portal = (name: string, over: Partial<Candidate> = {}) => c(name, { source: "licensor_portal", ...over });

test("a character only on the portal's list is offered once, and a person checks it", () => {
  const list = [
    portal("Captain Marvel (Venomized) ( P )"), portal("Iron Man 2020 ( P )"), portal("Stark, Tony ( P )"), portal("Red Hulk ( P )"),
    portal("Watson, Mary Jane ( P )"), portal("Captain America (Sam Wilson) ( P )"), portal("M`Baku ( P )"),
    c("Iron Man ( P )", { prompt_name: "Iron Man" }), c("Captain America ( P )", { prompt_name: "Captain America" }),
    c("Hulk ( P )", { prompt_name: "Hulk" }), c("Captain Marvel ( P )", { prompt_name: "Captain Marvel" }),
  ];
  assert.deepEqual([...askableCharacters(list).keys()].sort(), ["Captain America", "Captain America (Sam Wilson)", "Captain Marvel", "Hulk", "Iron Man", "M'Baku", "Mary Jane Watson", "Red Hulk"]);
  const s = buildSuggestion(list, { "Iron Man": 0.99, "M'Baku": 0.99 });
  assert.equal(s.status, "needs_review");
  assert.equal(s.review_reason, "Not on the licensing team's list: M'Baku.");
  assert.equal(buildSuggestion(list, { "Iron Man": 0.99 }).status, "suggested");
});

test("queue portal rows have a raw prompt and no portal ids", () => {
  const name = "Watson, Mary Jane ( P )";
  const s = buildSuggestion([portal(name, { site_property_id: null, site_character_id: null, prompt_name: name })], { "Mary Jane Watson": 0.99 });
  assert.equal(s.status, "needs_review");
  assert.equal(s.picks[0].siteCharacterName, name);
});

test("Marvel labels still need a character after staff and past picks take priority", () => {
  const label = c("Label", { role: "property_label" });
  for (const source of ["licensing_team", "past_submission"]) {
    const s = buildSuggestion([label, c("Hulk", { source }), portal("Bruce Banner")], { Hulk: 0.01 }, "MV");
    assert.equal(s.status, "needs_review");
  }
  assert.equal(buildSuggestion([label], {}, "MV").status, "needs_review");
  assert.equal(buildSuggestion([label, c("Hero")], { Hero: 0.01 }, "DY").status, "suggested");
});

test("a guest star is flagged with the property staff usually filed it under", () => {
  const guest = c("Hulk ( Marvel Universe )", { prompt_name: "Hulk", source: "past_submission", site_property_name: "Marvel Universe" });
  const s = buildSuggestion([c("Hero"), guest], { Hero: 0.99, Hulk: 0.99 });
  assert.match(s.review_reason ?? "", /usually filed under Marvel Universe: Hulk/);
});

test("a property name alone is not enough when its characters are known", () => {
  const s = buildSuggestion([c("Label", { role: "property_label" }), portal("Dr. Doom ( P )")], { "Dr. Doom": 0.1 });
  assert.deepEqual([s.status, s.picks.map((p) => p.name)], ["needs_review", ["Label"]]);
});

test("a property without a list is named as a gap", () => {
  assert.equal(buildSuggestion([], {}).status, "no_list");
});

test("repeated portal names are asked once; alternates and logos never", () => {
  const names = [...askableCharacters([c("Joker"), c("Joker"), c("Flash aka Barry Allen"), c("X Logo", { role: "logo" }), c("Alt", { role: "alternate" })]).keys()];
  assert.deepEqual(names, ["Joker", "Flash"]);
});

test("only plain character entries can be suggested, even with a shared prompt name", () => {
  const candidates = [
    c("Gandalf As Portrayed By Ian McKellen"), c("Gandalf"),
    c("Buddy As Portrayed By Will Ferrell"),
    c("Buddy As Portrayed By Another Actor", { prompt_name: "Buddy" }),
  ];
  const suggestion = buildSuggestion(candidates, { Gandalf: 0.99, Buddy: 0.99 });
  assert.deepEqual(suggestion.picks.map((p) => p.siteCharacterName), ["Gandalf"]);
});

function deps(over: Partial<CharacterPrefillDeps> = {}): { deps: CharacterPrefillDeps; saved: Record<string, unknown>[]; asked: string[][] } {
  const saved: Record<string, unknown>[] = []; const asked: string[][] = [];
  return { saved, asked, deps: {
    settings: async () => ({ enabled: true, since: "2026-12-01", model: "google/gemini-decision-2" }),
    apiKey: async () => "k",
    queue: async () => [
      { sku: "A", property_id: "p", licensor_code: "MV", property_name: "P", description: "d", image_url: "u", input_hash: "h", candidates: [c("Hero")] },
      { sku: "B", property_id: "p", licensor_code: "DY", property_name: "P", description: "d", image_url: "bad", input_hash: "h", candidates: [c("Hero")] },
      { sku: "C", property_id: "p", licensor_code: "DY", property_name: "P", description: "d", image_url: "bad", input_hash: "h", candidates: [c("L", { role: "property_label" })] },
    ],
    portalNames: async () => [],
    image: async (u) => { if (u === "bad") throw new Error("no picture"); return "data:"; },
    ask: async (_m, _k, _s, _i, names) => { asked.push(names); return Object.fromEntries(names.map((n) => [n, 0.99])); },
    save: async (row) => { saved.push(row); return true; },
    ...over,
  } };
}

test("one bad picture does not stop the others, and a label-only style needs no model", async () => {
  const d = deps();
  assert.deepEqual(await suggestCharacters(d.deps), { saved: 2, failed: 1 });
  assert.deepEqual(d.saved.map((r) => [r.sku, r.status, r.model]).sort(), [["A", "suggested", "google/gemini-decision-2"], ["C", "suggested", null]]);
  assert.equal(d.asked.length, 1);
});

test("Marvel staff picks are supplemented with distinct portal characters", async () => {
  const d = deps({ portalNames: async () => ["Hulk", "Red Hulk", "Alternate"] });
  const [style] = await d.deps.queue("", 1);
  d.deps.queue = async () => [{ ...style, candidates: [c("Hulk"), c("Alternate", { role: "alternate" })] }];
  assert.deepEqual(await suggestCharacters(d.deps), { saved: 1, failed: 0 });
  assert.deepEqual(d.asked, [["Hulk", "Red Hulk"]]);
  assert.equal(d.saved[0].review_reason, "Not on the licensing team's list: Red Hulk.");
});

test("off means no queue read", async () => {
  const d = deps({ settings: async () => ({ enabled: false, since: "2026-12-01", model: "m" }), queue: async () => { throw new Error("read"); } });
  assert.deepEqual(await suggestCharacters(d.deps), { saved: 0, failed: 0 });
});

test("background check runs once per interval", async () => {
  let runs = 0; const run = async () => { runs++; };
  assert.equal(maybeSuggestCharacters(run, 1e12), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(maybeSuggestCharacters(run, 1e12 + 1000), false);
  assert.equal(maybeSuggestCharacters(run, 1e12 + 6 * 60_000), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(runs, 2);
});

test("decideYesNo sends the picture with one question per name and rejects a missing score", async () => {
  setProviderRegistryForTests({});
  try {
    let sent: any = {};
    const reply = (answers: unknown) => (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return new Response(JSON.stringify({ answers })); }) as unknown as typeof fetch;
    const base = { model: "google/gemini-decision-2", apiKey: "k", state: "s", imageDataUrl: "data:image/jpeg;base64,AA", questions: { Hero: "Hero shown?", Other: "Other shown?" } };
    assert.deepEqual(await decideYesNo({ ...base, fetchImpl: reply({ c0: { noul: 0.9 }, c1: { probability: 0.1 } }) }), { Hero: 0.9, Other: 0.1 });
    assert.equal(sent.state[1].image_url.url, base.imageDataUrl);
    assert.deepEqual(sent.questions.c0, { type: "noul", instructions: "Hero shown?" });
    await assert.rejects(decideYesNo({ ...base, fetchImpl: reply({ c0: { noul: 0.9 } }) }), /missing a score/);
  } finally { resetProviderRegistryForTests(); }
});
