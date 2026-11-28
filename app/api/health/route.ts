import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    phase: "phase-1-planning-education-tracking",
  });
}
