import { llmJsonError, llmJsonOk } from "../../../../../../server/llmHttp";
import { getDefaultLlmService } from "../../../../../../server/llmService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 清除某提供商的密钥台账记录（只删密钥，保留配置）。 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    return llmJsonOk(getDefaultLlmService().clearSecret(decodeURIComponent(id)));
  } catch (error) {
    return llmJsonError(error);
  }
}
