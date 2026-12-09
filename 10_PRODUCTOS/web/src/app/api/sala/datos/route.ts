import sala from "../../../../../privado/sala.json";

export async function GET() {
  return Response.json(sala, { headers: { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex, nofollow" } });
}
