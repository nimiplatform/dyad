/// <reference types="vite/client" />
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createWebNimiAppSession,
  type NimiRemoteAppConfig,
} from "@nimiplatform/kit/auth/app/web";
import {
  NimiAppAccessGate,
  NimiAppSessionProvider,
  useNimiAppSession,
} from "@nimiplatform/kit/auth/app";
import type {
  NimiAppScope,
  NimiAppWebView,
} from "@nimiplatform/kit/core/app-session";
import { NimiThemeProvider, TooltipProvider } from "@nimiplatform/kit/ui";
import {
  chatList,
  companionId,
  projectList,
  replyChunk,
  savedPlan,
} from "./companion-contract";
import { DyadModelSettings } from "./model-settings";

declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;
const session = createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__);
const language = navigator.language.startsWith("zh") ? "zh" : "en";
const copy = (en: string, zh: string) => (language === "zh" ? zh : en);

type Target = {
  targetRef: string;
  displayName: string;
  permittedOperations: readonly string[];
};
type Drafts = {
  getDraft(key: string): string;
  setDraft(key: string, value: string): void;
};

async function invoke(
  scope: NimiAppScope,
  target: Target,
  operation: string,
  input: object,
) {
  if (!target.permittedOperations.includes(operation))
    throw new Error(
      copy(
        "Allow this operation for the Dyad browser app in Home → Integrations.",
        "请在 Home 的集成页面为 Dyad 网页端授权这项操作。",
      ),
    );
  const api = scope.client.integration;
  scope.signal.throwIfAborted();
  let call = await api.invoke({
    targetRef: target.targetRef,
    operation,
    inputJson: JSON.stringify(input),
  });
  while (call.status === "accepted") {
    await new Promise((resolve) => setTimeout(resolve, 250));
    scope.signal.throwIfAborted();
    call = await api.getCall({ callId: call.callId });
  }
  scope.signal.throwIfAborted();
  if (call.status !== "completed")
    throw new Error(call.errorCode || call.status);
  return JSON.parse(call.resultJson);
}

async function readSavedReply(
  scope: NimiAppScope,
  target: Target,
  projectId: number,
  chatId: number,
) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    offset = 0,
    messageId: number | undefined;
  for (;;) {
    const chunk = replyChunk.parse(
      await invoke(scope, target, "dyad.chats.read_reply", {
        projectId,
        chatId,
        offset,
        ...(messageId === undefined ? {} : { messageId }),
      }),
    );
    if (chunk.messageId === null)
      return copy(
        "There is no saved reply in this chat yet.",
        "这段对话还没有已保存的回复。",
      );
    if (messageId !== undefined && chunk.messageId !== messageId)
      throw new Error("Reply changed during read.");
    const bytes = Uint8Array.from(atob(chunk.bytesBase64), (c) =>
      c.charCodeAt(0),
    );
    text += decoder.decode(bytes, { stream: chunk.nextOffset !== null });
    if (chunk.nextOffset === null) return text;
    if (!bytes.length || chunk.nextOffset !== offset + bytes.byteLength)
      throw new Error("Invalid reply continuation.");
    offset = chunk.nextOffset;
    messageId = chunk.messageId;
  }
}

