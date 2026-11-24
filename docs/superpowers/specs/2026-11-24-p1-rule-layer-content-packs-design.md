# P1 规则层重构、回合策略与内容包设计（2026-11-24）

上位约束：`2026-11-24-vtt-rules-roadmap-design.md`。本期不新增规则，只为 P2–P8 打地基；完成后 CoC 7e 与 dnd5r 行为不变（零功能回归），旧历史可回放。

## A. CoC 概念迁出通用层

### 协议

- 删除命令类型 `check:san`、`check:spend-luck`、`luck:recover`；改为 `rule:action`，由 `Coc7eRuleSystem.applyRuleAction` 处理：`action = "san-check" | "spend-luck" | "recover-luck"`，`input` 为原命令 payload（schema 移到 `packages/shared/src/rules/coc7e/`）。
- `PerformCheckCommand` / `CreateCheckRequestCommand` 去掉顶层 `difficulty` / `bonusDice` / `penaltyDice`，统一放入 `options`（规则自己的 zod 校验；CoC 的 options schema 为 `{ difficulty, bonusDice, penaltyDice }`）。
- `EditCharacterStateCommand` 收敛为 `{ characterId, edit: Record<string, unknown> }`，hp/mp/san/luck 等字段校验移入各规则 `applyGmStateEdit`。
- 新增通用事件 `rule:event`：`{ ruleId, kind, characterId?, payload }`，供规则专属的结算事件使用（如幸运恢复）。`luck:recovered` 不再产生新事件。
- 旧事件兼容：客户端继续识别历史中的 `luck:recovered` 与带顶层 difficulty 的检定事件，交由 coc7e 客户端规则的 legacy 格式化函数渲染。

### 存储

- `check_requests`：`difficulty`、`bonus_dice`、`penalty_dice`、`san_loss_expression` 回填进 `options_json` 后删除列（迁移内重建表）。
- 成长：`character_growth_entries`、`sessions.growth_confirmed_at`、growth confirm 路由保留，但通用代码只在规则具备 `SkillGrowthCapability` 时启用；客户端以 `capabilities.growth` 门控 UI。

### 客户端

- 移除 `FALLBACK_RULE_ID` 静默回退：`getRuleComponent(ruleId)` 对未知规则返回 `null`，调用方显示「不支持的规则」占位。
- 通用面板的幸运/理智 UI 只经 `capabilities.luck` / 新增 `capabilities.sanity` 渲染；`zh-CN.ts` 中 `chat.role.san`、`chat.sanityValue`、`sheet.luck`、「理智损失」占位等迁入 `coc7e.*` 键。
- `RuleComponent` 新增 `formatRuleEvent(event) => RuleEventView | null`。

## B. 回合策略（战斗顺序）

通用层只管「谁在场、谁在行动」的展示与同步，判定由规则实现；允许各规则重复代码。

- `packages/shared/src/turn-tracker.ts`：

  ```ts
  TurnTrackerView = {
    mode: string;                 // 规则自定义，如 "initiative" | "spotlight" | "dex-order"
    round: number | null;
    active: boolean;
    combatants: Array<{
      id: string;                 // 参战者 ID（规则生成，稳定）
      characterId: string | null;
      tokenId: string | null;     // P2 起填写
      name: string;
      kind: "pc" | "npc";
      hidden: boolean;            // GM 隐藏的参战者，服务端对玩家过滤
      acting: boolean;            // 当前行动者（聚光灯可多人）
      order: number | null;       // 先攻值 / DEX 等排序值，无则 null
      badges: string[];           // 规则提供的短标签（如「已行动」「延迟」）
    }>;
  }
  ```

- `RuleSystem` 新增可选 `viewTurnTracker(ruleState, viewer): TurnTrackerView | null`；动作仍走 `rule:action`（如 `encounter-start` / `encounter-next` / `encounter-end` / `encounter-add` / `encounter-remove` / `encounter-set-order`）。
- 客户端：通用 `TurnTrackerPanel`（团内侧栏，桌面与移动端都有入口）渲染 view；规则通过 `RuleComponent.turnTrackerControls` 提供 GM/玩家操作按钮。
- **dnd5r**：现有 `EncounterState` 迁到该接口；补齐同值先攻按 DEX 再按名字排序、延迟行动、中途加入/移除。
- **coc7e**：新增 DEX 顺序遭遇：开始时按 DEX 降序，持枪就绪者按 DEX+50（CoC 7e 规则书「火器」节）；轮次推进同 dnd5r。
- 历史回滚：遭遇状态在 `rule_state_json` 中，已被 checkpoint 覆盖，无需改动。

