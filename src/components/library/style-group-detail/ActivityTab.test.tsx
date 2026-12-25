import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import type { Asset } from "@/types/assets";
import { ActivityTab } from "./ActivityTab";

const group = { asset_count: 2, updated_at: "2026-10-26T12:00:00Z" } as StyleGroup;

// `satisfies` makes the type check fail here when one of these columns is renamed or removed.
const tagged = {
  ingested_at: "2026-10-26T12:00:00Z",
  ai_tagged_at: "2026-10-27T12:00:00Z",
  ai_model: "provider/model-name",
} satisfies Partial<Asset>;

afterEach(cleanup);

describe("ActivityTab", () => {
  it("shows when the file was tagged and by which model", () => {
    render(<ActivityTab group={group} detailAsset={tagged as Asset} />);
    expect(screen.getByText(/Oct 27, 2026.*model-name/)).toBeInTheDocument();
  });

  it("shows no tagging event for a file that was not tagged", () => {
    render(<ActivityTab group={group} detailAsset={{ ...tagged, ai_tagged_at: null } as Asset} />);
    expect(screen.queryByText(/model-name/)).not.toBeInTheDocument();
  });
});
