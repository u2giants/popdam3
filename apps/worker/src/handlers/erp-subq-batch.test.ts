import test from "node:test";
import assert from "node:assert/strict";
import { logger } from "../logger.js";
import {
  buildSubqSystemPrompt,
  buildSubqUserPrompt,
  classifyBatchWithSubq,
  ERP_OWNER_RULINGS,
  ownerRulingCategory,
  parseSubqAnswers,
} from "./erp-subq-batch.js";
import { isSubqDirectModel, parseSubqStream, subqChat, subqProviderModelId } from "../subq.js";

test("SubQ model ids are recognized and the prefix is stripped before the call", () => {
  assert.equal(isSubqDirectModel("subq-direct/subq-savant-1.4"), true);
  assert.equal(isSubqDirectModel("z-ai/glm-5.3-flash"), false);
  assert.equal(isSubqDirectModel(""), false);
  assert.equal(subqProviderModelId("subq-direct/subq-savant-1.4"), "subq-savant-1.4");
});

test("the stable prompt puts human-reviewed decisions first and carries the company rules", () => {
  const prompt = buildSubqSystemPrompt([
    { description: "Disney canvas Mickey 16x20", category: "Wall", humanReviewed: false },
    { description: "Ceramic block Thor hammer", category: "Tabletop", humanReviewed: true },
  ]);
  assert.match(prompt, /shadowbox/);
  assert.ok(prompt.includes(ERP_OWNER_RULINGS));
  assert.match(prompt, /Apply this exception only when the description indicates the sign is tall\./);
  assert.ok(prompt.indexOf("Ceramic block Thor hammer => Tabletop") < prompt.indexOf("Disney canvas Mickey 16x20 => Wall"));
  assert.match(prompt, /OTHER PAST DECISIONS \(1\)/);
});

test("new items are numbered from zero with whitespace collapsed", () => {
  const prompt = buildSubqUserPrompt([{ description: "MDF  box\nStitch" }, { description: "Wall clock" }]);
  assert.match(prompt, /\n0\. MDF box Stitch\n1\. Wall clock$/);
});

test("answers keep only valid numbers, categories and confidences", () => {
  const answers = parseSubqAnswers(
    'Here you go: {"0":{"c":"Wall","p":0.95},"1":{"c":"Furniture","p":0.9},"2":{"c":"Clock","p":1.5},"3":{"c":"Storage","p":0.4},"9":{"c":"Wall","p":0.9}}',
    4,
  );
  assert.deepEqual([...answers.entries()], [
    [0, { category: "Wall", confidence: 0.95 }],
    [3, { category: "Storage", confidence: 0.4 }],
  ]);
  assert.throws(() => parseSubqAnswers("no json here", 1), /no JSON/);
});

test("the stream reader joins text pieces and keeps the final usage", () => {
  const raw = [
    'data: {"choices":[{"delta":{"content":"{\\"0\\":"}}]}',
    'data: {"choices":[{"delta":{"content":"{\\"c\\":\\"Wall\\",\\"p\\":0.9}}"}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":5}}',
    "data: [DONE]",
  ].join("\n");
  const parsed = parseSubqStream(raw);
  assert.equal(parsed.content, '{"0":{"c":"Wall","p":0.9}}');
  assert.equal(parsed.usage.prompt_tokens, 100);
});

test("a stream error is reported, not treated as an empty answer", () => {
  assert.throws(
    () => parseSubqStream('data: {"error":{"message":"private provider data"}}'),
    { message: "SubQ reported a stream error" },
  );
});

test("the client sends the bare model id, streams, and retries a server error once", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  let calls = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    calls++;
    bodies.push(JSON.parse(String(init.body)));
    if (calls === 1) return new Response("busy", { status: 503 });
    return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n', { status: 200 });
  }) as unknown as typeof fetch;
  const result = await subqChat({ apiKey: "k", model: "subq-direct/subq-savant-1.4", system: "s", user: "u", fetchImpl, maxRetries: 1 });
  assert.equal(result.content, "ok");
  assert.equal(calls, 2);
  assert.equal(bodies[0].model, "subq-savant-1.4");
  assert.equal(bodies[0].stream, true);
  assert.equal(bodies[0].reasoning_effort, "low");
});

test("a bad request is neither retried nor exposed through the error message", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response("private provider data", { status: 400 });
  }) as unknown as typeof fetch;
  await assert.rejects(subqChat({ apiKey: "k", model: "subq-savant-1.4", system: "s", user: "u", fetchImpl }),
    { message: "SubQ returned HTTP 400", status: 400 });
  assert.equal(calls, 1);
});

test("a rate limit does not read the response body and aborts the connection", async () => {
  let signal: AbortSignal | null | undefined;
  const response = new Response(new ReadableStream(), { status: 429 });
  response.text = () => { assert.fail("rate limit body must remain unread"); };
  const fetchImpl: typeof fetch = async (_input, init) => {
    signal = init?.signal;
    return response;
  };
  await assert.rejects(subqChat({ apiKey: "k", model: "m", system: "s", user: "u", fetchImpl, maxRetries: 0 }),
    { message: "SubQ returned HTTP 429", reason: "rate_limited" });
  assert.equal(signal?.aborted, true);
});

