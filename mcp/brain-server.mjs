#!/usr/bin/env node

/**
 * Brain MCP Server
 * Connects Claude Code to your Brain API for reading/writing knowledge.
 *
 * Environment variables needed:
 *   BRAIN_API_URL  — e.g. https://brain.vercel.app or http://localhost:3000
 *   BRAIN_API_KEY  — your secret API key
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const API_URL = process.env.BRAIN_API_URL || "http://localhost:3000";
const API_KEY = process.env.BRAIN_API_KEY || "";

async function brainFetch(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      ...options.headers,
    },
  });
  return res.json();
}

const server = new Server(
  { name: "brain", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "brain_save",
      description:
        "Save a piece of knowledge to the brain. Use this to store notes, decisions, code snippets, project context, preferences, or references that should persist across conversations and devices.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short descriptive title" },
          content: { type: "string", description: "The full content/knowledge to store" },
          type: {
            type: "string",
            enum: ["note", "decision", "snippet", "context", "preference", "reference"],
            description: "Type of entry (default: note)",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Tags for categorization",
          },
          project: { type: "string", description: "Project name this relates to" },
        },
        required: ["title", "content"],
      },
    },
    {
      name: "brain_search",
      description:
        "Search the brain for relevant knowledge using keyword matching. Use this before starting work to check if there is relevant context stored.",
      inputSchema: {
        type: "object",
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
      description:
        "List entries in the brain with optional filters. Returns recent entries ordered by last updated.",
      inputSchema: {
        type: "object",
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
        type: "object",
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
        type: "object",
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
          body: JSON.stringify({
            ...args,
            source: "claude-code",
          }),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "brain_search": {
        const result = await brainFetch("/api/brain/search", {
          method: "POST",
          body: JSON.stringify(args),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "brain_list": {
        const params = new URLSearchParams();
        if (args.project) params.set("project", args.project);
        if (args.type) params.set("type", args.type);
        if (args.tag) params.set("tag", args.tag);
        if (args.limit) params.set("limit", String(args.limit));
        const result = await brainFetch(`/api/brain?${params}`);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "brain_update": {
        const { id, ...updates } = args;
        const result = await brainFetch(`/api/brain?id=${id}`, {
          method: "PATCH",
          body: JSON.stringify(updates),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "brain_delete": {
        const result = await brainFetch(`/api/brain?id=${args.id}`, {
          method: "DELETE",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
  } catch (error) {
    return {
      content: [{ type: "text", text: `Error: ${error.message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Brain MCP server running on stdio");
}

main().catch(console.error);
