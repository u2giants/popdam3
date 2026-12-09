import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiFeaturesTab } from "@/components/settings/ai-settings/AiFeaturesTab";
import type { CatalogVisionModel } from "@/components/settings/ai-settings/useAiSettingsData";
import type { AiModelKeyField } from "@/lib/ai-model-config-save";
import type { AiModelPool } from "@/lib/ai-model-options";

const { call, toastSuccess, toastError } = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/hooks/useAdminApi", () => ({ useAdminApi: () => ({ call }) }));
vi.mock("sonner", () => ({
  toast: {
    success: toastSuccess,
    error: toastError,
    loading: vi.fn(),
  },
}));

const metaModelId = "meta-direct/muse-spark-1.3-contributor";

const catalogModels: CatalogVisionModel[] = [
  {
    id: metaModelId,
    name: "Muse Spark Contributor",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named"],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.0000001", completion: "0.0000002" },
  },
  {
    id: "google-direct/gemini-3.8-flash:batch",
    name: "Google Gemini 3.8 Flash Batch",
    supportsTools: false,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: [],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: null,
  },
  {
    id: "openai/hidden-model",
    name: "Hidden by pool",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named"],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.000001", completion: "0.000001" },
  },
  {
    id: "scaledown/summarize",
    name: "ScaleDown: Summarize (direct API)",
    supportsTools: false,
    supportsStructuredOutputs: false,
    supportsResponseFormat: false,
    toolChoiceModes: [],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.00000005", completion: "0" },
  },
];

const defaultKeys: Record<AiModelKeyField, boolean> = {
  openRouterKey: false,
  googleKey: false,
  metaKey: true,
  scaleDownKey: false,
  anthropicKey: false,
  openaiKey: false,
};

function renderFeaturesTab({
  savedModelPool = { "meta-direct": [metaModelId], openrouter: [], "scaledown-direct": ["scaledown/summarize"] },
  savedTaskModels = {
    vision_tagging: metaModelId,
    text_classification: metaModelId,
    pdf_extraction: metaModelId,
  },
  savedPdfVisionModel = metaModelId,
  configuredKeys = defaultKeys,
}: {
  savedModelPool?: AiModelPool;
  savedTaskModels?: Record<string, string>;
  savedPdfVisionModel?: string;
  configuredKeys?: Record<AiModelKeyField, boolean>;
} = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onNavigate = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <AiFeaturesTab
        configLoaded={true}
        configuredKeys={configuredKeys}
        savedModelPool={savedModelPool}
        savedTaskModels={savedTaskModels}
        savedDisplayNames={{}}
        savedPdfVisionModel={savedPdfVisionModel}
        catalogModels={catalogModels}
        loadingModels={false}
        onNavigate={onNavigate}
      />
    </QueryClientProvider>,
  );
  return { onNavigate };
}

describe("AiFeaturesTab (Step 2 — AI Features)", () => {
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    call.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("groups features by area and marks unconnected features as not switched over yet", () => {
    renderFeaturesTab();

    expect(screen.getByText("Step 2 — AI Features")).toBeInTheDocument();
    expect(screen.getByText("Tagging & Classification")).toBeInTheDocument();
    expect(screen.getByText("PDF & Documents")).toBeInTheDocument();
    expect(screen.getByText("Search & Assistants")).toBeInTheDocument();

    expect(within(screen.getByRole("region", { name: "Rich PDF Extraction" })).getByRole("combobox", { name: "Rich PDF Extraction" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Grid AI Helper" })).toHaveTextContent("Not switched over yet");
    expect(screen.getByRole("region", { name: "Master Data JEV Matching" })).toHaveTextContent("Not switched over yet");
  });

  it("restricts dropdown choices to ticked pool models and keeps ScaleDown in PDF Text Extraction only", async () => {
    renderFeaturesTab();

    const imageTaggingCard = screen.getByRole("region", { name: "Image Tagging" });
    const imageSelect = within(imageTaggingCard).getByRole("combobox", { name: "Image Tagging" });
    fireEvent.click(imageSelect);
    expect(await screen.findByRole("option", { name: new RegExp(metaModelId) })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /openai\/hidden-model/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /scaledown\/summarize/ })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });

    const pdfCard = screen.getByRole("region", { name: "PDF Text Extraction" });
    fireEvent.click(within(pdfCard).getByRole("combobox", { name: "PDF Text Extraction" }));
    expect(await screen.findByRole("option", { name: /scaledown\/summarize/ })).toBeInTheDocument();
  });

  it("warns when PDF Text Extraction selects ScaleDown without a saved key", () => {
    renderFeaturesTab({
      savedTaskModels: {
        vision_tagging: metaModelId,
        text_classification: metaModelId,
        pdf_extraction: "scaledown/summarize",
      },
    });

    expect(screen.getByText(/No ScaleDown API key is saved/)).toBeInTheDocument();
  });

  it("saves a single feature change while keeping other features untouched", async () => {
    const nextTaskModels = {
      vision_tagging: metaModelId,
      text_classification: metaModelId,
      pdf_extraction: "scaledown/summarize",
    };
    call
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, config: { AI_TASK_MODELS: { value: nextTaskModels } } });

    renderFeaturesTab();

    const pdfCard = screen.getByRole("region", { name: "PDF Text Extraction" });
    fireEvent.click(within(pdfCard).getByRole("combobox", { name: "PDF Text Extraction" }));
    fireEvent.click(await screen.findByRole("option", { name: /scaledown\/summarize/ }));

    expect(within(pdfCard).getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(within(pdfCard).getByRole("button", { name: "Undo" })).toBeInTheDocument();

    fireEvent.click(within(pdfCard).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(call).toHaveBeenNthCalledWith(1, "set-config", {
      entries: { AI_TASK_MODELS: nextTaskModels },
    }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Saved PDF Text Extraction."));
  });

  it("navigates to Vision Bake-Off when clicking Open Vision Bake-Off", () => {
    const { onNavigate } = renderFeaturesTab();
    fireEvent.click(screen.getByRole("button", { name: /Open Vision Bake-Off/ }));
    expect(onNavigate).toHaveBeenCalledWith("processing", "ai-bakeoff");
  });
});
