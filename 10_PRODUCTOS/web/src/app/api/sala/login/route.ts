import { cookies } from "next/headers";
import { claveCorrecta, COOKIE, emitir, ipDe, limitar } from "@/lib/sala";

export async function POST(req: Request) {
  if (!process.env.SALA_CLAVE) return Response.json({ error: "La sala privada todavía no está configurada." }, { status: 503 });
  if (!limitar("login:" + ipDe(req), 8, 15 * 60_000)) return Response.json({ error: "Demasiados intentos. Probá en 15 minutos." }, { status: 429 });
  const { clave } = (await req.json().catch(() => ({}))) as { clave?: string };
  if (!clave || !claveCorrecta(clave)) return Response.json({ error: "Contraseña incorrecta." }, { status: 401 });
  const c = emitir()!;
  (await cookies()).set(COOKIE, c.valor, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: c.maxAge });
  return Response.json({ ok: true });
}
