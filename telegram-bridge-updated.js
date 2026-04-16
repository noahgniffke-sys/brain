#!/usr/bin/env node
// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Telegram → NemoClaw bridge.
 *
 * Messages from Telegram are forwarded to the OpenClaw agent running
 * inside the sandbox. When the agent needs external access, the
 * OpenShell TUI lights up for approval. Responses go back to Telegram.
 *
 * Env:
 *   TELEGRAM_BOT_TOKEN  — from @BotFather
 *   NVIDIA_API_KEY      — for inference
 *   SANDBOX_NAME        — sandbox name (default: nemoclaw)
 *   ALLOWED_CHAT_IDS    — comma-separated Telegram chat IDs to accept (optional, accepts all if unset)
 *   BRAIN_API_URL       — Brain knowledge base URL (e.g. https://brain-amber-tau.vercel.app)
 *   BRAIN_API_KEY       — Brain API key for safe endpoints
 */

const https = require("https");
const { execFileSync, spawn } = require("child_process");
const { resolveOpenshell } = require("../bin/lib/resolve-openshell");
const { shellQuote, validateName } = require("../bin/lib/runner");

const OPENSHELL = resolveOpenshell();
if (!OPENSHELL) {
  console.error("openshell not found on PATH or in common locations");
  process.exit(1);
}

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_KEY = process.env.NVIDIA_API_KEY;
const SANDBOX = process.env.SANDBOX_NAME || "nemoclaw";
try { validateName(SANDBOX, "SANDBOX_NAME"); } catch (e) { console.error(e.message); process.exit(1); }
const ALLOWED_CHATS = process.env.ALLOWED_CHAT_IDS
  ? process.env.ALLOWED_CHAT_IDS.split(",").map((s) => s.trim())
  : null;

const BRAIN_API_URL = process.env.BRAIN_API_URL || "";
const BRAIN_API_KEY = process.env.BRAIN_API_KEY || "";

if (!TOKEN) { console.error("TELEGRAM_BOT_TOKEN required"); process.exit(1); }
if (!API_KEY) { console.error("NVIDIA_API_KEY required"); process.exit(1); }

let offset = 0;
const activeSessions = new Map();

const COOLDOWN_MS = 5000;
const lastMessageTime = new Map();
const busyChats = new Set();

// ── Brain Knowledge Base helpers ──────────────────────────────────

function brainFetch(path, options = {}) {
  if (!BRAIN_API_URL || !BRAIN_API_KEY) return Promise.resolve(null);
  const url = new URL(path, BRAIN_API_URL);
  return new Promise((resolve) => {
    const body = options.body ? JSON.stringify(options.body) : undefined;
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method: options.method || "GET",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": BRAIN_API_KEY,
          ...(body ? { "Content-Length": Buffer.byteLength(body) } : {}),
        },
      },
      (res) => {
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => {
          try { resolve(JSON.parse(buf)); } catch { resolve(null); }
        });
      },
    );
    req.on("error", () => resolve(null));
    if (body) req.write(body);
    req.end();
  });
}

async function searchBrain(query) {
  const result = await brainFetch("/api/brain/safe/search", {
    method: "POST",
    body: { query, limit: 5 },
  });
  if (!result || !result.results || result.results.length === 0) return "";
  return result.results
    .map((e) => "- " + e.title + ": " + e.content.slice(0, 300))
    .join("\n");
}

async function saveToBrain(title, content, project) {
  return brainFetch("/api/brain/safe", {
    method: "POST",
    body: { title, content, type: "note", tags: ["telegram"], project: project || null, source: "trident" },
  });
}

// ── Telegram API helpers ──────────────────────────────────────────

