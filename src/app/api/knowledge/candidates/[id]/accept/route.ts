import { knowledgeJsonError, knowledgeJsonOk } from "../../../../../../server/knowledgeHttp";
import { getDefaultKnowledgeService } from "../../../../../../server/knowledgeService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 采纳数值类候选（服务端再次校验 auto_appliable 与来源类型，规则/军表类一律拒绝）。 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const service = getDefaultKnowledgeService();
    const outcome = service.acceptCandidate(decodeURIComponent(id));
    return knowledgeJsonOk(outcome.state);
  } catch (error) {
    return knowledgeJsonError(error);
  }
}
