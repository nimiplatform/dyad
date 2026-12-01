import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { getPackageManagerCommandEnv } from "./socket_firewall";
import { shellEnvironment } from "@/pro/main/ipc/handlers/local_agent/tools/shell_process";

it.each([
  ["project build", getPackageManagerCommandEnv],
  ["shell tool", shellEnvironment],
] as const)(
  "%s preserves UTF-8 pipes and excludes the Nimi Host environment",
  async (_label, environment) => {
    const text = "茶杯计数 · 第二杯 🍵";
    const child = spawn(
      process.execPath,
      [
        "-e",
        [
          "if (process.env.NIMI_TEST_CREDENTIAL !== undefined) process.exit(1);",
          "process.stdin.setEncoding('utf8');",
          "process.stdin.on('data', chunk => process.stdout.write(chunk, 'utf8'));",
        ].join("\n"),
      ],
      {
        env: environment({
          PATH: process.env.PATH,
          NIMI_TEST_CREDENTIAL: "test sentinel",
        }),
      },
    );
    const exit = once(child, "close");
    let received = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      received += chunk;
    });
    child.stdin.end(text, "utf8");
    expect((await exit)[0]).toBe(0);
    expect(received).toBe(text);
  },
);
