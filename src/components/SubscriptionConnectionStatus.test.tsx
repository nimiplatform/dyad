import "@testing-library/jest-dom/vitest";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SubscriptionConnectionStatus } from "./SubscriptionConnectionStatus";
const mocks = vi.hoisted(() => ({
  status: {
    connected: true,
    pending: false,
    celebrationPending: true,
    setupError: undefined as string | undefined,
  },
  acknowledge: vi.fn(),
}));
vi.mock("@/hooks/useSubscriptionAccount", () => ({
  useSubscriptionAccount: () => ({ data: mocks.status }),
}));
vi.mock("@/contexts/DeepLinkContext", () => ({ useDeepLink: () => ({}) }));
vi.mock("@/ipc/types", () => ({
  ipc: { settings: { acknowledgeSubscriptionConnection: mocks.acknowledge } },
}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.acknowledge.mockResolvedValue(undefined);
  mocks.status = {
    connected: true,
    pending: false,
    celebrationPending: true,
    setupError: undefined,
  };
});
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <SubscriptionConnectionStatus />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
it("acknowledges the account update without asking for a model or resuming a draft", async () => {
  setup();
  expect(
    screen.getByText(/current chat model and draft are unchanged/),
  ).toBeVisible();
  expect(mocks.acknowledge).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledOnce());
});

it.each(["pending", "not-connected", "acknowledged"])(
  "does not show a confirmation when the account is %s",
  (state) => {
    if (state === "pending") mocks.status.pending = true;
    if (state === "not-connected") mocks.status.connected = false;
    if (state === "acknowledged") mocks.status.celebrationPending = false;
    setup();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.acknowledge).not.toHaveBeenCalled();
  },
);

it("reports incomplete setup without claiming a saved prompt was sent", () => {
  mocks.status.setupError = "Models unavailable";
  setup();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Check the account settings",
  );
  expect(screen.queryByText("Subscription connected")).toBeNull();
});
