// Standalone benchmark processes replay local fixtures. The installed App uses
// its Home-bound session for real inference.
export function evalFixtureUrl(value = process.env.DYAD_EVAL_FIXTURE_URL) {
  if (!value)
    throw new Error(
      "Set DYAD_EVAL_FIXTURE_URL to your running local fixture server.",
    );
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Benchmark fixtures require an HTTP loopback URL without credentials, query, or fragment.",
    );
  }
  return url.href.replace(/\/$/, "");
}
