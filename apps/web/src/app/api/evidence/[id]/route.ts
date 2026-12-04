import { getEvidenceView } from "@/server/evidence";
import { errorResponse } from "@/server/http";

/** The stored evidence record exactly as published, for anyone to check. */
export async function GET(_request: Request, { params }: RouteContext<"/api/evidence/[id]">) {
  const { id } = await params;
  const view = await getEvidenceView(id).catch(() => null);
  if (!view) return errorResponse("not_found", "No evidence record for this ladder.", 404);
  return new Response(JSON.stringify(view.raw, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `inline; filename="prelist-evidence-${id}.json"`,
      "cache-control": "public, max-age=60",
    },
  });
}
