import { LlmSettingsError } from "./llmService";

const STATUS_BY_CODE: Record<LlmSettingsError["code"], number> = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  BAD_INPUT: 400,
  INTERNAL: 500,
};

export function llmJsonOk(data: unknown): Response {
  return Response.json(data);
}

export function llmJsonError(error: unknown): Response {
  if (error instanceof LlmSettingsError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: STATUS_BY_CODE[error.code] },
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return Response.json({ error: `LLM 设置服务内部错误：${message}`, code: "INTERNAL" }, { status: 500 });
}

export async function readLlmJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    throw new LlmSettingsError("BAD_INPUT", "请求体不是合法 JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new LlmSettingsError("BAD_INPUT", "请求体必须是 JSON 对象");
  }
  return raw as Record<string, unknown>;
}
