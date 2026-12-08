import { captureNimiSession } from "./nimi-session";

type ProjectFile = { path: string; content: string };

function* filePassages(file: ProjectFile) {
  // Keep every source character, including non-BMP Unicode, inside the
  // public 32 KiB per-input limit. Include the path in every passage.
  const prefix = file.path + "\n";
  const prefixSize = Buffer.byteLength(prefix);
  if (prefixSize >= 32 * 1024 - 4) throw new Error("A project path exceeds the embedding input limit.");
  let passage = prefix;
  let size = prefixSize;
  for (const character of file.content) {
    const width = Buffer.byteLength(character);
    if (size + width > 32 * 1024) {
      yield passage;
      passage = prefix;
      size = prefixSize;
    }
    passage += character;
    size += width;
  }
  yield passage;
}

export async function findRelevantProjectFiles(query: string, files: ProjectFile[], caller?: AbortSignal) {
  if (!files.length) return [];
  const { services, signal: session } = captureNimiSession();
  const signal = caller ? AbortSignal.any([session, caller]) : session;
  async function embed(inputs: string[], purpose: "retrieval-query" | "retrieval-document") {
    signal.throwIfAborted();
    const result = await services.ai.scenario.execute(
      { type: "text-embed", inputs, purpose },
      { signal, selection: { slotId: "embed" } },
    );
    signal.throwIfAborted();
    if (result.output.type !== "text-embed" || !result.output.spaceId || result.output.vectors.length !== inputs.length) {
      throw new Error("The embedding model returned an incomplete result.");
    }
    return result.output;
  }
  const queryResult = await embed([query], "retrieval-query");
  const needle = queryResult.vectors[0];
  const norm = (v: readonly number[]) => Math.sqrt(v.reduce((sum, x) => sum + x*x, 0));
  const queryNorm = norm(needle);
  if (!queryNorm) throw new Error("The embedding model returned an empty query vector.");
  const scores = new Map<string, number>();
  const batch: {path: string; text: string}[] = [];
  async function rankBatch() {
    const docs = await embed(batch.map(item => item.text), "retrieval-document");
    if (docs.spaceId !== queryResult.spaceId) throw new Error("The embedding space changed during search. Run a new search.");
    for (const [i, vector] of docs.vectors.entries()) {
      const docNorm = norm(vector);
      if (vector.length !== needle.length || !docNorm) throw new Error("The embedding model returned incompatible vectors.");
      const score = vector.reduce((sum, x, j) => sum + x*needle[j], 0) / (queryNorm * docNorm);
      const file = batch[i].path;
      scores.set(file, Math.max(scores.get(file) ?? -Infinity, score));
    }
    batch.length = 0;
  }
  for (const file of files) {
    for (const text of filePassages(file)) {
      batch.push({ path: file.path, text });
      if (batch.length === 16) await rankBatch();
    }
  }
  if (batch.length) await rankBatch();
  return Array.from(scores).sort((a,b) => b[1]-a[1]).slice(0,10).map(([name])=>name);
}
