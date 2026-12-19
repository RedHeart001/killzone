import { knowledgeJsonError, knowledgeJsonOk } from "../../../../../../server/knowledgeHttp";
import { getDefaultKnowledgeService } from "../../../../../../server/knowledgeService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 忽略候选（人工裁决；不生成快照、不改活动数据）。 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const service = getDefaultKnowledgeService();
    const outcome = service.ignoreCandidate(decodeURIComponent(id));
    return knowledgeJsonOk(outcome.state);
  } catch (error) {
    return knowledgeJsonError(error);
  }
}