test("a stalled successful response is timed out while reading its stream", async () => {
  const fetchImpl: typeof fetch = async (_input, init) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n'));
      const signal = init!.signal!;
      signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
    },
  }));
  await assert.rejects(subqChat({ apiKey: "k", model: "m", system: "s", user: "u", fetchImpl, timeoutMs: 20 }),
    { message: "SubQ request timed out", reason: "dependency_timeout" });
});

test("network failures are safe to display and classified as retryable", async () => {
  const fetchImpl: typeof fetch = async () => { throw new TypeError("private provider URL"); };
  await assert.rejects(subqChat({ apiKey: "k", model: "m", system: "s", user: "u", fetchImpl, maxRetries: 0 }),
    { message: "SubQ network request failed", reason: "connection_error" });
});

test("a missing key fails before any network call", async () => {
  await assert.rejects(subqChat({ apiKey: "", model: "subq-savant-1.4", system: "s", user: "u" }), /CENTRAL_AI_KEY_UNAVAILABLE: SUBQ_API_KEY/);
});

test("batch sorting maps numbered answers back to items", async () => {
  const { answers } = await classifyBatchWithSubq({
    apiKey: "k",
    model: "subq-direct/subq-savant-1.4",
    items: [{ description: "Disney canvas" }, { description: "Wall clock" }],
    history: [{ description: "Marvel canvas", category: "Wall", humanReviewed: true }],
    chat: async (opts) => {
      assert.match(opts.system, /Marvel canvas => Wall/);
      assert.match(opts.user, /0\. Disney canvas/);
      return { content: '{"0":{"c":"Wall","p":0.97},"1":{"c":"Clock","p":0.99}}', usage: {} };
    },
  });
  assert.equal(answers.get(0)?.category, "Wall");
  assert.equal(answers.get(1)?.category, "Clock");
});

test("owner rulings are forced after Savant", () => {
  assert.equal(ownerRulingCategory("Coir Mat Disney Mickey Hi 18x30\" x.59\""), "Floor");
  assert.equal(ownerRulingCategory("NBC Shrek MDF Die Cut Plaque Standing Shrek 14x15.83\" x6mm"), "Wall");
  assert.equal(ownerRulingCategory("NBC Friday the 13th Porch Leaner w/ LEDs Jason mask"), "Wall");
  assert.equal(ownerRulingCategory("Disney DIY embroidery kit with hoop, needles and 7 thread colors Pooh florals 8x8\""), "Wall");
  assert.equal(ownerRulingCategory("Disney Bambi Die cut iron thermometer Friends 11.8x2.74\" x7mm"), "Garden");
  assert.equal(ownerRulingCategory("Coca Cola Ceramic Planter with Photo Frame Diet Coke can 4x5.1\" x2.4\""), "Tabletop");
  assert.equal(ownerRulingCategory("Die Cut MDF Block Harry Potter Hedwig 6.8x7\" x1\""), "Tabletop");
  assert.equal(ownerRulingCategory("Sega Sonic Die-cut Wood Piggy Bank 6.7x7\" x4mm"), "Tabletop");
  assert.equal(ownerRulingCategory("Disney Fall Holiday tall MDF sign w easel back Hocus Pocus 8x36"), "Wall");
  assert.equal(ownerRulingCategory("Disney Mickey MDF photo frame die-cut grad black frame 10.5\""), "Tabletop");
  assert.equal(ownerRulingCategory("Disney infant MDF photo frame Mickey 13x19\" 1\" frame width"), null);
  assert.equal(ownerRulingCategory("Spongebob framed wall art gold frame w mat 11x13\""), null);
  assert.equal(ownerRulingCategory("Disney Block MDF perpetual calendar Pooh 4.33x7\""), null);
  assert.equal(ownerRulingCategory("Die Cut Corkboard Disney Stitch Laying Down 11.5x10\" x11mm"), "Wall");
  assert.equal(ownerRulingCategory("Strawberry Shortcake DIY Ceramic Mini Planter w 6 paint pots 4x4\""), "Garden");
  assert.equal(ownerRulingCategory("Disney Mickey Mouse Dry Erase Memo board Clubhouse 105x148mm"), "Wall");
  assert.equal(ownerRulingCategory("WB Gilmore Girls MDF Mail Organizer with hooks Dragonfly Inn 10.62x6.1\""), "Wall");
  assert.equal(ownerRulingCategory("12x6 x 1 2pk MDF shelf Disney Princess"), "Wall");
  assert.equal(ownerRulingCategory("Dry Erase Canvas Wifi Easel 5x8\" Farm House"), null);
  assert.equal(ownerRulingCategory("DC Justice League Folding Display Shelf 8x14x4"), null);
  assert.equal(ownerRulingCategory("Disney Stitch Lap Desk Dry Erase with Marker 15.5x23.5\""), null);
  assert.equal(ownerRulingCategory("Mickey canvas wall art 12x16\""), null);
});

