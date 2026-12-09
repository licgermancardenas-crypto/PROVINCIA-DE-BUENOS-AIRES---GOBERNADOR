// Límite simple por IP para el asistente (en memoria de cada instancia; frena el abuso casual).
import "server-only";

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
