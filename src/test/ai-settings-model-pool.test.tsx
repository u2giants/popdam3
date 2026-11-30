import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiModelPoolTab } from "@/components/settings/ai-settings/AiModelPoolTab";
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

const catalogModels: CatalogVisionModel[] = [
  {
    id: "anthropic/claude-sonnet-4",
    name: "Claude Sonnet 4",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named", "required", "auto"],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.000003", completion: "0.000015" },
  },
  {
    id: "openai/gpt-5",
    name: "GPT-5",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named", "required", "auto"],
    inputModalities: ["text"],
    imageInput: false,
    pricing: { prompt: "0.00000125", completion: "0.00001" },
  },
  {
    id: "meta-direct/muse-spark-1.3-contributor",
    name: "Meta Muse Spark 1.3 Contributor",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["auto"],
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
    id: "scaledown/classify",
    name: "ScaleDown: Classify (direct API)",
    supportsTools: false,
    supportsStructuredOutputs: false,
    supportsResponseFormat: false,
    toolChoiceModes: [],
    inputModalities: ["text"],
    imageInput: false,
    pricing: { prompt: "0.00000005", completion: "0" },
  },
  {
    id: "scaledown/compress",
    name: "ScaleDown: Compress (direct API)",
    supportsTools: false,
    supportsStructuredOutputs: false,
    supportsResponseFormat: false,
    toolChoiceModes: [],
    inputModalities: ["text"],
    imageInput: false,
    pricing: { prompt: "0.00000005", completion: "0" },
  },
  {
    id: "scaledown/extract",
    name: "ScaleDown: Extract (direct API)",
    supportsTools: false,
    supportsStructuredOutputs: false,
    supportsResponseFormat: false,
    toolChoiceModes: [],
    inputModalities: ["text"],
    imageInput: false,
    pricing: { prompt: "0.00000005", completion: "0" },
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
  {
    id: "openai-direct/gpt-5",
    name: "GPT-5 (direct API)",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named", "required", "auto"],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.00000125", completion: "0.00001" },
  },
  {
    id: "anthropic-direct/claude-sonnet-4-5",
    name: "Claude Sonnet 4.5 (direct API)",
    supportsTools: true,
    supportsStructuredOutputs: true,
    supportsResponseFormat: true,
    toolChoiceModes: ["named", "required", "auto"],
    inputModalities: ["text", "image"],
    imageInput: true,
    pricing: { prompt: "0.000003", completion: "0.000015" },
  },
];

const defaultKeys: Record<AiModelKeyField, boolean> = {
  openRouterKey: true,
  googleKey: false,
  metaKey: true,
  scaleDownKey: false,
  anthropicKey: false,
  openaiKey: false,
};

function renderPoolTab({
  savedModelPool = {
    openrouter: ["anthropic/claude-sonnet-4", "openai/gpt-5"],
    "meta-direct": ["meta-direct/muse-spark-1.3-contributor"],
  },
  savedTaskModels = {},
  savedPdfVisionModel = "",
  configuredKeys = defaultKeys,
  providerErrors = {},
  onRefreshCatalog = vi.fn().mockResolvedValue(undefined),
}: {
  savedModelPool?: AiModelPool;
  savedTaskModels?: Record<string, string>;
  savedPdfVisionModel?: string;
  configuredKeys?: Record<AiModelKeyField, boolean>;
  providerErrors?: Record<string, string>;
  onRefreshCatalog?: () => Promise<void>;
} = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AiModelPoolTab
        configLoaded={true}
        configuredKeys={configuredKeys}
        savedModelPool={savedModelPool}
        savedTaskModels={savedTaskModels}
        savedDisplayNames={{}}
        savedPdfVisionModel={savedPdfVisionModel}
        catalogModels={catalogModels}
        catalogWarning={null}
        providerErrors={providerErrors}
        loadingModels={false}
        fetchingModels={false}
        modelsError={null}
        onRefreshCatalog={onRefreshCatalog}
      />
    </QueryClientProvider>,
  );
  return { onRefreshCatalog };
}

