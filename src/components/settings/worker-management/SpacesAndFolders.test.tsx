import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { SpacesConfigSettings } from "@/components/settings/worker-management/SpacesAndFolders";

const LOADED = "2026-12-25T10:00:00+00:00";

function answer(config: Record<string, unknown>) {
  return {
    ok: true,
    config: Object.fromEntries(
      Object.entries(config).map(([key, value]) => [key, { value, updated_at: LOADED }]),
    ),
  };
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SpacesConfigSettings />
    </QueryClientProvider>,
  );
}

function saves() {
  return call.mock.calls.filter(([action]) => action === "set-config");
}

describe("SpacesConfigSettings bucket_name (#2354)", () => {
  beforeEach(() => {
    call.mockReset();
  });

  it("displays bucket_name and saves only bucket_name when only bucket_name is stored", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket_name: "real-bucket",
              region: "nyc3",
              endpoint: "https://nyc3.example.test",
              public_base_url: "https://real.example.test",
            },
          })
        : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("real-bucket");

    fireEvent.change(bucketInput, { target: { value: "updated-bucket" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1]).toEqual({
      entries: {
        SPACES_CONFIG: {
          bucket_name: "updated-bucket",
          region: "nyc3",
          endpoint: "https://nyc3.example.test",
          public_base_url: "https://real.example.test",
        },
      },
      expected_updated_at: { SPACES_CONFIG: LOADED },
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });

  it("displays legacy bucket and saves it as bucket_name without keeping bucket", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket: "legacy-bucket",
              region: "ams3",
              endpoint: "https://ams3.example.test",
              public_base_url: "https://legacy.example.test",
            },
          })
        : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("legacy-bucket");

    fireEvent.change(bucketInput, { target: { value: "migrated-bucket" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1].entries.SPACES_CONFIG).toEqual({
      bucket_name: "migrated-bucket",
      region: "ams3",
      endpoint: "https://ams3.example.test",
      public_base_url: "https://legacy.example.test",
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });

  it("prefers bucket_name when both are stored and drops legacy bucket when saving bucket", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket_name: "real-bucket",
              bucket: "stale-bucket",
              region: "nyc3",
              endpoint: "https://nyc3.example.test",
              public_base_url: "https://real.example.test",
            },
          })
        : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("real-bucket");

    fireEvent.change(bucketInput, { target: { value: "new-real-bucket" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1].entries.SPACES_CONFIG).toEqual({
      bucket_name: "new-real-bucket",
      region: "nyc3",
      endpoint: "https://nyc3.example.test",
      public_base_url: "https://real.example.test",
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });

  it("drops stale legacy bucket even when saving a different field", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket_name: "real-bucket",
              bucket: "stale-bucket",
              region: "nyc3",
              endpoint: "https://nyc3.example.test",
              public_base_url: "https://real.example.test",
            },
          })
        : { ok: true },
    );

    show();
    expect(await screen.findByLabelText("Bucket")).toHaveValue("real-bucket");

    fireEvent.change(screen.getByPlaceholderText("nyc3"), { target: { value: "sfo3" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1].entries.SPACES_CONFIG).toEqual({
      bucket_name: "real-bucket",
      region: "sfo3",
      endpoint: "https://nyc3.example.test",
      public_base_url: "https://real.example.test",
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });

  it("falls back to legacy bucket when bucket_name is empty and saves as bucket_name", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket_name: "",
              bucket: "fallback-bucket",
              region: "nyc3",
              endpoint: "https://nyc3.example.test",
              public_base_url: "https://fallback.example.test",
            },
          })
        : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("fallback-bucket");

    fireEvent.change(screen.getByPlaceholderText("nyc3"), { target: { value: "ams3" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1].entries.SPACES_CONFIG).toEqual({
      bucket_name: "fallback-bucket",
      region: "ams3",
      endpoint: "https://nyc3.example.test",
      public_base_url: "https://fallback.example.test",
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });

  it("keeps the bucket input empty when cleared even if legacy bucket was stored", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config"
        ? answer({
            SPACES_CONFIG: {
              bucket: "legacy-bucket",
              region: "nyc3",
              endpoint: "https://nyc3.example.test",
              public_base_url: "https://legacy.example.test",
            },
          })
        : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("legacy-bucket");

    fireEvent.change(bucketInput, { target: { value: "" } });
    expect(bucketInput).toHaveValue("");
  });

  it("uses bucket_name for defaults when SPACES_CONFIG is missing", async () => {
    call.mockImplementation(async (action: string) =>
      action === "get-config" ? { ok: true, config: {} } : { ok: true },
    );

    show();
    const bucketInput = await screen.findByLabelText("Bucket");
    expect(bucketInput).toHaveValue("popdam");

    fireEvent.change(bucketInput, { target: { value: "custom-bucket" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Spaces Config/ }));

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1].entries.SPACES_CONFIG).toEqual({
      bucket_name: "custom-bucket",
      region: "nyc3",
      endpoint: "https://nyc3.digitaloceanspaces.com",
      public_base_url: "https://popdam.nyc3.digitaloceanspaces.com",
    });
    expect(saves()[0][1].entries.SPACES_CONFIG).not.toHaveProperty("bucket");
  });
});
