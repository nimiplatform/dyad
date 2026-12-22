// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getChangedFilesForCommit,
  getCurrentCommitHash,
  getFileAtCommit,
  getGitUncommittedFilesWithStatus,
  gitAddAll,
  gitCommit,
  gitDiscardAllChanges,
  gitInit,
} from "./git_utils";

const tempRoots: string[] = [];

async function createSyntheticGitProject(): Promise<{
  projectDir: string;
  initialCommit: string;
}> {
  const projectDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "dyad-synthetic-git-review-"),
  );
  tempRoots.push(projectDir);

  await gitInit({ path: projectDir, ref: "main" });
  await fs.mkdir(path.join(projectDir, "src"), { recursive: true });
  await fs.writeFile(
    path.join(projectDir, "src", "App.tsx"),
    "export function App() {\n  return <h1>Original Title</h1>;\n}\n",
    "utf8",
  );
  await gitAddAll({ path: projectDir });
  const initialCommit = await gitCommit({
    path: projectDir,
    message: "Initial synthetic project commit",
  });

  return { projectDir, initialCommit };
}

describe("synthetic Git copy change review boundary (os.tmpdir only)", () => {
  afterEach(async () => {
    for (const dir of tempRoots.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("lets the user review proposed changes in an isolated temp Git copy and reject without mutating HEAD", async () => {
    const { projectDir, initialCommit } = await createSyntheticGitProject();
    expect(projectDir.startsWith(os.tmpdir())).toBe(true);

    // Proposed AI/code change lands in working tree for user review.
    await fs.writeFile(
      path.join(projectDir, "src", "App.tsx"),
      "export function App() {\n  return <h1>Proposed Change</h1>;\n}\n",
      "utf8",
    );
    await fs.writeFile(
      path.join(projectDir, "src", "NewHelper.ts"),
      "export const helper = () => 42;\n",
      "utf8",
    );

    const pending = await getGitUncommittedFilesWithStatus({
      path: projectDir,
    });
    expect(pending.map((file) => [file.path, file.status])).toEqual(
      expect.arrayContaining([
        ["src/App.tsx", "modified"],
        ["src/NewHelper.ts", "added"],
      ]),
    );
    expect(await getCurrentCommitHash({ path: projectDir })).toBe(
      initialCommit,
    );

    // User chooses NOT to adopt the proposed changes.
    await gitDiscardAllChanges({ path: projectDir });

    expect(
      await getGitUncommittedFilesWithStatus({ path: projectDir }),
    ).toEqual([]);
    expect(await getCurrentCommitHash({ path: projectDir })).toBe(
      initialCommit,
    );
    const restored = (
      await fs.readFile(path.join(projectDir, "src", "App.tsx"), "utf8")
    ).replace(/\r\n/g, "\n");
    expect(restored).toContain("Original Title");
    await expect(
      fs.access(path.join(projectDir, "src", "NewHelper.ts")),
    ).rejects.toThrow();
  }, 15_000);

  it("lets the user review and explicitly adopt proposed changes as a clean Git revision", async () => {
    const { projectDir, initialCommit } = await createSyntheticGitProject();

    await fs.writeFile(
      path.join(projectDir, "src", "App.tsx"),
      "export function App() {\n  return <h1>Adopted Title</h1>;\n}\n",
      "utf8",
    );

    const pending = await getGitUncommittedFilesWithStatus({
      path: projectDir,
    });
    expect(pending).toEqual([
      expect.objectContaining({
        path: "src/App.tsx",
        status: "modified",
        additions: 1,
        deletions: 1,
      }),
    ]);

    // User decides to adopt the reviewed change.
    await gitAddAll({ path: projectDir });
    const adoptedCommit = await gitCommit({
      path: projectDir,
      message: "Adopt reviewed title change",
    });

    expect(adoptedCommit).not.toBe(initialCommit);
    expect(
      await getGitUncommittedFilesWithStatus({ path: projectDir }),
    ).toEqual([]);

    const changed = await getChangedFilesForCommit({
      path: projectDir,
      commitHash: adoptedCommit,
    });
    expect(changed).toEqual([{ path: "src/App.tsx", type: "modified" }]);

    const beforeContent = (
      await getFileAtCommit({
        path: projectDir,
        filePath: "src/App.tsx",
        commitHash: initialCommit,
      })
    )?.replace(/\r\n/g, "\n");
    const afterContent = (
      await getFileAtCommit({
        path: projectDir,
        filePath: "src/App.tsx",
        commitHash: adoptedCommit,
      })
    )?.replace(/\r\n/g, "\n");
    expect(beforeContent).toContain("Original Title");
    expect(afterContent).toContain("Adopted Title");
  }, 15_000);
});
