import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const API_KEY = process.env.BRAIN_API_KEY || "";

function authenticate(req: Request): boolean {
  const key = req.headers.get("x-api-key") || req.headers.get("authorization")?.replace("Bearer ", "");
  return !!API_KEY && key === API_KEY;
}

async function brainFetch(path: string, options: RequestInit = {}) {
  const baseUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000";
  const url = new URL(path, baseUrl);
  const res = await fetch(url.toString(), {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      ...options.headers,
    },
  });
  return res.json();
}

function createServer() {
  const server = new Server(
    { name: "brain", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "brain_save",
        description: "Save a piece of knowledge to the brain. Use this to store notes, decisions, code snippets, project context, preferences, or references that should persist across conversations and devices.",
        inputSchema: {
          type: "object" as const,
          properties: {
            title: { type: "string", description: "Short descriptive title" },
            content: { type: "string", description: "The full content/knowledge to store" },
            type: { type: "string", enum: ["note", "decision", "snippet", "context", "preference", "reference"], description: "Type of entry (default: note)" },
            tags: { type: "array", items: { type: "string" }, description: "Tags for categorization" },
            project: { type: "string", description: "Project name this relates to" },
          },
          required: ["title", "content"],
        },
      },
      {
        name: "brain_search",
        description: "Search the brain for relevant knowledge using keyword matching. Use this before starting work to check if there is relevant context stored.",
        inputSchema: {
          type: "object" as const,
          properties: {
            query: { type: "string", description: "What to search for" },
            project: { type: "string", description: "Filter by project" },
            type: { type: "string", description: "Filter by entry type" },
            limit: { type: "number", description: "Max results (default: 10)" },
          },
          required: ["query"],
        },
      },
      {
        name: "brain_list",
        description: "List entries in the brain with optional filters. Returns recent entries ordered by last updated.",
        inputSchema: {
          type: "object" as const,
          properties: {
            project: { type: "string", description: "Filter by project" },
            type: { type: "string", description: "Filter by entry type" },
            tag: { type: "string", description: "Filter by tag" },
            limit: { type: "number", description: "Max results (default: 50)" },
          },
        },
      },
      {
        name: "brain_update",
        description: "Update an existing brain entry by ID.",
        inputSchema: {
          type: "object" as const,
          properties: {
            id: { type: "string", description: "Entry UUID to update" },
            title: { type: "string" },
            content: { type: "string" },
            type: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            project: { type: "string" },
          },
          required: ["id"],
        },
      },
      {
        name: "brain_delete",
        description: "Delete a brain entry by ID.",
        inputSchema: {
          type: "object" as const,
          properties: {
            id: { type: "string", description: "Entry UUID to delete" },
          },
          required: ["id"],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      switch (name) {
        case "brain_save": {
          const result = await brainFetch("/api/brain", {
            method: "POST",
            body: JSON.stringify({ ...args, source: "claude-code" }),
          });
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        }
        case "brain_search": {
          const result = await brainFetch("/api/brain/search", {
            method: "POST",
            body: JSON.stringify(args),
          });
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        }
        case "brain_list": {
          const params = new URLSearchParams();
          if (args?.project) params.set("project", String(args.project));
          if (args?.type) params.set("type", String(args.type));
          if (args?.tag) params.set("tag", String(args.tag));
          if (args?.limit) params.set("limit", String(args.limit));
          const result = await brainFetch(`/api/brain?${params}`);
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        }
        case "brain_update": {
          const { id, ...updates } = args as Record<string, unknown>;
          const result = await brainFetch(`/api/brain?id=${id}`, {
            method: "PATCH",
            body: JSON.stringify(updates),
          });
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        }
        case "brain_delete": {
          const result = await brainFetch(`/api/brain?id=${(args as Record<string, unknown>).id}`, {
            method: "DELETE",
          });
          return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        }
        default:
          return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
      }
    } catch (error) {
      return { content: [{ type: "text", text: `Error: ${(error as Error).message}` }], isError: true };
    }
  });

  return server;
}

async function handleMcpRequest(req: Request): Promise<Response> {
  if (!authenticate(req)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }

  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless for serverless
    enableJsonResponse: true,
  });

  await server.connect(transport);

  const response = await transport.handleRequest(req);

  return response;
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}