describe("AiModelPoolTab (Step 1 — Model Pool)", () => {
  beforeEach(() => {
    call.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("renders per-provider cards and expands models when clicked or filtered", () => {
    renderPoolTab();

    expect(screen.getByText("Step 1 — Model Pool")).toBeInTheDocument();
    expect(screen.getByText("OpenRouter")).toBeInTheDocument();
    expect(screen.getByText("Google Gemini (direct)")).toBeInTheDocument();
    expect(screen.getByText("Meta (Muse, direct)")).toBeInTheDocument();
    expect(screen.getByText("ScaleDown (direct)")).toBeInTheDocument();
    expect(screen.getByText("OpenAI")).toBeInTheDocument();
    expect(screen.getByText("Anthropic")).toBeInTheDocument();

    // Collapsed until Show models or filter is active
    expect(screen.queryByText("anthropic/claude-sonnet-4")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Show models" })[0]);
    expect(screen.getByText("anthropic/claude-sonnet-4")).toBeInTheDocument();
    expect(screen.getByText("openai/gpt-5")).toBeInTheDocument();
  });

  it("auto-expands and filters models by search and Ticked only", () => {
    renderPoolTab({
      savedModelPool: {
        openrouter: ["anthropic/claude-sonnet-4"],
        "google-direct": [],
        "meta-direct": [],
        "scaledown-direct": [],
      },
    });

    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "sonnet" } });
    expect(screen.getByText("anthropic/claude-sonnet-4")).toBeInTheDocument();
    expect(screen.queryByText("openai/gpt-5")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Ticked only"));
    expect(screen.getByText("anthropic/claude-sonnet-4")).toBeInTheDocument();
    expect(screen.queryByText("openai/gpt-5")).not.toBeInTheDocument();
  });

  it("saves a provider API key inline and refreshes catalog when supported", async () => {
    call
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, config: { GOOGLE_AI_API_KEY: { value: "", configured: true } } });
    const { onRefreshCatalog } = renderPoolTab();

    fireEvent.change(screen.getByLabelText("Google Gemini (direct) API Key"), { target: { value: "AIza-test-key" } });
    fireEvent.submit(screen.getByLabelText("Google Gemini (direct) API Key").closest("form")!);

    await waitFor(() => expect(call).toHaveBeenNthCalledWith(1, "set-config", {
      entries: { GOOGLE_AI_API_KEY: "AIza-test-key" },
    }));
    await waitFor(() => expect(onRefreshCatalog).toHaveBeenCalledOnce());
    expect(toastSuccess).toHaveBeenCalledWith("Google Gemini (direct) API key saved");
  });

  it("refuses to untick a model currently assigned to a connected AI feature", () => {
    renderPoolTab({
      savedTaskModels: { vision_tagging: "anthropic/claude-sonnet-4" },
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Show models" })[0]);
    expect(screen.getByText("In use")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Untick anthropic/claude-sonnet-4" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Still used by Image Tagging. Choose other models for them in Step 2 — AI Features first.",
    );
    expect(call).not.toHaveBeenCalled();
  });

  it("saves and verifies Model Pool edits through the sticky bar", async () => {
    call
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: true,
        config: {
          AI_MODEL_POOL: {
            value: {
              openrouter: ["anthropic/claude-sonnet-4"],
              "meta-direct": ["meta-direct/muse-spark-1.3-contributor"],
            },
          },
        },
      });

    renderPoolTab();

    fireEvent.click(screen.getAllByRole("button", { name: "Show models" })[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Untick openai/gpt-5" }));
    expect(screen.getByText(/not saved yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(call).toHaveBeenNthCalledWith(1, "set-config", {
      entries: {
        AI_MODEL_POOL: {
          openrouter: ["anthropic/claude-sonnet-4"],
          "meta-direct": ["meta-direct/muse-spark-1.3-contributor"],
        },
      },
    }));
    expect(call).toHaveBeenNthCalledWith(2, "get-config", { keys: ["AI_MODEL_POOL"] });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Model Pool saved"));
  });

  it("undoes unsaved pool ticks", () => {
    renderPoolTab();

    fireEvent.click(screen.getAllByRole("button", { name: "Show models" })[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Untick openai/gpt-5" }));
    expect(screen.getByText(/not saved yet/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo changes" }));
    expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument();
  });

  it("shows OpenAI, Anthropic, and all four ScaleDown models plus provider errors", () => {
    renderPoolTab({
      configuredKeys: { ...defaultKeys, openaiKey: true, anthropicKey: true, scaleDownKey: true },
      providerErrors: { "openai-direct": "Provider answered HTTP 401" },
    });

    expect(screen.getByText(/Provider answered HTTP 401/)).toBeInTheDocument();
    expect(screen.getByText("4 ticked of 4 available · all + future")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "scaledown/" } });
    expect(screen.getByText("scaledown/classify")).toBeInTheDocument();
    expect(screen.getByText("scaledown/compress")).toBeInTheDocument();
    expect(screen.getByText("scaledown/extract")).toBeInTheDocument();
    expect(screen.getByText("scaledown/summarize")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "openai-direct/" } });
    expect(screen.getByText("openai-direct/gpt-5")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter models"), { target: { value: "anthropic-direct/" } });
    expect(screen.getByText("anthropic-direct/claude-sonnet-4-5")).toBeInTheDocument();
  });

  it("refreshes models immediately after saving an OpenAI or Anthropic API key", async () => {
    call
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, config: { ANTHROPIC_API_KEY: { value: "", configured: true } } });
    const { onRefreshCatalog } = renderPoolTab();

    fireEvent.change(screen.getByLabelText("Anthropic API Key"), { target: { value: "sk-ant-test" } });
    fireEvent.submit(screen.getByLabelText("Anthropic API Key").closest("form")!);

    await waitFor(() => expect(call).toHaveBeenNthCalledWith(1, "set-config", {
      entries: { ANTHROPIC_API_KEY: "sk-ant-test" },
    }));
    await waitFor(() => expect(onRefreshCatalog).toHaveBeenCalledOnce());
  });
});
