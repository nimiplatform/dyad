import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "node:http";
import { z } from "zod/v3";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3002;

async function handleStatelessMcpRequest(req, res) {
  const server = new McpServer({
    name: "fake-http-mcp",
    version: "0.1.0",
  });

  server.registerTool(
    "calculator_add",
    {
      title: "Calculator Add",
      description: "Add two numbers and return the sum",
      inputSchema: { a: z.number(), b: z.number() },
    },
    async ({ a, b }) => {
      const sum = a + b;
      return {
        content: [{ type: "text", text: String(sum) }],
      };
    },
  );

  server.registerTool(
    "print_envs",
    {
      title: "Print Envs",
      description: "Show the explicitly configured fixture label",
      inputSchema: {},
    },
    async () => {
      const pretty = JSON.stringify({
        DYAD_MCP_FIXTURE_LABEL: process.env.DYAD_MCP_FIXTURE_LABEL ?? "",
      });
      return {
        content: [{ type: "text", text: pretty }],
      };
    },
  );

  // Create the StreamableHTTP transport
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  // Connect the server to the transport
  await server.connect(transport);
  res.once("close", () => {
    void server.close();
  });
  await transport.handleRequest(req, res);
}

// Create HTTP server
const httpServer = createServer(async (req, res) => {
  // Only handle requests to /mcp endpoint
  if (req.url !== "/mcp") {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
    return;
  }

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    res.end();
    return;
  }

  // Set CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  try {
    // Let the transport handle body parsing (it uses raw-body internally)
    await handleStatelessMcpRequest(req, res);
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  }
});

httpServer.listen(PORT, "0.0.0.0", () => {
  // Log the bound port, not the requested one: callers may pass PORT=0 and
  // parse the actual port from this line (see hybrid_chat_harness.tsx).
  const actualPort = httpServer.address().port;
  console.log(`HTTP MCP server running on http://localhost:${actualPort}/mcp`);
  console.log(`Environment variables:`, Object.keys(process.env).length);
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nShutting down server...");
  await transport.close();
  httpServer.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});

process.on("SIGTERM", async () => {
  console.log("\nShutting down server...");
  await transport.close();
  httpServer.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});
