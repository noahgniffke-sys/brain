# Brain — Setup Guide

Your universal AI knowledge base. Works with Claude Code, ChatGPT, and any tool that can make HTTP requests.

## 1. Supabase Setup

1. Go to [app.supabase.com](https://app.supabase.com) and create a new project (or use existing)
2. Go to **SQL Editor** and paste the contents of `supabase/schema.sql` → Run
3. Go to **Settings → API** and copy:
   - Project URL → `SUPABASE_URL`
   - `service_role` secret → `SUPABASE_SERVICE_ROLE_KEY`

## 2. OpenAI API Key

1. Go to [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Create a new key → `OPENAI_API_KEY`
3. Make sure you have credits (embedding calls cost ~$0.02 per 1M tokens — very cheap)

## 3. Generate a Brain API Key

Pick any strong random string. This secures your API:

```bash
openssl rand -hex 32
```

## 4. Environment Variables

Copy `.env.example` to `.env` and fill in all values:

```bash
cp .env.example .env
```

## 5. Deploy to Vercel

```bash
npm install -g vercel
vercel login
vercel --prod
```

Then set env vars in Vercel dashboard (Settings → Environment Variables):
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `OPENAI_API_KEY`
- `BRAIN_API_KEY`

## 6. Connect Claude Code (MCP Server)

Install MCP deps:
```bash
cd mcp && npm install
```

Add to your Claude Code settings (`~/.claude/settings.json`):

```json
{
  "mcpServers": {
    "brain": {
      "command": "node",
      "args": ["C:\\Users\\noahg\\Documents\\brain\\mcp\\brain-server.mjs"],
      "env": {
        "BRAIN_API_URL": "https://YOUR_VERCEL_URL.vercel.app",
        "BRAIN_API_KEY": "your_api_key_here"
      }
    }
  }
}
```

After adding, restart Claude Code. You'll see brain_save, brain_search, brain_list, brain_update, and brain_delete tools available.

## 7. Connect ChatGPT (Custom GPT)

1. Go to [chatgpt.com](https://chatgpt.com) → Create a GPT
2. In **Configure**, add these instructions:

```
You have access to a knowledge base called "Brain". Always search the brain at the start of a conversation to check for relevant context. When the user shares important information, save it to the brain for future use. Set the source field to "chatgpt" when saving.
```

3. Under **Actions** → **Create new action**
4. Paste the contents of `public/openapi.json`
5. Update the server URL to your Vercel deployment URL
6. Under **Authentication** → API Key → Header name: `x-api-key` → paste your `BRAIN_API_KEY`

## 8. Test It

```bash
# Save something
curl -X POST https://YOUR_URL.vercel.app/api/brain \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_KEY" \
  -d '{"title": "Test Entry", "content": "Hello from the brain!", "tags": ["test"]}'

# Search for it
curl -X POST https://YOUR_URL.vercel.app/api/brain/search \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_KEY" \
  -d '{"query": "hello brain"}'
```

## Cost

- **Supabase**: Free tier covers this easily
- **OpenAI embeddings**: ~$0.02 per 1M tokens (pennies/month for normal use)
- **Vercel**: Free tier works fine