function tgApi(method, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request(
      {
        hostname: "api.telegram.org",
        path: `/bot${TOKEN}/${method}`,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
      },
      (res) => {
        let buf = "";
        res.on("data", (c) => (buf += c));
        res.on("end", () => {
          try { resolve(JSON.parse(buf)); } catch { resolve({ ok: false, error: buf }); }
        });
      },
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

async function sendMessage(chatId, text, replyTo) {
  const chunks = [];
  for (let i = 0; i < text.length; i += 4000) {
    chunks.push(text.slice(i, i + 4000));
  }
  for (const chunk of chunks) {
    await tgApi("sendMessage", {
      chat_id: chatId,
      text: chunk,
      reply_to_message_id: replyTo,
      parse_mode: "Markdown",
    }).catch(() =>
      tgApi("sendMessage", { chat_id: chatId, text: chunk, reply_to_message_id: replyTo }),
    );
  }
}

async function sendTyping(chatId) {
  await tgApi("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
}

// ── Run agent inside sandbox ──────────────────────────────────────

function runAgentInSandbox(message, sessionId) {
  return new Promise((resolve) => {
    const sshConfig = execFileSync(OPENSHELL, ["sandbox", "ssh-config", SANDBOX], { encoding: "utf-8" });

    const confDir = require("fs").mkdtempSync("/tmp/nemoclaw-tg-ssh-");
    const confPath = `${confDir}/config`;
    require("fs").writeFileSync(confPath, sshConfig, { mode: 0o600 });

    const safeSessionId = String(sessionId).replace(/[^a-zA-Z0-9-]/g, "");
    const cmd = `export NVIDIA_API_KEY=${shellQuote(API_KEY)} && nemoclaw-start openclaw agent --agent main --local -m ${shellQuote(message)} --session-id ${shellQuote("tg-" + safeSessionId)}`;

    const proc = spawn("ssh", ["-T", "-F", confPath, `openshell-${SANDBOX}`, cmd], {
      timeout: 120000,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));

    proc.on("close", (code) => {
      try { require("fs").unlinkSync(confPath); require("fs").rmdirSync(confDir); } catch { /* ignored */ }

      const lines = stdout.split("\n");
      const responseLines = lines.filter(
        (l) =>
          !l.startsWith("Setting up NemoClaw") &&
          !l.startsWith("[plugins]") &&
          !l.startsWith("(node:") &&
          !l.includes("NemoClaw ready") &&
          !l.includes("NemoClaw registered") &&
          !l.includes("openclaw agent") &&
          !l.includes("\u250C\u2500") &&
          !l.includes("\u2502 ") &&
          !l.includes("\u2514\u2500") &&
          l.trim() !== "",
      );

      const response = responseLines.join("\n").trim();

      if (response) {
        resolve(response);
      } else if (code !== 0) {
        resolve(`Agent exited with code ${code}. ${stderr.trim().slice(0, 500)}`);
      } else {
        resolve("(no response)");
      }
    });

    proc.on("error", (err) => {
      resolve(`Error: ${err.message}`);
    });
  });
}

// ── Poll loop ─────────────────────────────────────────────────────

async function poll() {
  try {
    const res = await tgApi("getUpdates", { offset, timeout: 30 });

    if (res.ok && res.result?.length > 0) {
      for (const update of res.result) {
        offset = update.update_id + 1;

        const msg = update.message;
        if (!msg?.text) continue;

        const chatId = String(msg.chat.id);

        if (ALLOWED_CHATS && !ALLOWED_CHATS.includes(chatId)) {
          console.log(`[ignored] chat ${chatId} not in allowed list`);
          continue;
        }

        const userName = msg.from?.first_name || "someone";
        console.log(`[${chatId}] ${userName}: ${msg.text}`);

        // Handle /start
        if (msg.text === "/start") {
          await sendMessage(
            chatId,
            "\uD83E\uDD80 *NemoClaw* \u2014 powered by Nemotron 3 Super 120B\n\n" +
              "Send me a message and I'll run it through the OpenClaw agent " +
              "inside an OpenShell sandbox.\n\n" +
              "Commands:\n" +
              "/reset \u2014 Reset session\n" +
              "/brain \u2014 Search the knowledge base\n" +
              "/save \u2014 Save something to the knowledge base\n" +
              "/recall \u2014 List recent brain entries",
            msg.message_id,
          );
          continue;
        }

        // Handle /reset
        if (msg.text === "/reset") {
          activeSessions.delete(chatId);
          await sendMessage(chatId, "Session reset.", msg.message_id);
          continue;
        }

        // Handle /brain <query> — search the Brain
        if (msg.text.startsWith("/brain")) {
          console.log(`[${chatId}] Brain command detected: "${msg.text}"`);
          const query = msg.text.replace(/^\/brain(@\S+)?\s*/, "").trim();
          if (!query) {
            await sendMessage(chatId, "Usage: `/brain <search query>`", msg.message_id);
            continue;
          }
          await sendTyping(chatId);
          try {
            console.log(`[${chatId}] Searching brain for: "${query}"`);
            const results = await searchBrain(query);
            console.log(`[${chatId}] Brain results: ${results ? results.length + " chars" : "empty"}`);
            if (results) {
              // Send without Markdown to avoid parse failures from special chars in Brain content
              await tgApi("sendMessage", { chat_id: chatId, text: "\uD83E\uDDE0 Brain results:\n\n" + results, reply_to_message_id: msg.message_id });
            } else {
              await sendMessage(chatId, "No results found in Brain.", msg.message_id);
            }
          } catch (err) {
            console.error(`[${chatId}] Brain error:`, err.message);
            await sendMessage(chatId, "Brain search failed: " + err.message, msg.message_id);
          }
          continue;
        }

        // Handle /save <title> | <content> — save to Brain
        if (msg.text.startsWith("/save")) {
          const rest = msg.text.replace(/^\/save(@\S+)?\s*/, "").trim();
          const parts = rest.split("|").map((s) => s.trim());
          if (parts.length < 2 || !parts[0] || !parts[1]) {
            await sendMessage(chatId, "Usage: `/save Title | Content to save`", msg.message_id);
            continue;
          }
          await sendTyping(chatId);
          const result = await saveToBrain(parts[0], parts[1]);
          if (result && result.entry) {
            await tgApi("sendMessage", { chat_id: chatId, text: `\u2705 Saved: ${result.entry.title}`, reply_to_message_id: msg.message_id });
          } else {
            await sendMessage(chatId, "Failed to save to Brain.", msg.message_id);
          }
          continue;
        }

        // Handle /recall — list recent Brain entries
        if (msg.text.startsWith("/recall") || msg.text.startsWith("/recall@")) {
          await sendTyping(chatId);
          const result = await brainFetch("/api/brain/safe?limit=10");
          if (result && result.entries && result.entries.length > 0) {
            const list = result.entries.map((e) => `\u2022 ${e.title} (${e.project || "general"})`).join("\n");
            await tgApi("sendMessage", { chat_id: chatId, text: `\uD83E\uDDE0 Recent Brain entries:\n\n${list}`, reply_to_message_id: msg.message_id });
          } else {
            await sendMessage(chatId, "Brain is empty.", msg.message_id);
          }
          continue;
        }

        // Rate limiting
        const now = Date.now();
        const lastTime = lastMessageTime.get(chatId) || 0;
        if (now - lastTime < COOLDOWN_MS) {
          const wait = Math.ceil((COOLDOWN_MS - (now - lastTime)) / 1000);
          await sendMessage(chatId, `Please wait ${wait}s before sending another message.`, msg.message_id);
          continue;
        }

        if (busyChats.has(chatId)) {
          await sendMessage(chatId, "Still processing your previous message.", msg.message_id);
          continue;
        }

        lastMessageTime.set(chatId, now);
        busyChats.add(chatId);

        await sendTyping(chatId);

        // Search Brain for relevant context before sending to agent
        let brainContext = "";
        if (BRAIN_API_URL && BRAIN_API_KEY) {
          brainContext = await searchBrain(msg.text);
        }

        let agentMessage = msg.text;
        if (brainContext) {
          agentMessage = `[Knowledge base context - use if relevant]\n${brainContext}\n\n[User message]\n${msg.text}`;
        }

        const typingInterval = setInterval(() => sendTyping(chatId), 4000);

        try {
          const response = await runAgentInSandbox(agentMessage, chatId);
          clearInterval(typingInterval);
          console.log(`[${chatId}] agent: ${response.slice(0, 100)}...`);
          await sendMessage(chatId, response, msg.message_id);
        } catch (err) {
          clearInterval(typingInterval);
          await sendMessage(chatId, `Error: ${err.message}`, msg.message_id);
        } finally {
          busyChats.delete(chatId);
        }
      }
    }
  } catch (err) {
    console.error("Poll error:", err.message);
  }

  setTimeout(poll, 1000);
}

// ── Main ──────────────────────────────────────────────────────────

async function main() {
  const me = await tgApi("getMe", {});
  if (!me.ok) {
    console.error("Failed to connect to Telegram:", JSON.stringify(me));
    process.exit(1);
  }

  const brainStatus = BRAIN_API_URL ? "connected" : "not configured";

  console.log("");
  console.log("  \u250C\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2510");
  console.log("  \u2502  NemoClaw Telegram Bridge                          \u2502");
  console.log("  \u2502                                                     \u2502");
  console.log(`  \u2502  Bot:      @${(me.result.username + "                    ").slice(0, 37)}\u2502`);
  console.log("  \u2502  Sandbox:  " + (SANDBOX + "                              ").slice(0, 40) + "\u2502");
  console.log("  \u2502  Model:    nvidia/nemotron-3-super-120b-a12b       \u2502");
  console.log("  \u2502  Brain:    " + (brainStatus + "                              ").slice(0, 40) + "\u2502");
  console.log("  \u2502                                                     \u2502");
  console.log("  \u2502  Messages are forwarded to the OpenClaw agent      \u2502");
  console.log("  \u2502  inside the sandbox. Run 'openshell term' in       \u2502");
  console.log("  \u2502  another terminal to monitor + approve egress.     \u2502");
  console.log("  \u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2518");
  console.log("");

  poll();
}

main();
