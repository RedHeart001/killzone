import { llmJsonError, llmJsonOk, readLlmJsonBody } from "../../../../server/llmHttp";
import { LlmSettingsError, getDefaultLlmService } from "../../../../server/llmService";
import { requestBoardIntent } from "../../../../server/llmBoard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 为当前棋盘会话请求一次 LLM 战术意图（POST，显式触发；无定时任务）。
 * 请求体：`{ summary, purpose?, timeoutMs?, maxAttempts? }`。
 * `summary` 是脱敏战况摘要，服务端重新校验；没有任何可用提供商时返回 200 + `llmUsed:false`
 *（`fallback:true`，未发网络请求），客户端按 N1 使用默认权重。
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readLlmJsonBody(request);
    if (body.summary === undefined) {
      throw new LlmSettingsError("BAD_INPUT", "缺少 summary（脱敏战况摘要）");
    }
    let purpose: string | undefined;
    if (body.purpose !== undefined) {
      if (typeof body.purpose !== "string" || body.purpose.trim() === "" || body.purpose.trim().length > 64) {
        throw new LlmSettingsError("BAD_INPUT", "purpose 必须是 1..64 字符的非空字符串");
      }
      purpose = body.purpose.trim();
    }
    let timeoutMs: number | undefined;
    if (body.timeoutMs !== undefined) {
      if (
        typeof body.timeoutMs !== "number" ||
        !Number.isFinite(body.timeoutMs) ||
        body.timeoutMs <= 0 ||
        body.timeoutMs > 60000
      ) {
        throw new LlmSettingsError("BAD_INPUT", "timeoutMs 必须是 1..60000 之间的有限数字");
      }
      timeoutMs = body.timeoutMs;
    }
    let maxAttempts: number | undefined;
    if (body.maxAttempts !== undefined) {
      if (
        typeof body.maxAttempts !== "number" ||
        !Number.isInteger(body.maxAttempts) ||
        body.maxAttempts < 1 ||
        body.maxAttempts > 5
      ) {
        throw new LlmSettingsError("BAD_INPUT", "maxAttempts 必须是 1..5 的整数");
      }
      maxAttempts = body.maxAttempts;
    }
    const result = await requestBoardIntent({
      service: getDefaultLlmService(),
      summary: body.summary,
      ...(purpose !== undefined ? { purpose } : {}),
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      ...(maxAttempts !== undefined ? { maxAttempts } : {}),
      signal: request.signal,
    });
    return llmJsonOk(result);
  } catch (error) {
    return llmJsonError(error);
  }
}
