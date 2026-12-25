import { Check, Database, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ReviewQueue } from "./useReviewQueue";

/** Administrators approve a shared-table match for a typed value, or keep it only in Master Data. */
export function MatchReviewPanel({ review }: { review: ReviewQueue }) {
  const {
    reviewItems, selectedReviewItem, setSelectedReviewKey, displayedCandidates, candidateQuery, jevRankingQuery,
    manualCandidateQuery, manualCandidateSearch, setManualCandidateSearch, showAllManualCandidates, setShowAllManualCandidates,
    resolveCanonical, resolveLocal,
  } = review;
  return (
    <div className="mt-3 max-h-52 overflow-hidden border-t border-border pt-3">
      <div className="grid gap-3 xl:grid-cols-[minmax(220px,340px)_1fr] xl:items-start">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Master Data matching</h2>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{reviewItems.length.toLocaleString()} values</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{selectedReviewItem ? "Approve a shared-table match or dismiss it into Master Data to remove it from this list." : "No unmatched Master Data values in this load."}</p>
        </div>
        {selectedReviewItem && (
          <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(220px,340px)_1fr_auto]">
            <select value={selectedReviewItem.key} onChange={(event) => setSelectedReviewKey(event.target.value)} className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground">
              {reviewItems.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}: {item.rawValue} ({item.count})
                </option>
              ))}
            </select>
            <div className="max-h-32 min-w-0 overflow-y-auto rounded-md border border-border bg-muted/20 p-1.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {displayedCandidates.map((candidate) => (
                  <Button
                    key={`${candidate.target_schema}.${candidate.target_table}.${candidate.target_id}`}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 max-w-72 justify-start text-xs"
                    disabled={resolveCanonical.isPending || resolveLocal.isPending}
                    onClick={() => resolveCanonical.mutate({ item: selectedReviewItem, candidate })}
                    title={`${candidate.jev_recommended ? "Suggested match. " : ""}Approve ${candidate.target_label} and remove ${selectedReviewItem.rawValue} from the review list`}
                  >
                    {candidate.jev_recommended ? <Sparkles className="h-3.5 w-3.5 text-primary" /> : <Check className="h-3.5 w-3.5" />}
                    {candidate.jev_recommended && <span className="sr-only">Suggested match. </span>}
                    <span className="truncate">Approve: {candidate.target_label}</span>
                  </Button>
                ))}
                {displayedCandidates.find((candidate) => candidate.jev_recommended) && (
                  <span className="flex w-full items-center gap-1 text-xs text-primary" aria-live="polite">
                    <Sparkles className="h-3.5 w-3.5" />
                    Suggested match: {displayedCandidates.find((candidate) => candidate.jev_recommended)?.target_label}
                  </span>
                )}
                {candidateQuery.isFetching && <span className="text-xs text-muted-foreground">Searching...</span>}
                {!candidateQuery.isFetching && jevRankingQuery.isFetching && <span className="text-xs text-muted-foreground">Checking for a suggested match...</span>}
                {!jevRankingQuery.isFetching && jevRankingQuery.data?.ranking.choice_index === null && <span className="text-xs text-muted-foreground">No clear match to suggest; review the original choices.</span>}
                {jevRankingQuery.isError && <span className="text-xs text-amber-700 dark:text-amber-300">Match suggestions are unavailable; original order shown.</span>}
                {!candidateQuery.isFetching && (candidateQuery.data ?? []).length === 0 && (
                  <div className="grid w-full min-w-0 gap-2">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="relative min-w-0 flex-1">
                        <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          value={manualCandidateSearch}
                          onChange={(event) => setManualCandidateSearch(event.target.value)}
                          className="h-8 pl-7 text-xs"
                          placeholder={`Search ${selectedReviewItem.label.toLowerCase()} values`}
                        />
                      </div>
                      <label className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5"
                          checked={showAllManualCandidates}
                          onChange={(event) => setShowAllManualCandidates(event.target.checked)}
                        />
                        Show all
                      </label>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {manualCandidateQuery.isFetching && <span className="text-xs text-muted-foreground">Searching table...</span>}
                      {!manualCandidateQuery.isFetching && !showAllManualCandidates && manualCandidateSearch.trim().length < 2 && (
                        <span className="text-xs text-muted-foreground">No candidate values found. Search the table or enable Show all.</span>
                      )}
                      {!manualCandidateQuery.isFetching && (manualCandidateQuery.data ?? []).map((candidate) => (
                        <Button
                          key={`manual-${candidate.target_schema}.${candidate.target_table}.${candidate.target_id}`}
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 max-w-72 justify-start text-xs"
                          disabled={resolveCanonical.isPending || resolveLocal.isPending}
                          onClick={() => resolveCanonical.mutate({ item: selectedReviewItem, candidate })}
                          title={`Approve ${candidate.target_label} and remove ${selectedReviewItem.rawValue} from the review list`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span className="truncate">Approve: {candidate.target_label}</span>
                        </Button>
                      ))}
                      {!manualCandidateQuery.isFetching && (showAllManualCandidates || manualCandidateSearch.trim().length >= 2) && (manualCandidateQuery.data ?? []).length === 0 && (
                        <span className="text-xs text-muted-foreground">No table values found</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 whitespace-nowrap text-xs"
              disabled={resolveCanonical.isPending || resolveLocal.isPending}
              onClick={() => resolveLocal.mutate(selectedReviewItem)}
              title={`Keep ${selectedReviewItem.rawValue} only in Master Data and remove it from the review list`}
            >
              Dismiss: Keep In Master Data
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
