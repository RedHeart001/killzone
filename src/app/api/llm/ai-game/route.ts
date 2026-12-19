import { llmJsonError, llmJsonOk, readLlmJsonBody } from "../../../../server/llmHttp";
import { LlmSettingsError, getDefaultLlmService } from "../../../../server/llmService";
import { runServerAiGame } from "../../../../server/llmAi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 用已保存的 LLM 配置跑一局 AI 对 AI（POST，显式触发；无定时任务）。
 * 请求体：`{ seed, purpose?, llmTimeoutMs?, maxSteps?, behaviorTree? }`。
 * 没有任何可用提供商时不报错，按无 LLM 路径跑完（`llmUsed: false`）。
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readLlmJsonBody(request);
    const seed = typeof body.seed === "string" ? body.seed.trim() : "";
    if (seed === "") throw new LlmSettingsError("BAD_INPUT", "缺少非空 seed（N2：同种子可复现）");
    const summary = await runServerAiGame({
      service: getDefaultLlmService(),
      seed,
      ...(typeof body.purpose === "string" && body.purpose.trim() !== ""
        ? { purpose: body.purpose.trim() }
        : {}),
      ...(typeof body.llmTimeoutMs === "number" ? { llmTimeoutMs: body.llmTimeoutMs } : {}),
      ...(typeof body.maxSteps === "number" ? { maxSteps: body.maxSteps } : {}),
      ...(typeof body.behaviorTree === "boolean" ? { behaviorTree: body.behaviorTree } : {}),
    });
    return llmJsonOk(summary);
  } catch (error) {
    return llmJsonError(error);
  }
}
