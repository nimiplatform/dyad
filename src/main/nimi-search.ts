import { setTimeout as waitForResult } from "node:timers/promises";
import { z } from "zod";
import { captureNimiSession } from "./nimi-session";

const searchIntegration = "io.github.nimiplatform.jev-search.search";
const operation = "search.query";
const searchSchema = z.object({ properties: z.object({
  service: z.object({ enum: z.array(z.string().min(1)).nonempty() }),
}) });
const resultSchema = z.object({ results: z.array(z.object({
  title: z.string(), link: z.url({ protocol: /^https?$/ }), snippet: z.string(),
  published_date: z.string().nullable().optional(),
})).max(128) });

export async function searchWithJev(query: string, caller?: AbortSignal) {
  const { services, signal: session } = captureNimiSession();
  const signal = caller ? AbortSignal.any([session, caller]) : session;
  signal.throwIfAborted();
  const catalog = await services.integration.listCatalog();
  const providers = catalog.filter(row => row.integrationId === searchIntegration && row.available
    && row.permittedOperations.includes(operation));
  if (providers.length !== 1) throw new Error("Open Jev Search on your PC, configure its search connection, and allow Dyad to query it in Nimi Home.");
  const provider = providers[0];
  const declaration = provider.operations.find(op => op.name === operation);
  if (!declaration) throw new Error("Jev Search did not declare its query operation.");
  // Jev publishes the engine list in its query contract. Use the first
  // advertised service for general web search without binding Dyad to a vendor.
  const service = searchSchema.parse(JSON.parse(declaration.inputSchemaJson)).properties.service.enum[0];
  signal.throwIfAborted();
  let call = await services.integration.invoke({ targetRef: provider.targetRef, operation, inputJson: JSON.stringify({ query, service, maxResults: 8 }) });
  while (call.status === "accepted") {
    await waitForResult(180, undefined, { signal });
    call = await services.integration.getCall({ callId: call.callId });
  }
  signal.throwIfAborted();
  if (call.status !== "completed") throw new Error(`Jev Search failed: ${call.errorCode || call.status}`);
  return resultSchema.parse(JSON.parse(call.resultJson)).results;
}
