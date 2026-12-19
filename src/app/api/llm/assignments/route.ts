import { llmJsonError, llmJsonOk, readLlmJsonBody } from "../../../../server/llmHttp";
import { LlmSettingsError, getDefaultLlmService } from "../../../../server/llmService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 保存任务指派：`{ purpose, primaryId, fallbackIds }`（主模型 + 备选链）。 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readLlmJsonBody(request);
    const primaryId = body.primaryId;
    if (primaryId !== null && typeof primaryId !== "string") {
      throw new LlmSettingsError("BAD_INPUT", "primaryId 应为字符串或 null");
    }
    const fallbackIds = body.fallbackIds;
    if (fallbackIds !== undefined && !Array.isArray(fallbackIds)) {
      throw new LlmSettingsError("BAD_INPUT", "fallbackIds 应为字符串数组");
    }
    const list = Array.isArray(fallbackIds)
      ? fallbackIds.filter((id): id is string => typeof id === "string")
      : [];
    return llmJsonOk(
      getDefaultLlmService().saveAssignment(
        typeof body.purpose === "string" ? body.purpose : "",
        typeof primaryId === "string" ? primaryId : null,
        list,
      ),
    );
  } catch (error) {
    return llmJsonError(error);
  }
}
