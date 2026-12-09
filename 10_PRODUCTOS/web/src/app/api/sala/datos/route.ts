import { autorizado } from "@/lib/sala";
import sala from "../../../../../privado/sala.json";

export async function GET() {
  if (!(await autorizado())) return Response.json({ error: "No autorizado" }, { status: 401 });
  return Response.json(sala, { headers: { "Cache-Control": "private, no-store" } });
}
