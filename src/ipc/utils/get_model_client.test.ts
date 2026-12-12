import { afterEach, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { normalizeModelSelection } from "./model_effort";
import { createDyadTextModel } from "@/main/nimi-model";
import {
  getModelClient,
  modelClientSupportsPdfInput,
} from "./get_model_client";

vi.mock("@/main/nimi-model", () => ({ createDyadTextModel: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  ["auto", "auto"],
  ["openai", "old-selection"],
  ["claude-code", "old-session"],
  ["custom", "my-server"],
])(
  "historical %s selections use the current Nimi binding",
  async (provider, name) => {
    const model = Object.assign(new MockLanguageModelV4({}), {
      supportsPdf: false,
    });
    vi.mocked(createDyadTextModel).mockResolvedValue(model);
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("unexpected vendor request"));
    const selection = await normalizeModelSelection({
      provider,
      name,
      effortLevel: "default",
    });
    const result = await getModelClient();
    expect(selection).toMatchObject(result.runtimeModel);
    expect(result.modelClient.model).toBe(model);
    expect(result.runtimeModel.provider).toBe("nimi");
    expect(modelClientSupportsPdfInput(result.modelClient)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  },
);
it("propagates a failed protected model capture without selecting a fallback", async () => {
  vi.mocked(createDyadTextModel).mockRejectedValueOnce(
    new Error("registration ended"),
  );
  await expect(getModelClient()).rejects.toThrow("registration ended");
});
