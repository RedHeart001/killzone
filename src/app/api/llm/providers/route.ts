import { llmJsonError, llmJsonOk, readLlmJsonBody } from "../../../../server/llmHttp";
import { LlmSettingsError, getDefaultLlmService, type LlmProtocol } from "../../../../server/llmService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 只读：提供商列表（脱敏视图，含尾号与指纹短码）、最后测试结果、任务指派。 */
export async function GET(): Promise<Response> {
  try {
    return llmJsonOk(getDefaultLlmService().getState());
  } catch (error) {
    return llmJsonError(error);
  }
}

/**
 * 保存（新增/更新）一个 LLM 提供商配置（POST）。
 * 请求体：`{ id, name, protocol, baseUrl, model, timeoutMs, apiKey? }`；
 * `apiKey` 可省略或为 null（保留原密钥）；同一把密钥（指纹相同）时跳过重写。
 * 响应为脱敏状态：**绝不返回明文密钥或密文**。
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readLlmJsonBody(request);
    const protocol = body.protocol;
    if (protocol !== "openai_compatible" && protocol !== "anthropic") {
      throw new LlmSettingsError(
        "BAD_INPUT",
        `protocol 取值非法：${String(protocol)}（允许 openai_compatible / anthropic）`,
      );
    }
    const timeoutMs = body.timeoutMs;
    const service = getDefaultLlmService();
    return llmJsonOk(
      service.saveProvider({
        id: typeof body.id === "string" ? body.id : "",
        name: typeof body.name === "string" ? body.name : "",
        protocol: protocol as LlmProtocol,
        baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : "",
        model: typeof body.model === "string" ? body.model : "",
        timeoutMs: typeof timeoutMs === "number" ? timeoutMs : Number.NaN,
        apiKey: typeof body.apiKey === "string" ? body.apiKey : null,
      }),
    );
  } catch (error) {
    return llmJsonError(error);
  }
}
