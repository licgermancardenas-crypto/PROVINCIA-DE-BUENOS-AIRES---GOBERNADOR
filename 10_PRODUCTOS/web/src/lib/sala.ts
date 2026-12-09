// Acceso a la sala privada: una contraseña compartida (variable SALA_CLAVE en Vercel) y una
// cookie httpOnly firmada. Sólo servidor.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const COOKIE = "atlas_sala";
const DIAS = 7;

function firma(clave: string, vence: number) {
  return createHmac("sha256", clave).update(`sala:${vence}`).digest("hex");
}

/** Valor de cookie nuevo, o null si la sala no está configurada. */
export function emitir(): { valor: string; maxAge: number } | null {
  const clave = process.env.SALA_CLAVE;
  if (!clave) return null;
  const vence = Date.now() + DIAS * 864e5;
  return { valor: `${vence}.${firma(clave, vence)}`, maxAge: DIAS * 86400 };
}

export function claveCorrecta(intento: string): boolean {
  const clave = process.env.SALA_CLAVE;
  if (!clave || typeof intento !== "string") return false;
  const a = createHmac("sha256", "cmp").update(intento).digest();
  const b = createHmac("sha256", "cmp").update(clave).digest();
  return timingSafeEqual(a, b);
}

export async function autorizado(): Promise<boolean> {
  const clave = process.env.SALA_CLAVE;
  if (!clave) return false;
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v) return false;
  const [venceTxt, f] = v.split(".");
  const vence = Number(venceTxt);
  if (!Number.isFinite(vence) || vence < Date.now() || !f) return false;
  const esperado = firma(clave, vence);
  return f.length === esperado.length && timingSafeEqual(Buffer.from(f), Buffer.from(esperado));
}

/** Límite simple por IP (en memoria de cada instancia; frena el abuso casual, no un ataque distribuido). */
const golpes = new Map<string, number[]>();
export function limitar(ip: string, max: number, ventanaMs: number): boolean {
  const ahora = Date.now();
  const xs = (golpes.get(ip) ?? []).filter((t) => ahora - t < ventanaMs);
  if (xs.length >= max) { golpes.set(ip, xs); return false; }
  xs.push(ahora);
  golpes.set(ip, xs);
  if (golpes.size > 5000) golpes.clear();
  return true;
}

export function ipDe(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
}
