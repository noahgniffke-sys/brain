import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticate, unauthorized } from "@/lib/auth";

// GET /api/brain — list entries with optional filters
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
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (project) query = query.eq("project", project);
  if (type) query = query.eq("type", type);
  if (tag) query = query.contains("tags", [tag]);

  const { data, error } = await query;

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ entries: data, count: data.length });
}

// POST /api/brain — create a new entry
export async function POST(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const body = await req.json();
  const { title, content, type = "note", tags = [], project, source } = body;

  if (!title || !content) {
    return Response.json({ error: "title and content are required" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("entries")
    .insert({ title, content, type, tags, project, source })
    .select("id, title, content, type, tags, project, source, created_at, updated_at")
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ entry: data }, { status: 201 });
}

// PATCH /api/brain — update an entry (requires ?id=<uuid>)
export async function PATCH(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return Response.json({ error: "id query param required" }, { status: 400 });

  const body = await req.json();
  const { title, content, type, tags, project, source } = body;

  const updates: Record<string, unknown> = {};
  if (title !== undefined) updates.title = title;
  if (content !== undefined) updates.content = content;
  if (type !== undefined) updates.type = type;
  if (tags !== undefined) updates.tags = tags;
  if (project !== undefined) updates.project = project;
  if (source !== undefined) updates.source = source;

  const { data, error } = await supabase
    .from("entries")
    .update(updates)
    .eq("id", id)
    .select("id, title, content, type, tags, project, source, created_at, updated_at")
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ entry: data });
}

// DELETE /api/brain — delete an entry (requires ?id=<uuid>)
export async function DELETE(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return Response.json({ error: "id query param required" }, { status: 400 });

  const { error } = await supabase.from("entries").delete().eq("id", id);

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ deleted: true });
}
