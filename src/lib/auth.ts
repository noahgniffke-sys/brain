import { NextRequest } from "next/server";

export function authenticate(req: NextRequest): boolean {
  const apiKey = req.headers.get("x-api-key") || req.headers.get("authorization")?.replace("Bearer ", "");
  return !!process.env.BRAIN_API_KEY && apiKey === process.env.BRAIN_API_KEY;
}

export function unauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
