import { readJsonBody, knowledgeJsonError, knowledgeJsonOk } from "../../../../server/knowledgeHttp";
import {
  getDefaultKnowledgeService,
  parseProbeOverrides,
} from "../../../../server/knowledgeService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 手动触发检测（POST）。
 * 请求体可选 `{ probes: { [sourceId]: UpstreamProbeResult } }` 用于显式构造上游轻量标识变化；
 * 不提供时只走默认离线文件系统探针。绝不自动定时调用，也绝不自动采纳候选。
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJsonBody(request);
    const probes = parseProbeOverrides(body.probes);
    const service = getDefaultKnowledgeService();
    const outcome = service.detect({ probes });
    return knowledgeJsonOk(outcome.state);
  } catch (error) {
    return knowledgeJsonError(error);
  }
}
