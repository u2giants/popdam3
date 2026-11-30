import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1", email: "albert@example.com" }, loading: false }),
}));
vi.mock("@/hooks/useIsAdmin", () => ({
  useIsAdmin: () => ({ isRealAdmin: true, isLoading: false }),
}));
vi.mock("@/hooks/useAdminApi", () => ({
  useAdminApi: () => ({ call }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn() },
}));
vi.mock("@/components/settings/UsersTab", () => ({
  UsersSection: () => <div>UsersSection</div>,
  InvitationSection: () => <div>InvitationSection</div>,
}));
vi.mock("@/pages/settings/HelperPasswordCard", () => ({
  HelperPasswordCard: () => <div>HelperPasswordCard</div>,
}));

import SettingsPage from "@/pages/SettingsPage";

function renderSettingsPage(initialEntry = "/settings?tab=ai-settings") {
  (globalThis as Record<string, unknown>).__APP_COMMIT__ = "testsha";
  (globalThis as Record<string, unknown>).__APP_DATE__ = "2026-11-29T12:00:00Z";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <SettingsPage />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("SettingsPage AI Settings navigation", () => {
  beforeEach(() => {
    call.mockReset();
    call.mockImplementation(async (action: string) => {
      if (action === "get-config") {
        return {
          ok: true,
          config: {
            AI_MODELS: { value: [] },
            AI_TASK_MODELS: { value: {} },
            AI_MODEL_DISPLAY_NAMES: { value: {} },
            AI_MODEL_POOL: { value: {} },
            PDF_EXTRACTION_CONFIG: { value: {} },
            OPENAI_ROUTE: { value: "direct" },
            TAGGING_INSTRUCTIONS: { value: "" },
            OPENROUTER_API_KEY: { value: "", configured: false },
            GOOGLE_AI_API_KEY: { value: "", configured: false },
            META_API_KEY: { value: "", configured: false },
            SCALEDOWN_API_KEY: { value: "", configured: false },
            ANTHROPIC_API_KEY: { value: "", configured: false },
            OPENAI_API_KEY: { value: "", configured: false },
          },
        };
      }
      if (action === "get-openrouter-vision-models") {
        return { ok: true, models: [] };
      }
      return { ok: true };
    });
  });

  it("renders the top-level AI Settings tab and its 4 sub-tabs including embedded POP Admin views", async () => {
    renderSettingsPage("/settings?tab=ai-settings");

    expect(screen.getByRole("tab", { name: "AI Settings" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "AI Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "General" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step 1 · Model Pool" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Step 2 · AI Features" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "OpenRouter Providers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Step 1 · Model Pool" }));
    const poolFrame = await screen.findByTitle("PopDAM Step 1 Model Pool");
    expect(poolFrame).toHaveAttribute(
      "src",
      "https://admin.designflow.app/ai-settings?app=popdam&tab=model-pool&lockTab=1&embed=1",
    );

    fireEvent.click(screen.getByRole("button", { name: "Step 2 · AI Features" }));
    const featuresFrame = await screen.findByTitle("PopDAM Step 2 AI Features");
    expect(featuresFrame).toHaveAttribute(
      "src",
      "https://admin.designflow.app/ai-settings?app=popdam&tab=ai-features&lockTab=1&embed=1",
    );

    fireEvent.click(screen.getByRole("button", { name: "OpenRouter Providers" }));
    const orFrame = await screen.findByTitle("OpenRouter Providers");
    expect(orFrame).toHaveAttribute(
      "src",
      "https://admin.designflow.app/ai-settings?app=popdam&tab=openrouter-providers&lockTab=1&embed=1",
    );
  });

  it("opens directly to a deep-linked AI Settings sub-tab", async () => {
    renderSettingsPage("/settings?tab=ai-settings&sub=model-pool");
    expect(await screen.findByTitle("PopDAM Step 1 Model Pool")).toBeInTheDocument();
  });

  it("navigates from SettingsSearch to Step 2 · AI Features", async () => {
    renderSettingsPage("/settings?tab=general");

    const search = screen.getByPlaceholderText("Search settings…");
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "AI Features" } });

    const option = await screen.findByText("Step 2 · AI Features");
    fireEvent.mouseDown(option);

    expect(await screen.findByTitle("PopDAM Step 2 AI Features")).toBeInTheDocument();
  });
});
