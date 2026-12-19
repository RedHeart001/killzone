import { llmJsonError, llmJsonOk } from "../../../../../server/llmHttp";
import { getDefaultLlmService } from "../../../../../server/llmService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 移除一个提供商（连同其密钥台账记录）。 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    return llmJsonOk(getDefaultLlmService().removeProvider(decodeURIComponent(id)));
  } catch (error) {
    return llmJsonError(error);
  }
}
