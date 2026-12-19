import { knowledgeJsonError, knowledgeJsonOk } from "../../../../server/knowledgeHttp";
import { getDefaultKnowledgeService } from "../../../../server/knowledgeService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    return knowledgeJsonOk(getDefaultKnowledgeService().getState());
  } catch (error) {
    return knowledgeJsonError(error);
  }
}
