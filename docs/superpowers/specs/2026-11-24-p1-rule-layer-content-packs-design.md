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

## 实施记录

实施期间与上文设计的差异与补充（均取最小偏离）：

### A. CoC 概念迁出通用层

- **迁移方式**：`check_requests` 用 `ALTER TABLE … DROP COLUMN` 删除四列，而不是重建表——这四列没有索引或约束，SQLite 的 DROP COLUMN 足够，也避免了重建表带来的外键处理。回填 SQL 写在同一迁移文件里（`0013_check_request_options`），仅回填 `options_json` 为空的请求（CoC）；D&D 请求本就有 `options_json`。
- **旧检查点**：`session_runtime_checkpoints` 里保存的检定请求仍是旧形态，回溯恢复时由 `parseRuntimeSnapshot` 折叠进 `options`，否则恢复出的待响应请求会丢失难度与奖惩骰。
- **`rule:action` 的门控**：原 `luck:recover` 在团结束后仍可用、原 `check:spend-luck` 不受发言阶段限制。通用 `RuleActionHandler` 因此声明 `allowWhenEnded`，由规则经新增的 `RuleSystem.ruleActionPolicy` 逐动作声明 `allowWhenEnded` / `ignorePhase`，处理器在 execute 内部按策略拒绝。
- **规则动作结果**：`applyRuleAction` 返回新增的 `RuleActionResult`（`events` / `hidden` / `replyPayload`），规则只描述事件内容，eventId、可见范围（暗骰 / NPC）与 `dice:sealed` 仍由通用层统一产生；`RuleRuntime` 新增 `recentCheckEvents`，供「花费幸运」定位最近一次检定。
- **错误码变化**：D&D 团收到 CoC 专属动作（如 `spend-luck`）现在得到 `RULE_ACTION_UNSUPPORTED`（原来会先落到 `LUCK_SPEND_NOT_LATEST`），更准确；CoC 的 `state:edit` 类型错误 / 负数现在是 `VALIDATION_FAILED`，超过 0–99 上限仍是 `STATE_EDIT_OUT_OF_RANGE`。
- **`check:resolved` / `check:amended` 增加 `ruleId`**（设计未提）：CoC 的检定结果里没有 `ruleId`，移除 `FALLBACK_RULE_ID` 后客户端无法再靠回退判断由哪个规则渲染，所以事件载荷携带团的规则。旧事件缺省时依次回退到结果内 `ruleId`、角色所属规则与团规则。
- **`luck:recovered` 事件**：不再产生，但仍留在历史里；`rule:event` 与旧事件分别由 `formatRuleEvent` / `formatLegacyEvent` 渲染。
- **客户端文案**：`chat.role.san`、`chat.sanityValue`、`sheet.luck` 等按键迁入 `coc7e.*`；通用骰点备注占位原为「如：伤害、理智损失」，没有规则感知的入口可迁，直接改成中性的「如：伤害、备注」。`capabilities.sanity` 与 `capabilities.growth` 已声明并由 CoC 实现，但当前通用面板里没有直接渲染 SAN / 成长标记的地方（SAN 条走规则自己的 `stateBars`），所以只有 `capabilities.luck.label` 有通用消费者。
- **未知规则**：除占位外，`createEmptyCharacterSheet` 对未知规则返回 `null`；无 `ruleId` 且带人物卡的早期车卡草稿，仅当任一已注册规则能解析该卡时才视为有效。导入 Excel 对话框未指定规则时取第一个声明 `excelImport` 能力的规则（GM 首页入口）。

### B. 回合策略

- **事件拆分**：`rule:state-changed` 在规则提供视图投影时拆成两条（`gmOnly` 完整状态 + GM 视图；`playerOnly` 过滤后的状态 + 玩家视图），否则隐藏的参战者会随公开事件泄露。历史时间线因此每次变更有两行。原来 `viewRuleState` 对玩家按快照里的角色集合过滤，实际等价于「全员可见」；现改为只滤掉 `hidden` 者。
- **动作集合**：除设计列出的 `encounter-start / next / end / add / remove / set-order` 外，新增 `encounter-hide`（隐藏）、dnd5r 的 `encounter-delay` / `encounter-resume`，CoC 的 `encounter-set-firearm`（持枪就绪）。延迟者恢复后紧排在当前行动者之后，先攻值取当前行动者的值。CoC 没有延迟行动。
- **入口**：玩家工具栏只在有进行中的回合时出现「战斗顺序」；GM 工具坞常驻。dnd5r 原先挂在会话人物卡「动作」页里的遭遇面板移除，由通用面板取代。GM 工具坞增至 8 个工具后在 1280–1440px 遮挡右上角控件，落到第二行的断点由 `xl` 提到 1800px。

### C. 内容包

- **检索**：FTS5 用 `trigram` 分词（`unicode61` 会把连续的中文当作一个词，无法子串命中），≥3 字符走 FTS，更短的查询退回 `LIKE`。虚表保存条目副本并由仓储在安装/删除时维护，没有使用触发器；不在 Drizzle 模型内，迁移文件里手写。
- **P1 的条目类型**：coc7e 与 dnd5r 各自只导出一个通用的 `reference`（摘要、正文、字段表）条目 schema，职业/法术/怪物等具体类型随后续期次补充；dnd5r 编译期常量仍未迁移（P5）。
- **清单细节**：`version` 必须是 semver；资源只接受位图（png/jpg/webp/gif/avif，不接受 svg）；语言覆盖包安装时底包必须已安装且规则一致，缺少对应条目只给警告；底包被覆盖包依赖时拒绝删除。
- **API 补充**：`GET /api/v1/admin/content-importers` 列出导入器；`ContentAttributionDto` 增加 `entryTypes`，资料库据此构造类型筛选；用户读取接口需要登录，署名接口公开，停用的包对用户接口与资源一律不可见。
- **配置**：新增 `[contentPacks] dir`（默认 `data/content-packs`，容器 `/app/data/content-packs`）。

### 验证

- 旧库验证：`apps/server/tests/fixtures/legacy-p0-session.sql` 是用 P0（`4ab3a82`）版本的服务端真实生成的旧库转储（迁移停在 0012，含检定、理智检定、旧 `luck:recovered`、状态编辑、一个已响应与一个待响应请求及各事件检查点）；`tests/contract/legacy-database.test.ts` 按 P0 的迁移集建库、灌入这份数据，再用当前服务端启动，验证数据无损、选项回填、旧历史回放、旧快照、响应旧待响应请求，以及回溯到 P0 检查点时旧形态请求被正确恢复。旧 dnd5r 遭遇状态由规则单测覆盖。
- 未覆盖：没有对「玩家端」工具栏中进行中的回合入口截图验证（玩家与 GM 复用同一个 `TurnTrackerPanel`，GM 端与移动端已截图）；FVTT / 5e-bits / 匕首之心导入器与远程源安装按设计留给后续各期。
