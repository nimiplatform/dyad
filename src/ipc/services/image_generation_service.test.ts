import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { apps } from "@/db/schema";
import { DyadErrorKind } from "@/errors/dyad_error";
import { appOperationCoordinator } from "@/ipc/services/app_operation_coordinator";
import {
  type HandlerTestHarness,
  setupHandlerTestHarness,
} from "@/testing/handler_test_harness";
import { generateDyadImage } from "@/main/nimi-media";
vi.mock("@/main/nimi-media", () => ({ generateDyadImage: vi.fn() }));

import { ImageGenerationService } from "./image_generation_service";

vi.mock("@/main/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/main/settings")>();
  return {
    ...actual,
    readSettings: () => ({
      ...actual.DEFAULT_SETTINGS,
      providerSettings: { auto: { apiKey: { value: "test-api-key" } } },
    }),
  };
});

vi.mock("@/paths/paths", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/paths/paths")>();
  const { default: nodePath } = await import("node:path");
  const { default: nodeOs } = await import("node:os");
  return {
    ...actual,
    getDyadAppPath: (appPath: string) =>
      nodePath.join(nodeOs.tmpdir(), "dyad-image-generation-tests", appPath),
  };
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("ImageGenerationService", () => {
  const tempBase = path.join(os.tmpdir(), "dyad-image-generation-tests");
  let harness: HandlerTestHarness;
  let appId: number;
  let service: ImageGenerationService;

  beforeEach(() => {
    vi.mocked(generateDyadImage)
      .mockReset()
      .mockImplementation(async (_prompt, signal) => ({
        ext: "png",
        bytes: Buffer.from("image"),
        signal: signal!,
      }));
    fs.rmSync(tempBase, { recursive: true, force: true });
    harness = setupHandlerTestHarness();
    service = new ImageGenerationService();
    const result = harness.db
      .insert(apps)
      .values({ name: "Test app", path: "test-app" })
      .run();
    appId = Number(result.lastInsertRowid);
    fs.mkdirSync(path.join(tempBase, "test-app"), { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    harness.dispose();
    fs.rmSync(tempBase, { recursive: true, force: true });
  });

  function generate(requestId: string) {
    return service.generate({
      requestId,
      prompt: "A tiny lighthouse",
      themeMode: "plain",
      targetAppId: appId,
    });
  }

  async function cancel(requestId: string): Promise<{ cancelled: boolean }> {
    return { cancelled: service.cancel(requestId) };
  }

  it("rejects admission while an app deletion or reset fence is active", () => {
    service.beginAppDeletion(appId);
    expect(() => generate("during-delete")).toThrow("The app is being deleted");
    service.endAppDeletion(appId);

    service.beginReset();
    expect(() => generate("during-reset")).toThrow("The app is being deleted");
    service.endReset();
  });

  it("aborts the active Runtime request and clears its registration", async () => {
    vi.mocked(generateDyadImage).mockImplementationOnce(
      (_prompt, signal) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener("abort", () => reject(signal!.reason), {
            once: true,
          });
        }),
    );
    const generation = generate("generation-phase");
    await vi.waitFor(() => expect(generateDyadImage).toHaveBeenCalledOnce());
    expect(service.cancel("generation-phase")).toBe(true);
    await expect(generation).rejects.toMatchObject({
      kind: DyadErrorKind.UserCancelled,
    });
    expect(service.cancel("generation-phase")).toBe(false);
  });

  it("preserves the bytes and format reported by the terminal artifact", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    vi.mocked(generateDyadImage).mockImplementationOnce(
      async (_prompt, signal) => ({ bytes, ext: "jpg", signal: signal! }),
    );
    const image = await generate("jpeg-artifact");
    expect(image.fileName).toMatch(/\.jpg$/);
    expect(await fs.promises.readFile(image.filePath)).toEqual(bytes);
  });

  it("does not write an artifact returned by an invalidated session", async () => {
    vi.mocked(generateDyadImage).mockResolvedValueOnce({
      bytes: Buffer.from("late"),
      ext: "png",
      signal: AbortSignal.abort(),
    });
    await expect(generate("old-scope")).rejects.toMatchObject({
      kind: DyadErrorKind.UserCancelled,
    });
    expect(
      fs.existsSync(path.join(tempBase, "test-app", ".dyad", "media")),
    ).toBe(false);
  });

  it("checks for cancellation inside the media lock before writing", async () => {
    const mkdirStarted = deferred<void>();
    const releaseMkdir = deferred<void>();
    vi.spyOn(fs.promises, "mkdir").mockImplementationOnce(async () => {
      mkdirStarted.resolve();
      await releaseMkdir.promise;
      return undefined;
    });
    const writeFile = vi.spyOn(fs.promises, "writeFile");

    const generation = generate("pre-write-phase");
    await mkdirStarted.promise;
    await expect(cancel("pre-write-phase")).resolves.toEqual({
      cancelled: true,
    });
    releaseMkdir.resolve();

    await expect(generation).rejects.toMatchObject({
      kind: DyadErrorKind.UserCancelled,
    });
    expect(writeFile).not.toHaveBeenCalledWith(
      expect.stringMatching(/\.tmp$/),
      expect.any(Buffer),
      expect.anything(),
    );
  });

  it("aborts and cleans up a file write when generation is cancelled", async () => {
    const writeStarted = deferred<void>();
    const originalWriteFile = fs.promises.writeFile;
    const writeFile = vi
      .spyOn(fs.promises, "writeFile")
      .mockImplementation(async (file, data, options) => {
        if (!String(file).endsWith(".tmp")) {
          return originalWriteFile(file, data, options);
        }
        const signal = (options as { signal?: AbortSignal } | undefined)
          ?.signal;
        writeStarted.resolve();
        if (!signal) throw new Error("File write must be cancellable");
        signal.throwIfAborted();
        await new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        );
      });
    const rename = vi.spyOn(fs.promises, "rename");
    const rm = vi.spyOn(fs.promises, "rm");

    const generation = generate("file-write-phase");
    await writeStarted.promise;
    await expect(cancel("file-write-phase")).resolves.toEqual({
      cancelled: true,
    });

    await expect(generation).rejects.toMatchObject({
      kind: DyadErrorKind.UserCancelled,
    });
    expect(writeFile).toHaveBeenCalledWith(
      expect.stringMatching(/\.tmp$/),
      expect.any(Buffer),
      { signal: expect.any(AbortSignal) },
    );
    expect(rename).not.toHaveBeenCalled();
    expect(rm).toHaveBeenCalledWith(expect.stringMatching(/\.tmp$/), {
      force: true,
    });
  });

  it("serializes with app moves and saves using the refreshed app path", async () => {
    const appLockAcquired = deferred<void>();
    const releaseAppLock = deferred<void>();
    const relocation = appOperationCoordinator.run(
      {
        appId,
        operation: "test-relocation",
        resources: ["app-path"],
      },
      async () => {
        appLockAcquired.resolve();
        await releaseAppLock.promise;
        const movedAppPath = path.join(tempBase, "moved-app");
        await fs.promises.mkdir(movedAppPath, { recursive: true });
        harness.db
          .update(apps)
          .set({ path: "moved-app", name: "Moved app" })
          .where(eq(apps.id, appId))
          .run();
      },
    );
    await appLockAcquired.promise;

    const generation = generate("move-during-generation");
    await vi.waitFor(() => expect(generateDyadImage).toHaveBeenCalledOnce());
    releaseAppLock.resolve();
    await relocation;

    await expect(generation).resolves.toMatchObject({
      appPath: "moved-app",
      appName: "Moved app",
      filePath: expect.stringContaining(path.join("moved-app", ".dyad")),
    });
    await expect(
      fs.promises.readFile(
        path.join(tempBase, "moved-app", ".gitignore"),
        "utf-8",
      ),
    ).resolves.toContain(".dyad/");
    expect(
      fs.existsSync(path.join(tempBase, "test-app", ".dyad", "media")),
    ).toBe(false);
  });

  it("waits for repository writers before committing a generated image", async () => {
    const repositoryAcquired = deferred<void>();
    const releaseRepository = deferred<void>();
    const repositoryMutation = appOperationCoordinator.run(
      {
        appId,
        operation: "test-repository-mutation",
        resources: ["repository"],
      },
      async () => {
        repositoryAcquired.resolve();
        await releaseRepository.promise;
      },
    );
    await repositoryAcquired.promise;

    const generation = generate("repository-during-save");
    let settled = false;
    void generation.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await vi.waitFor(() => expect(generateDyadImage).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(settled).toBe(false);

    releaseRepository.resolve();
    await repositoryMutation;
    await expect(generation).resolves.toMatchObject({
      appPath: "test-app",
      filePath: expect.stringContaining(path.join("test-app", ".dyad")),
    });
  });

  it("removes a failed Runtime request from the active registry", async () => {
    vi.mocked(generateDyadImage).mockRejectedValueOnce(
      new Error("Model configuration is unavailable"),
    );
    await expect(generate("failed-request")).rejects.toThrow(
      "Model configuration is unavailable",
    );
    await expect(cancel("failed-request")).resolves.toEqual({
      cancelled: false,
    });
  });
});
