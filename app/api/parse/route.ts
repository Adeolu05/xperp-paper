// POST /api/parse { text } — dry run of the tweet parser (for building the bot).
import { NextResponse } from "next/server";
import { parseCall } from "@/lib/parse";

export async function POST(req: Request) {
  const { text } = await req.json().catch(() => ({ text: "" }));
  const result = parseCall(String(text ?? ""));
  return NextResponse.json(result, { status: "error" in result ? 422 : 200 });
}
