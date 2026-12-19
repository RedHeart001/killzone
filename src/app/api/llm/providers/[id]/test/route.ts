import { llmJsonError, llmJsonOk } from "../../../../../../server/llmHttp";
import { getDefaultLlmService } from "../../../../../../server/llmService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 连通性测试（POST）。只有用户在界面点「测试」时才会调用——无定时任务、无自动探测。
 * 按类别回传结果（连得上 / 密钥不对 / 模型名不存在 / 被限流 / 网络不通 / 超时 …）并写入台账。
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const service = getDefaultLlmService();
    return llmJsonOk(await service.testProvider(decodeURIComponent(id)));
  } catch (error) {
    return llmJsonError(error);
  }
}
