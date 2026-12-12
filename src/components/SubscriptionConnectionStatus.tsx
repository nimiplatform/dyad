import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSubscriptionAccount } from "@/hooks/useSubscriptionAccount";
import { useDeepLink } from "@/contexts/DeepLinkContext";
import { queryKeys } from "@/lib/queryKeys";
import { ipc } from "@/ipc/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog";
import { Button } from "./ui/button";

/** Mounted once, so closing the picker does not interrupt sign-in completion. */
export function SubscriptionConnectionStatus() {
  const status = useSubscriptionAccount();
  const client = useQueryClient();
  const { lastDeepLink, clearLastDeepLink } = useDeepLink();
  useEffect(() => {
    if (lastDeepLink?.type !== "chatgpt-connected") return;
    void client.invalidateQueries({ queryKey: queryKeys.settings.all });
    clearLastDeepLink();
  }, [lastDeepLink, clearLastDeepLink, client]);
  const close = async () => {
    await ipc.settings.acknowledgeSubscriptionConnection();
    await client.invalidateQueries({
      queryKey: queryKeys.settings.codexSubscription,
    });
  };
  return (
    <Dialog
      open={Boolean(
        status.data?.connected &&
        !status.data.pending &&
        status.data.celebrationPending,
      )}
      onOpenChange={(open) => {
        if (!open) void close();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {status.data?.setupError
              ? "Check your subscription"
              : "Subscription connected"}
          </DialogTitle>
          <DialogDescription>
            Dyad has updated your account. Your current chat model and draft are
            unchanged.
          </DialogDescription>
        </DialogHeader>
        {status.data?.setupError && (
          <p role="alert">
            Dyad could not finish updating this subscription. Check the account
            settings and try again.
          </p>
        )}
        <DialogFooter>
          <Button onClick={() => void close()}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
