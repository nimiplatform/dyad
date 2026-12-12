import type { NimiElectronAppBusinessServices } from "@nimiplatform/kit/shell/electron/main";
import {
  createNimiLocalAppAIConsumptionClient,
  type NimiLocalAppTextTurnInput,
} from "@nimiplatform/sdk/app";
import { invalidateNimiSession, onNimiSessionReady } from "@/main/nimi-session";

/** Drive real turn admission and the published adapter without a live model or paid account. */
export function bindTestChat(
  onTurn: (input: NimiLocalAppTextTurnInput) => void,
  onSelection?: () => void,
) {
  invalidateNimiSession();
  const unexpected = async (): Promise<never> => {
    throw new Error("Unexpected model operation");
  };
  const ai = createNimiLocalAppAIConsumptionClient({
    text: {
      streamTurn: async (input) => {
        onTurn(input);
        return {
          events: (async function* () {
            yield {
              type: "delta",
              sequence: "1",
              traceId: "turn",
              itemIndex: 0,
              text: "Reply from the selected model.",
            };
            yield {
              type: "completed",
              sequence: "2",
              traceId: "turn",
              finishReason: "stop",
            };
          })(),
          cancel: async () => {},
        };
      },
    },
    scenario: { execute: unexpected },
    scenarioJobs: {
      submit: unexpected,
      get: unexpected,
      subscribe: unexpected,
      cancel: unexpected,
    },
    artifacts: {
      upload: unexpected,
      uploadStream: unexpected,
      read: unexpected,
    },
    voiceAssets: { list: unexpected, delete: unexpected },
  });
  onNimiSessionReady({
    ai,
    aiConfig: {
      get: async ({
        slotId,
        includeRecords,
      }: {
        slotId: string;
        includeRecords?: boolean;
      }) => {
        if (includeRecords) onSelection?.();
        return {
          record: { slotId, revision: "4" },
          revision: "4",
          effectiveSelections: [
            { capabilityContract: "text.generate", state: "ready" },
          ],
        };
      },
    },
  } as unknown as NimiElectronAppBusinessServices);
}