test("functional wall is forced for wall products and left to the model otherwise", () => {
  for (const wall of ["2pk MDF shelf 12x6", "Silicone wall hook 4x4", "MDF plaque hook gift set", "MDF 4pc hook gift set 8.5x20", "MDF hooks set 4x4",
    "Dry erase calendar with marker 16x20", "Die cut corkboard The Office desk with supplies", "Letter board 12x12"]) {
    assert.equal(ownerRulingCategory(wall), "Wall", wall);
  }
  for (const other of ["Shelf sitter 5x4", "Shelf 6x3 tabletop", "Hook and loop fastener organizer", "Resin figurine pirate hook", "Desk mail organizer",
    "Desktop calendar dry erase", "Freestanding letter board"]) {
    assert.equal(ownerRulingCategory(other), null, other);
  }
  assert.equal(ownerRulingCategory("MDF shelf sitter photo frame"), "Tabletop");
});

test("ceramic planters with a photo frame are Tabletop at any size; other planters are not", () => {
  assert.equal(ownerRulingCategory("Ceramic planter with photo frame"), "Tabletop");
  assert.equal(ownerRulingCategory("Ceramic planter w picture frame 13x5"), "Tabletop");
  assert.equal(ownerRulingCategory("Ceramic planter 5x5"), null);
});

test("countdown calendars are Tabletop even when named perpetual; true perpetual calendars are not forced", () => {
  for (const countdown of ["MDF block countdown calendar 4x6", "Block MDF perpetual calendar Countdown to Christmas 7.3x8", "Winter holiday block MDF perpetual calendar 4x6",
    "Calendar days until Halloween"]) {
    assert.equal(ownerRulingCategory(countdown), "Tabletop", countdown);
  }
  for (const other of ["Block MDF perpetual calendar 4x7", "Desk calendar"]) assert.equal(ownerRulingCategory(other), null, other);
  assert.equal(ownerRulingCategory("Winter holiday wall calendar"), "Wall");
});

test("only embroidery kits that include a hoop are forced to Wall", () => {
  assert.equal(ownerRulingCategory("DIY embroidery kit with hoop 8x8"), "Wall");
  for (const other of ["Embroidery kit without hoop", "Embroidery kit no hoop", "Embroidery kit, hoop not included", "Embroidery hoop stand", "Embroidery kit"]) {
    assert.equal(ownerRulingCategory(other), null, other);
  }
});

test("owner rulings recognize plural products and only the specified mats", () => {
  assert.equal(ownerRulingCategory("MDF blocks"), "Tabletop");
  assert.equal(ownerRulingCategory("Tall MDF signs with easel backs"), "Wall");
  for (const mat of ["doormats", "door mats", "coir mats", "rubber mat", "outdoor mats", "shaped mats", "floor mats"]) {
    assert.equal(ownerRulingCategory(mat), "Floor", mat);
  }
  for (const mat of ["cutting mat", "craft mats", "yoga mat", "desk mat", "mat"]) {
    assert.equal(ownerRulingCategory(mat), null, mat);
  }
});

test("small photo frames use all dimensions and explicit size or MDF cues", () => {
  for (const size of ["8x14", "8 x 10 × 12", "14in", "12 inches", "20 x 40 cm"]) {
    assert.equal(ownerRulingCategory(`MDF photo frames ${size}`), null, size);
  }
  for (const size of ["8x10", "10 inch", "10in", "20 × 25 cm", "28cm"]) {
    assert.equal(ownerRulingCategory(`Metal picture frames ${size}`), "Tabletop", size);
  }
  assert.equal(ownerRulingCategory("Small picture frames"), "Tabletop");
  assert.equal(ownerRulingCategory("MDF photo frame"), "Tabletop");
  assert.equal(ownerRulingCategory("Die-cut MDF frames"), "Tabletop");
  assert.equal(ownerRulingCategory("Large MDF photo frame"), null);
  assert.equal(ownerRulingCategory("Picture frame"), null);
});

test("batch overrides only conflicting valid answers and counts those changes", async (t) => {
  const log = t.mock.method(logger, "info");
  const { answers } = await classifyBatchWithSubq({
    apiKey: "k",
    model: "savant",
    items: ["MDF blocks", "craft mat", "door mats", "MDF blocks", "small picture frames"].map(description => ({ description })),
    history: [],
    chat: async () => ({
      content: '{"0":{"c":"Wall","p":0.8},"1":{"c":"Workspace","p":0.5},"2":{"c":"Floor","p":0.7},"3":{"c":"invalid","p":1}}',
      usage: {},
    }),
  });
  assert.deepEqual([...answers.entries()], [
    [0, { category: "Tabletop", confidence: 1, overriddenCategory: "Wall" }],
    [1, { category: "Workspace", confidence: 0.5 }],
    [2, { category: "Floor", confidence: 0.7 }],
  ]);
  assert.equal(log.mock.calls[0].arguments[1]?.answered, 3);
  assert.equal(log.mock.calls[0].arguments[1]?.owner_ruling_overrides, 1);
});
