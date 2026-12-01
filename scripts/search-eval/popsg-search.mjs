// Same expansion and query text as src/pages/popsg/PopSGLibraryPage.tsx.
function addTerm(variants, value) {
  const term = value.trim().toLowerCase();
  if (!term) return;
  variants.add(term);
  if (term.includes("-")) variants.add(term.replace(/-/g, " "));
  if (/\s/.test(term)) variants.add(term.replace(/\s+/g, "-"));
}

async function popsgTerms(post, query, { spelling = false } = {}) {
  const variants = new Set();
  const term = query.replace(/[(),]/g, " ").replace(/\s+/g, " ").trim();
  if (!term) return variants;
  addTerm(variants, term);
  const rows = await post("expand_rpc", "/rest/v1/rpc/expand_dam_search_queries", { p_query: term });
  for (const row of rows ?? []) if (row?.query_text) addTerm(variants, row.query_text);
  if (spelling) {
    const result = await post("spelling_call", "/functions/v1/dam-search-ai", { action: "spelling", query: term }).catch(() => null);
    if (typeof result?.corrected === "string") addTerm(variants, result.corrected);
  }
  return variants;
}

function websearchQuery(variants) {
  return [...variants]
    .map((t) => t.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((t, i) => (i === 0 ? t : `"${t}"`))
    .join(" OR ");
}

// Same meaning-based leg as fetchPopSGQueryEmbedding / parsePopSGQueryEmbedding on the live page:
// without it this harness scored the retired keyword-only path, not what people see.
async function popsgSemantic(post, query) {
  const row = await post("embedding_call", "/functions/v1/dam-search-ai", { action: "popsg-query-embedding", query: query.trim() });
  const skip = row?.mode === "keyword" || (row?.mode === "hybrid" && ["product_code", "not_meaningful", "names_only"].includes(row.skipped));
  if (!skip && row?.mode !== "hybrid") throw new Error("popsg-query-embedding: unexpected mode");
  const vector = Array.isArray(row?.embedding) && row.embedding.length === 768 ? row.embedding : null;
  if (!skip && !vector) throw new Error("popsg-query-embedding: no embedding");
  return {
    embedding: !skip && vector ? `[${vector.join(",")}]` : null,
    floor: typeof row?.min_semantic_score === "number" ? row.min_semantic_score : null,
    expansion: row?.mode === "hybrid" && typeof row.expansion === "string" && row.expansion.trim() ? row.expansion.trim() : null,
    fallback: row?.mode === "hybrid" && typeof row.fallback === "string" && row.fallback.trim() ? row.fallback.trim() : null,
    fallbackAfterMatches: row?.mode === "hybrid" && row.fallback_kind === "name",
    corrected: row?.mode === "hybrid" && typeof row.corrected === "string" && row.corrected.trim() ? row.corrected.trim() : null,
    mode: row?.mode ?? null,
  };
}

export async function searchPopSG(post, query, mode) {
  const [semantic, primary] = await Promise.all([popsgSemantic(post, query), popsgTerms(post, query)]);
  // Same as the live page: semantic name expansion (#1430) and a known name
  // inside the words (#887) are listed after the keyword matches.
  const afterTerm = semantic.fallback && semantic.fallbackAfterMatches ? semantic.fallback : semantic.expansion;
  const after = afterTerm ? websearchQuery(await popsgTerms(post, afterTerm, { spelling: afterTerm !== semantic.expansion })) : null;
  const search = (p_query, p_fallback_query = null) => post("library_rpc", "/rest/v1/rpc/search_style_guide_library_v2", {
    p_result_mode: mode, p_query: p_query || undefined, p_sort: "relevance", p_limit: 50, p_offset: 0, p_include_facets: false,
    ...(p_fallback_query ? { p_fallback_query } : {}),
    ...(semantic.embedding ? { p_query_embedding: semantic.embedding } : {}),
    ...(semantic.embedding && semantic.floor != null ? { p_min_semantic_score: semantic.floor } : {}),
  });
  if (semantic.corrected) addTerm(primary, semantic.corrected);
  let data = await search(websearchQuery(primary), after);
  // Same empty-result retry as the live page.
  const emptyFallback = semantic.fallback ?? semantic.expansion;
  if (emptyFallback && (data.total ?? (data.results ?? []).length) === 0) data = await search(after ?? websearchQuery(await popsgTerms(post, emptyFallback, { spelling: true })));
  return { data, semantic: semantic.embedding ? "siglip2" : semantic.mode };
}