## C. 内容包（`.cogmpack`）

### 格式

zip 包（沿用服务端已有 `fflate`）：

```
manifest.json
entries/<type>.jsonl      每行一个条目
assets/…                  条目引用的图片（可选）
```

`packages/shared/src/content-packs.ts`：

```ts
ContentPackManifest = {
  formatVersion: 1;
  id: string;                 // 小写连字符，全局唯一
  ruleId: RuleId;
  name: string; version: string; description?: string;
  kind: "content" | "language-overlay";
  overlayOf?: string;          // 语言覆盖包覆盖的包 id
  language: string;            // 如 "zh-CN" / "en"
  license: { name: string; attribution: string; url?: string };
  source?: { name: string; url?: string; revision?: string };
  entryTypes: string[];
}
ContentEntry = {
  id: string;                  // 包内稳定 id
  type: string;                // 规则定义的条目类型，如 "spell" / "domainCard"
  name: string; nameAlt?: string;   // 原文名
  img?: string;                // assets/ 相对路径
  tags: string[];
  data: unknown;               // 由规则的条目 schema 校验
}
```

- 规则在 `packages/shared/src/rules/{ruleId}/content.ts` 导出 `contentEntrySchemas: Record<type, ZodType>`；结构参照对应 FVTT 系统数据模型。服务端 `RuleSystem` 新增可选 `contentEntrySchemas`；安装时逐条校验，失败条目列入安装报告并拒绝安装（不做部分安装）。
- 语言覆盖包只含 `{ id, type, name, data 的可翻译字段 }`，读取时按用户语言合并到底包条目。

### 服务端

- 表：`content_packs`（id、rule_id、manifest_json、digest、enabled、installed_by、installed_at）、`content_entries`（pack_id、entry_id、type、name、name_alt、tags_json、data_json、img_asset_key）、FTS5 虚表 `content_entries_fts`（name、name_alt、tags）。
- 资源文件存 `data/content-packs/<packId>/assets/…`，经 `GET /api/v1/content/assets/:packId/*` 提供。
- API（管理员）：`POST /api/v1/admin/content-packs`（上传 .cogmpack 或交给导入器的原始文件）、`GET`、`PATCH :id`（启用/停用）、`DELETE :id`。
- API（登录用户）：`GET /api/v1/content/entries?ruleId&type&q&limit&cursor`、`GET /api/v1/content/entries/:packId/:entryId`、`GET /api/v1/content/attributions`（公开：已安装包的授权署名）。
- 导入器框架：`ContentImporter { id; ruleId; label; accepts(files): boolean; convert(files): Promise<{ manifest; entries; assets }> }`，注册表按 ruleId 分组。本期只实现原生 `.cogmpack` 导入器；FVTT / 5e-bits / 匕首之心 markdown 导入器在 P3/P5/P6 实现。
- 远程源安装（P3 起用于匕首之心）：导入器可声明 `remoteSource { url, revision }`，管理员点击后由服务端拉取并转换；本期只定义接口。

### 客户端

- 管理后台「内容包」页（参照主题页）：上传、列表、启用/停用、删除、查看安装报告与署名。
- 通用「资料库」浏览组件（搜索 + 类型筛选 + 列表 + 详情抽屉），条目详情由规则的 `RuleComponent.contentEntryView` 渲染；GM 控制台与人物卡页可打开。拖拽到人物卡 / 地图在后续期实现。
- 公开页面 `/credits`：显示已安装包的授权署名与项目自身的 SRD 署名。

## 非目标

- 不迁移 dnd5r 编译期常量到内容包（P5）。
- 不实现任何具体外部格式导入器（P3/P5/P6）。
- 不做模组级内容包选择（默认该规则全部已启用包）。

## 验证

- 现有全部测试通过；新增：rule:action 版 SAN/幸运流程、check_requests 迁移回填、旧事件渲染、TurnTrackerView 过滤隐藏参战者、CoC DEX 排序、dnd5r 同值先攻、.cogmpack 安装校验失败整包拒绝、FTS 搜索、语言覆盖合并。
- 用现有数据库副本跑迁移，旧团历史可回放。
