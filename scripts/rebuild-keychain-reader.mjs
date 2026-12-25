import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

if (process.platform !== "darwin") {
  console.log(
    `Skipping dyad-keychain-reader rebuild on ${process.platform}; it is macOS-only.`,
  );
  process.exit(0);
}

const require = createRequire(import.meta.url);
const nodeGyp = require.resolve("@electron/node-gyp/bin/node-gyp.js");
const addonDir = path.dirname(
  require.resolve("dyad-keychain-reader/package.json"),
);

execFileSync(process.execPath, [nodeGyp, "rebuild"], {
  cwd: addonDir,
  stdio: "inherit",
});
