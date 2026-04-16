import { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticate, unauthorized } from "@/lib/auth";

// POST /api/brain/search — keyword search using Postgres full-text search
export async function POST(req: NextRequest) {
  if (!authenticate(req)) return unauthorized();

  const body = await req.json();
  const { query, project, type, limit = 10 } = body;

  if (!query) {
    return Response.json({ error: "query is required" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("keyword_search", {
    query,
    match_count: limit,
    filter_project: project || null,
    filter_type: type || null,
  });

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ results: data || [], count: (data || []).length });
}
