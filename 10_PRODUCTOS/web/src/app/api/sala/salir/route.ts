import { cookies } from "next/headers";
import { COOKIE } from "@/lib/sala";

export async function POST() {
  (await cookies()).delete(COOKIE);
  return Response.json({ ok: true });
}
