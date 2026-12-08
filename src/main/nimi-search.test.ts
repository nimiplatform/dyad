import { beforeEach, expect, it, vi } from "vitest";
import { findRelevantProjectFiles } from "./nimi-code-search";
import { searchWithJev } from "./nimi-search";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./nimi-session", () => ({ captureNimiSession: capture }));
let lifetime: AbortController;
beforeEach(() => { lifetime = new AbortController(); });

it("ranks every UTF-8 passage in batches from the query's embedding space", async () => {
  const sent: string[] = [];
  const execute = vi.fn(async (spec: {inputs: string[]; purpose: string}, options?: { selection?: { slotId?: string } }) => {
    expect(options?.selection).toEqual({ slotId: "embed" });
    expect(spec.inputs.length).toBeLessThanOrEqual(16);
    for (const s of spec.inputs) expect(Buffer.byteLength(s)).toBeLessThanOrEqual(32768);
    if (spec.purpose === "retrieval-document") sent.push(...spec.inputs);
    return {output:{type:"text-embed", spaceId:"same-space", vectors:spec.inputs.map(s => s.includes("茶杯") ? [1,0] : [0,1])}};
  });
  capture.mockReturnValue({signal:lifetime.signal, services:{ai:{scenario:{execute}}}});
  const files = Array.from({length:17},(_,i)=>({path:`file-${i}`,content:"unrelated"}));
  files.push({ path: "茶.ts", content: "🍵".repeat(8500)+"茶杯" });
  expect((await findRelevantProjectFiles("茶杯", files))[0]).toBe("茶.ts");
  expect(sent.filter(s=>s.startsWith("茶.ts\n")).map(s=>s.slice("茶.ts\n".length)).join("")).toBe(files.at(-1)!.content);
});
it("rejects a query and document from different embedding spaces", async () => {
  const execute = vi.fn(async (s: {purpose:string})=>({output:{type:"text-embed",spaceId:s.purpose,vectors:[[1,0]]}}));
  capture.mockReturnValue({signal:lifetime.signal,services:{ai:{scenario:{execute}}}});
  await expect(findRelevantProjectFiles("query",[{path:"a.ts",content:"source"}])).rejects.toThrow("embedding space changed");
});
it("asks an authorized Jev Search target once and returns its source links", async () => {
  const invoke = vi.fn(async ()=>({status:"completed",resultJson:JSON.stringify({results:[{title:"Docs",link:"https://www.dyad.sh/docs",snippet:"Guide"}]})}));
  const target={integrationId:"io.github.nimiplatform.jev-search.search",available:true,targetRef:"target",permittedOperations:["search.query"],operations:[{name:"search.query",inputSchemaJson:JSON.stringify({properties:{service:{enum:["test-engine"]}}})}]};
  const integration={listCatalog:vi.fn(async()=>[target]),invoke};
  capture.mockReturnValue({signal:lifetime.signal,services:{integration}});
  expect((await searchWithJev("茶杯"))[0].link).toBe("https://www.dyad.sh/docs");
  expect(invoke).toHaveBeenCalledExactlyOnceWith({targetRef:"target",operation:"search.query",inputJson:JSON.stringify({query:"茶杯",service:"test-engine",maxResults:8})});
  target.permittedOperations.length=0;
  await expect(searchWithJev("query")).rejects.toThrow("allow Dyad");
  expect(invoke).toHaveBeenCalledTimes(1);
});
