/**
 * 引擎需要的规则参数。
 *
 * 正式取值一律来自 M0 产出的 `data/hand/*.json`（每条带页码）。本文件里的
 * `TEST_PARAMS` 只是**测试夹具**：它的数值不是规则，只为验证机器骨架的行为而存在。
 * 把它当成规则来用就是方案 §4.1 那条 warn 警告的错误。
 */
export interface RuleParams {
  /** 规则版本戳：第 3 版 + 官方更新批次号。 */
  edition: string;
  /** 一局几个 Turning Point。 */
  turningPoints: number;
  /** 移动类动作的单次距离上限（英寸）。 */
  moveCapIn: number;
  /** 距敌方基座边缘小于该值时不得结束移动（交战锁）。 */
  engagementLockIn: number;
  /**
   * 可见比例阈值：可见比例低于 light 判轻掩体，低于 heavy 判重掩体。
   * 几何本身是确定的，「多少算掩体」是规则——所以走参数。
   */
  cover: {
    lightRatio: number;
    heavyRatio: number;
  };
  /** 布进部署区时，基座边缘到区界的最小距离（英寸）。 */
  deployEdgeBufferIn: number;
}

export const TEST_PARAMS: RuleParams = {
  edition: "kt3-testfixture-00000000",
  turningPoints: 4,
  moveCapIn: 6,
  engagementLockIn: 3,
  cover: { lightRatio: 0.75, heavyRatio: 0.5 },
  deployEdgeBufferIn: 0,
};

/** M0 未完成时，参数文件里的每个取值都还是 null。引擎拒绝在这种状态下开局。 */
export function assertComplete(p: Partial<RuleParams> & { cover?: Partial<RuleParams["cover"]> }): asserts p is RuleParams {
  const missing: string[] = [];
  const req: (keyof RuleParams)[] = ["edition", "turningPoints", "moveCapIn", "engagementLockIn", "cover", "deployEdgeBufferIn"];
  for (const k of req) if (p[k] === null || p[k] === undefined) missing.push(k);
  if (p.cover) {
    if (p.cover.lightRatio === null || p.cover.lightRatio === undefined) missing.push("cover.lightRatio");
    if (p.cover.heavyRatio === null || p.cover.heavyRatio === undefined) missing.push("cover.heavyRatio");
  }
  if (missing.length > 0) {
    throw new Error(
      `规则参数未填全，缺 ${missing.join(", ")}。这些取值必须由 M0 从第 3 版核心规则 PDF 转译并标页码，` +
        `不得凭记忆或按第 2 版假设填写。`,
    );
  }
}
