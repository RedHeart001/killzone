import { KnowledgeError } from "../knowledge/types";

const STATUS_BY_CODE: Record<KnowledgeError["code"], number> = {
  NOT_FOUND: 404,
  CONFLICT: 409,
  MANUAL_ONLY: 422,
  INTEGRITY: 500,
  BAD_INPUT: 400,
};

export function knowledgeJsonOk(data: unknown): Response {
  return Response.json(data);
}

export function knowledgeJsonError(error: unknown): Response {
  if (error instanceof KnowledgeError) {
    return Response.json({ error: error.message, code: error.code }, { status: STATUS_BY_CODE[error.code] });
  }
  const message = error instanceof Error ? error.message : String(error);
  return Response.json({ error: `知识库服务内部错误：${message}`, code: "INTERNAL" }, { status: 500 });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    throw new KnowledgeError("BAD_INPUT", "请求体不是合法 JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new KnowledgeError("BAD_INPUT", "请求体必须是 JSON 对象");
  }
  return raw as Record<string, unknown>;
}
