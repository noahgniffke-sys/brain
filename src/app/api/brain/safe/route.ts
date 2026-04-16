import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticate, unauthorized } from "@/lib/auth";

// GET /api/brain/safe — list entries, excluding any tagged "sensitive"
export async function GET(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const { searchParams } = req.nextUrl;
  const project = searchParams.get("project");
  const type = searchParams.get("type");
  const tag = searchParams.get("tag");
  const limit = parseInt(searchParams.get("limit") || "50");
  const offset = parseInt(searchParams.get("offset") || "0");

  let query = supabase
    .from("entries")
    .select("id, title, content, type, tags, project, source, created_at, updated_at")
    .not("tags", "cs", '{"sensitive"}')
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (project) query = query.eq("project", project);
  if (type) query = query.eq("type", type);
  if (tag) query = query.contains("tags", [tag]);

  const { data, error } = await query;

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ entries: data, count: data.length });
}

// POST /api/brain/safe — create entry (auto-prevents adding "sensitive" tag)
export async function POST(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const body = await req.json();
  const { title, content, type = "note", tags = [], project, source } = body;

  if (!title || !content) {
    return Response.json({ error: "title and content are required" }, { status: 400 });
  }

  const safeTags = (tags as string[]).filter((t: string) => t !== "sensitive");

  const { data, error } = await supabase
    .from("entries")
    .insert({ title, content, type, tags: safeTags, project, source })
    .select("id, title, content, type, tags, project, source, created_at, updated_at")
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ entry: data }, { status: 201 });
}