function Workspace({ scope, drafts }: NimiAppWebView & { drafts: Drafts }) {
  const [targets, setTargets] = useState<readonly Target[]>([]);
  const [targetRef, chooseTarget] = useState("");
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [projectId, chooseProject] = useState(0);
  const [chats, setChats] = useState<{ id: number; title: string | null }[]>(
    [],
  );
  const [refresh, refreshFromPC] = useState(0);
  const [chatRevision, refreshChats] = useState(0);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"saving" | "reading" | null>(null);
  const target = targets.find((t) => t.targetRef === targetRef);
  const draftKey = JSON.stringify([targetRef, projectId]);
  const draft = drafts.getDraft(draftKey);

  function showError(e: unknown) {
    setError(e instanceof Error ? e.message : String(e));
  }
  function changeProject(id: number) {
    chooseProject(id);
    setChats([]);
    setReply("");
  }

  useEffect(() => {
    if (!scope) return;
    let current = true;
    scope.client.integration
      .listCatalog()
      .then((rows) => {
        if (!current || scope.signal.aborted) return;
        const online = rows.filter(
          (t) => t.integrationId === companionId && t.available,
        );
        const permitted = online.filter((t) =>
          t.permittedOperations.includes("dyad.projects.list"),
        );
        setTargets(permitted);
        chooseTarget((old) =>
          old
            ? permitted.some((t) => t.targetRef === old)
              ? old
              : ""
            : permitted.length === 1
              ? permitted[0].targetRef
              : "",
        );
        setError(
          !online.length
            ? copy("Open Dyad on your primary PC.", "请在主 PC 上打开 Dyad。")
            : !permitted.length
              ? copy(
                  "In Home → Integrations, allow this browser to list projects in Dyad.",
                  "请在 Home 的集成页面允许此网页端读取 Dyad 项目列表。",
                )
              : "",
        );
      })
      .catch((e) => {
        if (current && !scope.signal.aborted) showError(e);
      });
    return () => {
      current = false;
    };
  }, [scope, refresh]);

  useEffect(() => {
    if (!scope || !target) return;
    let current = true;
    invoke(scope, target, "dyad.projects.list", {})
      .then((raw) => {
        const rows = projectList.parse(raw).projects;
        if (!current) return;
        setProjects(rows);
        chooseProject((id) =>
          rows.some((p) => p.id === id) ? id : (rows[0]?.id ?? 0),
        );
      })
      .catch((e) => {
        if (current && !scope.signal.aborted) showError(e);
      });
    return () => {
      current = false;
    };
  }, [scope, target]);

  useEffect(() => {
    if (!scope || !target || !projectId) return;
    let current = true;
    invoke(scope, target, "dyad.chats.list", { projectId })
      .then((raw) => {
        if (current) setChats(chatList.parse(raw).chats);
      })
      .catch((e) => {
        if (current && !scope.signal.aborted) showError(e);
      });
    return () => {
      current = false;
    };
  }, [scope, target, projectId, chatRevision]);

  async function save() {
    if (!scope || !target || !projectId || busy || !draft.trim()) return;
    setBusy("saving");
    setError("");
    try {
      const result = savedPlan.parse(
        await invoke(scope, target, "dyad.plan.create", {
          projectId,
          prompt: draft,
        }),
      );
      setReply(result.text);
      drafts.setDraft(draftKey, "");
      refreshChats((n) => n + 1);
    } catch (e) {
      if (!scope.signal.aborted) showError(e);
    } finally {
      setBusy(null);
    }
  }

  async function openChat(id: number) {
    if (!scope || !target || busy) return;
    setBusy("reading");
    setError("");
    try {
      setReply(await readSavedReply(scope, target, projectId, id));
    } catch (e) {
      if (!scope.signal.aborted) showError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Dyad</h1>
        <DyadModelSettings />
      </header>
      {error && <p role="alert">{error}</p>}
      {(targets.length > 1 || (targets.length > 0 && !target)) && (
        <label className="block">
          {copy("Desktop workspace", "桌面工作区")}
          <select
            value={targetRef}
            disabled={!scope || !!busy}
            onChange={(e) => {
              chooseTarget(e.target.value);
              changeProject(0);
              setProjects([]);
            }}
          >
            <option value="">{copy("Choose a workspace", "选择工作区")}</option>
            {targets.map((t) => (
              <option key={t.targetRef} value={t.targetRef}>
                {t.displayName}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex items-end gap-3">
        <label className="block flex-1">
          {copy("Project on your PC", "主 PC 上的项目")}
          <select
            className="mt-1 block w-full rounded border p-2"
            value={projectId}
            disabled={!scope || !target || !!busy}
            onChange={(e) => changeProject(Number(e.target.value))}
          >
            {(!target || !projects.length) && (
              <option value={0}>
                {copy("No project available", "暂无可用项目")}
              </option>
            )}
            {target &&
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          className="rounded border px-3 py-2"
          disabled={!scope || !!busy}
          onClick={() => refreshFromPC((n) => n + 1)}
        >
          {copy("Refresh", "刷新")}
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-2"
      >
        <label className="block">
          {copy("What would you like to build?", "你想做什么应用？")}
          <textarea
            className="mt-1 block min-h-28 w-full rounded border p-3"
            value={draft}
            maxLength={8000}
            onChange={(e) => drafts.setDraft(draftKey, e.target.value)}
            disabled={!projectId || !target || busy === "saving"}
          />
        </label>
        <button
          type="submit"
          className="rounded bg-primary px-4 py-2 text-primary-foreground"
          disabled={!scope || !target || !projectId || !draft.trim() || !!busy}
        >
          {busy === "saving"
            ? copy("Preparing plan…", "正在生成方案…")
            : copy("Generate and save plan", "生成并保存方案")}
        </button>
        <p className="text-sm">
          {copy(
            "The configured model receives the project name and brief. Dyad saves the plan as a new chat on your PC.",
            "模型会收到项目名称和需求。Dyad 会将方案保存为主 PC 上的一段新对话。",
          )}
        </p>
      </form>
      {target && chats.length > 0 && (
        <section>
          <h2 className="font-semibold">{copy("Recent chats", "近期对话")}</h2>
          <ul>
            {chats.map((chat) => (
              <li key={chat.id}>
                <button
                  className="py-1 text-left underline"
                  type="button"
                  onClick={() => void openChat(chat.id)}
                  disabled={!scope || !!busy}
                >
                  {chat.title || copy("Untitled chat", "未命名对话")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {reply && (
        <article className="whitespace-pre-wrap" aria-live="polite">
          {reply}
        </article>
      )}
    </main>
  );
}

function AccountWorkspace() {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  return (
    <NimiAppAccessGate
      title="Dyad"
      language={language}
      retainWebView
      webApp={{}}
    >
      {(view) => (
        <Workspace
          key={view.viewKey}
          {...view}
          drafts={{
            getDraft: (key) => drafts.get(key) ?? "",
            setDraft: (key, value) =>
              setDrafts((old) => {
                const next = new Map(old);
                if (value) next.set(key, value);
                else next.delete(key);
                return next;
              }),
          }}
        />
      )}
    </NimiAppAccessGate>
  );
}

function WebApp() {
  const { snapshot } = useNimiAppSession();
  return (
    <AccountWorkspace
      key={
        snapshot.identity.status === "signed-in"
          ? snapshot.identity.viewKey
          : "signed-out"
      }
    />
  );
}
const root = createRoot(document.getElementById("root")!);
root.render(
  <StrictMode>
    <NimiThemeProvider accentPack="nimi-accent">
      <TooltipProvider>
        <NimiAppSessionProvider session={session}>
          <WebApp />
        </NimiAppSessionProvider>
      </TooltipProvider>
    </NimiThemeProvider>
  </StrictMode>,
);
void session.start();
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    session.dispose();
    root.unmount();
  });
