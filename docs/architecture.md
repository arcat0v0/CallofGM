# 架构设计

## Monorepo 结构（Bun workspaces）

```
CallofGM/
├── package.json          # workspaces: ["apps/*", "packages/*"]
├── packages/
│   ├── shared/           # zod schema：WS 消息协议、团状态枚举、通用骰点；规则专属 schema 在 src/rules/{ruleId}/
│   ├── theme-sdk/        # 主题插槽契约、上下文类型、defineTheme 与运行时 API 声明
│   └── theme-cli/        # cogm-theme：主题脚手架、esbuild 构建、.cogmtheme 打包
├── apps/
│   ├── client/           # React 19 + Vite + TanStack Router + Zustand + Tailwind v4 + shadcn/ui
│   └── server/           # Elysia + Drizzle + bun:sqlite
├── data/                 # 运行时数据（SQLite、上传媒体、已安装主题与内容包），本地默认位于 apps/server/data/，不入库存磁盘
└── docs/                 # 本目录
```

`packages/shared` 是协议的单一事实来源：服务端用 zod 做运行时校验，客户端用 `z.infer` 拿类型。改协议 → 两端编译期报错。

## 主题系统（UI 自定义）

自部署者可通过运行时 React 主题插件替换页面布局、视觉与站点文案，核心代码不参与构建。完整格式、SDK、安全与验证流程见 `docs/theme-system.md`；本节只记录架构约束。

- **主题 = 编译产物插件**：`.cogmtheme`（zip）内为 `theme.json` + `bundle.js` + `bundle.css` + 静态资源；服务端不接收/不执行 TSX。作者用 `packages/theme-cli`（esbuild）本地构建，CLI 将 `react`/`react-dom`/`@cogm/theme-sdk` 替换为 `globalThis.__COGM_THEME_SDK__` 代理，主题与核心共享同一份 React。
- **页面级插槽**：核心拥有路由、状态、WS 与服务端权威判定；主题只覆盖 `packages/theme-sdk` 声明的 14 个插槽（进团/玩家视图/GM 控制台/GM 后台）。未覆盖插槽、加载失败或插槽抛错均回退内置 `default` 主题；`?theme=default` 为强制逃生开关。
- **作用域与服务端权威**：玩家进团/沉浸视图使用模组 `themeId`（由快照与进团信息下发，客户端不可自选）；GM 控制台与后台使用实例级 `ui_settings.gmThemeId`，由 admin 在实例设置中写入。入口与登录页固定默认主题。
- **严格版本**：`apiVersion` 必须等于核心 `THEME_API_VERSION`（当前 1）；同一 id 只能安装更高 semver 版本，保留最近 2 个版本，静态文件按 `/themes/:id/versions/:version/*` 长期缓存。
- **文案单一来源**：核心 UI 文案集中在 `apps/client/src/i18n/messages/zh-CN.ts`，主题可通过 `messages` 按 key 覆盖；系统消息使用稳定 `ChatMessage.isSystem` 字段，禁止文案匹配。
- **安全边界**：主题 bundle 是完整权限的浏览器代码，仅 admin 可上传且需同源校验；安装时校验哈希、路径白名单、大小/条目限制并原子落盘。不引入签名校验，admin 上传等同安装可信插件。

## 配色方案与深色孤岛

站点支持 浅色 / 深色 / 跟随系统。偏好与产品规则见 `docs/product.md`「UI · 明暗模式」，主题包的双配色与锁定见 `docs/theme-system.md`「明暗与配色锁定」；本节记录实现约束。

- **Token 切换**：`apps/client/src/styles/theme.css` 的 `@theme` 默认值即深色（零回归）；紧随其后的 `:root[data-scheme="light"]` 只重定义 `--color-md-*` 角色、`dossier-*`、`sealed-*`、`field-highlight` 等随明暗变化的 token。`accent`、`surface`、`field` 等语义别名与 `@theme` 同在 `:root`，经 `var()` 自动跟随，不在浅色块重复。全部 token 仍只定义在 `theme.css`。`@custom-variant dark` 让 shadcn 残留的 `dark:` 类按实际明暗（含孤岛）生效。
- **解析与落地**：`index.html` 内联首帧脚本读 localStorage 缓存与 `prefers-color-scheme`，在样式加载前写 `<html data-scheme>`、`color-scheme` 与 `theme-color`；`apps/client/src/stores/color-scheme-store.ts` 持有偏好、系统明暗与主题锁定，按「主题锁定 > 用户偏好（system 跟随系统）」解析并写回 `<html>`。`<html data-scheme>` 是明暗的唯一事实来源，不能只靠 CSS token 的第三方组件（如 sonner）经 `useDocumentScheme()` 订阅它。
- **服务端**：`user_preferences(user_id PK, color_scheme, updated_at)`，`GET/PUT /api/v1/me/preferences`（`packages/shared/src/preferences.ts`），仅登录账号可用，PUT 校验 Origin；无记录时返回 `system`。客户端在登录与账号校验后拉取并回写缓存，切换时本地立即生效再写服务端。
- **深色孤岛**：舞台（玩家端、GM 控制台与玩家视图预览的 `play.stage` / `gm-console.stage` 槽位外层，由 `SchemeIsland` 包裹，对自定义主题同样生效）、阶段横幅与 GM 浮动卡的根节点带 `data-scheme-island="dark"`，子树内颜色角色回到深色值，并设置 `color-scheme: dark` 与默认文字色。
  - **别名必须在孤岛上重声明**：自定义属性里的 `var()` 在声明它的元素上就已求值，仅重定义 `--color-md-*` 不会让继承自 `:root` 的 `--color-accent` 等别名变回深色。因此 `theme.css` 的 `[data-scheme-island="dark"]` 块镜像了 `@theme` 中全部引用颜色角色的 token（深色值），浅色块里重定义过的 token 也在其中回到深色值。`apps/client/tests/theme-tokens.test.ts` 校验两者同步：修改 `@theme` 的角色或别名后须同步该块。
  - 孤岛的限制：Radix 的 Popover / Select / Dialog 等渲染到 `document.body` 的内容不在孤岛子树内，随站点明暗显示。
  - 窄屏 GM 控制台不显示舞台，GM 浮动卡的毛玻璃后面是页面底色，故在 `< lg` 用不透明的等效深色（`stage-glass-solid`）替代。
- **阴影**：Tailwind 的 `shadow-*` 工具类会内联阴影值，不会随 CSS 变量变化；需要随明暗变化的内高光改用颜色 token（`inset-shadow-2xs inset-shadow-field-highlight`）。
- **纸张**：`paper-*`、`ink-*`、`phase-*` token 是实体隐喻，不随明暗变化；骰票、鉴定单、阶段横幅不再在组件里写内联 CSS 变量或颜色字面量。

## 服务端权威原则

以下判定一律在服务端执行，前端只渲染结果、禁用输入：

- 团状态机流转（等待开始/准备中/进行中/已结团）与团内阶段（自由讨论/演绎时间/强制CG/自由演绎）
- 每条消息"是否允许发出、记为场外还是角色扮演"的裁决，以及演绎发言的放行（GM 待呈现队列）
- 掷骰与技能鉴定（服务端生成随机数、从库中人物卡读取目标值并判级，前端不传任何数值）
- 角色团内状态变更（HP/MP/SAN、状态标记；仅 GM 指令与理智检定自动扣减两个入口）
- 情报可见性（秘密情报只推送给可见者，禁止全员广播后前端隐藏）
- 团级可见性设置（公开队友人物卡 / OB 可见 PC 数值）对快照与事件的过滤，按查看者席位逐连接裁剪
- 账号角色与资源所有权：登录、会话顶替、所有者过滤、管理员越权隔离

发言与自主掷骰的权限矩阵定义在 `packages/shared` 的 `policy.ts`（`decideChatMessage` / `canPlayerInitiateDiceRoll`）：服务端据此拒绝命令，前端用同一函数只做输入禁用，避免两套规则漂移；席位（PC/OB）由快照的 `viewer.seatRole` 下发，前端不自行推断。

- 踢人、黑名单校验（WS 握手时校验指纹）

## 服务端持久化边界

- HTTP 与 WebSocket 路由通过组合根共享认证插件和无状态仓储。写入型实时命令用当前命令事务建立仓储，使业务写入、历史记录与 outbox 同步提交。
- 实时快照与在线列表共用持有者名称查询。快照与 BGM 控制共用音频读模型。语音广播每次按团一次读取团状态、有效席位与踢出状态，再按各连接的身份投影。
- Tier 3 保留实时事务协调器与多表读模型的直接持久化访问。清单限于 `realtime/session-command-executor.ts`、`realtime/session-event-bus.ts`、`realtime/presence-service.ts`，以及 `realtime/application/` 下的 `build-snapshot.ts`、`session-history.ts`、`history-recorder.ts`、`runtime-snapshot.ts`、`history-rewind-commands.ts`、`chat-message-mapper.ts`、`kicked-players.ts`。情报发放概览位于 `handouts/infrastructure/grant-overview.ts`。

`bun run check:boundaries` 在服务端检查模块公开入口、具体规则隔离与分层导入。检查覆盖静态导入、重新导出和字面量模块加载，并按共享规则目录识别具体规则命名空间。上面的 Tier 3 清单按文件限定，只豁免持久化依赖。客户端检查具体规则导入、规则 ID 硬编码与默认主题读取实时 Store 的边界。

## WebSocket 设计

- 每个团一个 topic：`session:{id}`。连接加入团即 `ws.subscribe`，广播用 `server.publish`。
- **定向消息**（如秘密情报）不走 topic，服务端按连接注册表向可见者逐连接推送。
- 消息信封：`{ eventId: number, type: string, payload: T }`，eventId 为团内单调递增序号。
- 事件可见范围 `visibility` 包括：`public`（全员）、`gmOnly`（仅 GM）、`pcPlayers`（GM + 有 PC 席位的玩家，用于 OB 不可见但 PC 可见的状态同步）、`playerOnly`（所有非 GM 连接，含 PC 与 OB）、`selectedPcIds`（指定 PC）与 `connectionOnly`（单连接）。投递、补发与快照共用同一套 `checkVisibility` 判定。
- **断线补发**：服务端为每个进行中的团在内存维护一个环形事件日志（近 N 条），日志条目带可见范围（全体 / 指定 PC 集合 / GM + PC 席位）。客户端（partysocket 自动重连）重连时携带 `lastEventId`，服务端按请求者身份过滤后补发缺失事件；缺口超出日志范围则下发全量快照（团名与可见性设置、请求者身份 `viewer`（是否 GM、席位 PC/OB）、当前场景、在场立绘及表情、阶段、音频状态、对该玩家可见的情报及其已读状态、对该玩家可见的各角色团内状态与人物卡、待其响应的鉴定请求、最近聊天区时间线及回看游标、最近一次回溯提示 `lastRewind`）。
- 新加入者直接走全量快照路径。
- 舞台编排的 `stage:layout` 可随排布提交在台人物的表情变更。服务端校验本团人物和可用表情后在同一事务内保存，并通过 `stage:layout-changed` 一并更新客户端排布和表情。`expression:changed` 继续记录各角色的表情变化。
- 团内 NPC 编组走 REST：`POST /api/v1/gm/sessions/:id/npcs` 校验 GM 所有权、`kind=npc` 与规则一致，未关联模组时自动关联后写入团内人物快照；`DELETE /api/v1/gm/sessions/:id/npcs/:characterId` 只软删该团内快照。两者成功后向全团发送 `session:refresh`，不删除人物本体与历史。
- GM 舞台沿用 `play.stage` 的桌面视口布局，使立绘位置与玩家端一致；顶栏统一的「舞台」编排弹窗复用同一 `play.stage` 插槽并按模组 `themeId` 建立独立主题上下文，不改变 GM 界面主题，NPC 状态使用服务端公开投影。自由摆台编排通过 `stage:layout` 命令提交结构化 `StageComposition`（`mode: auto | custom`、`emphasizeSpeaker`、`items[]` 含 `characterId/x/y/scale/flipX/zIndex`，上限 12），允许在 `waiting` / `preparing` / `active` 状态执行并持久化至 `sessions.stage_composition_json`（迁移 `0013_stage_composition_and_presets`，保留旧 `portrait_layout`/`portrait_scale` 列作自动模式回退）；本团机位快照经 `POST/DELETE /api/v1/gm/sessions/:id/stage-presets` 持久化至 `sessions.stage_presets_json`（上限 16，仅 GM 快照下发）；移出团内 NPC 时在同一事务内自动从 `stage_composition_json` 清理对应条目。客户端 `PortraitLayer` 使用容器查询单位（`cqh`/`cqw`）按安全区归一化坐标跨端渲染，并支持编排器的草稿覆写与本地预览表情覆写，不破坏 `@cogm/theme-sdk` 插槽契约。
- **聊天区时间线**：快照与回看共用同一条持久化时间线——已呈现的聊天消息（`session_messages`）与时间线活动事件（`session_history_events`，含掷骰/已完成鉴定、场景切换、阶段变化、情报发放、表情变化与回溯事件）按 `eventId` 升序合并（`packages/shared` 的 `HistoryItem`）。活动事件逐条按 `visibility` 与 `playerVisible` 过滤，状态变更仅 GM 历史可见。快照下发最近 50 条，并附游标 `history: { beforeEventId, hasMore }`。
- **历史回看分页**：客户端以命令 `history:page`（`HistoryPageQuery { beforeEventId?, limit? }`，limit 默认 50、上限 100）请求更早的记录，回执在 `command:accepted` 的 `payload.history` 中返回 `{ items, hasMore, beforeEventId }`。`beforeEventId` 为排他上界，`hasMore=false` 时为 null。分页与实时事件共用同一套按请求者身份的可见性过滤（秘密/暗骰事件永不外泄，待呈现与已丢弃消息不进入时间线），因此 OB/GM/PC 各自看到同一位置的不同切片；玩家历史不按加入时间截断（含加入前的公开记录），不包含自己的待审/未通过发言与因回溯归档的内容；结团后该命令仍可用（只读回看）。

## 演绎发言队列（隐式审核）

- 生命周期：玩家发送演绎消息 → 服务端写入该团的**待呈现队列**（不广播、不进事件日志、不分配 eventId）→ GM 控制台实时看到队列，可排序、放行、拒绝（可附拒绝理由）→ **放行时才分配 eventId**、写入事件日志并广播进场景；拒绝后消息保留在已驳回列表，作者侧收到未通过状态与理由。
- eventId 只在放行时分配，保证事件日志与断线补发的顺序即"呈现顺序"，与队列内部状态无关。
- 玩家端显示自己的待审查/驳回状态：发送后作者连接即时收到 `chat:pending`，拒绝时收到 `chat:rejected`（含理由）；快照额外下发本人 `ownPendingMessages` / `ownRejectedMessages`，刷新或重连后状态不丢。完整队列仍只对 GM 可见。
- 未被放行的消息不出现在公共聊天时间线或历史回看中。
- 演绎消息可携带表情切换 `expressionId`（服务端校验只能操作发言者自己的 PC），放行时随消息一并广播，场景立绘同步切换；表情**预览**为纯前端功能（玩家浏览自己 PC 的各表情立绘素材），无服务端交互。
- PC 玩家与 GM 的场外（OOC）消息绕过队列，即时分配 eventId 并广播；**OB 的所有发言一律入队**，经 GM 放行后才上公屏。
- 完整队列只对 GM 可见：随 GM 端快照下发，GM 重连不丢队列；队列持久化到 SQLite，服务端重启不丢失未放行的发言。玩家只读取自己的队列条目与驳回理由。
- GM 的 `chat:send` 可携带 `characterId` 指定本团 NPC 作为发言者：服务端校验该人物在本团且 `kind=npc`、仅允许 `roleplay` 频道；消息仍标记 `senderType=gm`，即时广播并附 NPC 名称。若同时携带 `expressionKey`，校验立绘存在后随消息写入团内表情并广播 `expression:changed`；该事件携带 `messageId`，客户端从 `ChatMessageDto.expressionKey` 生成表情标签显示在聊天气泡头部与舞台对话名牌附近，且不再把它单独渲染成时间线系统消息（手动切换表情仍保留独立记录）。

## 规则系统抽象

已注册 CoC 7e（`coc7e`）、D&D 第五版 2024（`dnd5r`）、匕首之心（`daggerheart`）和 D&D 第五版 2014（`dnd5e`）。**所有规则相关逻辑必须通过统一的规则系统接口接入，通用业务代码禁止硬编码任何具体规则的判定**（见 `AGENTS.md`）。

- 服务端以面向对象组织：`RuleSystem` 抽象类 + 每种规则一个实现类（`apps/server/src/rules/{ruleId}/`）。职责边界：
  - 不可变元数据：`id`、`name`、实现 `version`、核心兼容 `apiVersion`、`description`、`permanentSheetFields`、可选的 `permanentFieldRange`（`{ min, max }`）
  - 人物卡 schema、空卡构造、Excel 解析器与导入器
  - 必须实现鉴定选项校验、掷骰判定与同步预览投影。规则使用注入的 `RandomSource` 生成骰点，并返回鉴定引起的状态变更。
  - 通用层不含任何具体规则的概念。理智检定、幸运花费与恢复属于 CoC 7e 自己的规则动作，经通用 `rule:action` 提交；技能成长（`SkillGrowthCapability`）与车卡属性生成（`CharacterCreationCapability`）是可选能力，团后成长确认路由只在规则具备成长能力时可用，规则不具备时返回 `RULE_ACTION_UNSUPPORTED`。
  - 可选的回合追踪：`viewTurnTracker(ruleState, viewer)` 把规则运行态投影为通用 `TurnTrackerView`（见「回合追踪」）。可选的内容包条目 schema：`contentEntrySchemas`（见「内容包」）。
  - 规则动作返回 `RuleActionResult`：状态变更、规则运行态、要广播的事件（`check` 或 `rule` 两类描述，由通用层统一分配 eventId 并按「暗骰 / NPC」裁定可见范围，暗骰追加 `dice:sealed`）、回执载荷；`ruleActionPolicy` 声明动作是否在团结束后仍可用、玩家发起时是否免阶段限制。
  - 车卡属性生成（`CharacterCreationCapability`）是可选能力：规则校验 GM 在提交链接上设定的生成方式（`parseCreationOptions`），用注入的 `RandomSource` 一次性掷出结果（`rollCreation`），并声明可选候选项数（`creationChoiceCount`，CoC 7e 的天命改购点占一个候选项）。通用层只保存与转发不透明 JSON，并在提交人物时锁定选择；CoC 7e 的“天命 N（可改购点）”与“购点 + 骰幸运”schema 在 `packages/shared/src/rules/coc7e/generation.ts`。客户端对应 `RuleComponent.capabilities.characterCreation`（链接设定编辑器、链接标签、审核比对），车卡编辑器经 `RuleCreationEditorProps.creation` 取得掷骰上下文。
  - 团内状态的 schema 定义与初始化由规则拥有。初始化接收人物卡及团和人物标识。
  - 允许扩展项声明：CoC 允许自定义技能（名称/基础值/当前值），不允许自定义属性、公式、成功等级或特殊检定
  - `RuleComponent.parseDiceCommand` 在客户端将规则骰点命令转换为结构化鉴定或规则动作。匕首之心提供 `/dh`、`/rx` 和 `/dmg`，服务端统一按团规则校验结构化载荷。
- 服务端维护规则注册表 `ruleId → RuleSystem 实例`；模组、团、人物、模板各自记录 `ruleId`，创建时必须显式提交，创建后不可切换。服务端不提供默认规则。
- `GET /api/v1/rules` 暴露已注册且 `apiVersion` 兼容的元数据；前端选择器只消费该接口，不硬编码规则列表。
- 客户端由 `apps/client/src/rules/registry.ts` 按 `ruleId` 查找 `RuleComponent`。每个规则负责其人物卡、检定、状态编辑与事件展示，幸运和 Excel 导入等可选能力由组件声明。运行时界面通过注册表取用实现，默认主题通过现有主题 SDK 插槽属性取用数据。
- 通用层只保留规则无关能力：普通骰点表达式、事件广播与可见性、演绎队列、团状态机。
- `packages/shared` 按规则命名空间组织：通用 schema 在 `src/` 顶层，规则专属 schema 在 `src/rules/{ruleId}/` 下，以 `coc7e`、`dnd5r` 等命名空间导出。`RuleId` 协议为受限字符串，具体合法性由服务端注册表校验。
- 快照、日志与 WS 规则相关 payload 携带 `ruleId`，由对应规则模块的 zod schema 校验。
- 骰点与鉴定入口统一使用 `packages/shared` 定义的结构化 WS command：普通骰点由骰点面板提交表达式，玩家自主鉴定由人物卡提交技能标识，GM 鉴定请求由控制台创建并由目标玩家确认响应。聊天消息作为文本存储，骰点输入先由客户端路由到结构化命令。
- 鉴定信封只有 `{ characterId, skillKey, hidden?, options? }`：难度、奖惩骰、优劣势等规则参数一律放在 `options`，由所属规则的 zod schema 校验（CoC 7e 为 `{ difficulty, bonusDice, penaltyDice }`，缺省值由规则补全）。`check_requests.options_json` 保存规则校验后的选项，`CheckRequestDto` 不再有顶层难度字段。迁移 `0016_check_request_options` 先把旧的难度/奖惩骰列回填进 `options_json` 再删除这些列；回溯恢复旧检查点时由 `parseRuntimeSnapshot` 把旧形态折叠进 `options`。
- GM 状态编辑 `state:edit` 的载荷为 `{ characterId, edit }`，`edit` 对通用层不透明，字段与范围由规则的 `applyGmStateEdit` 校验（类型错误为 `VALIDATION_FAILED`，CoC 7e 超过 0–99 上限为 `STATE_EDIT_OUT_OF_RANGE`）。
- `check:resolved` / `check:amended` 事件载荷携带 `ruleId`（团的规则），客户端据此选择规则组件；旧事件没有该字段时，客户端依次回退到结果内的 `ruleId`、角色所属规则与团规则，仍无法识别则不渲染。
- D&D 按 `packages/shared/src/rules/dnd5r/` 定义的人物卡、目录和规则指令运行，服务端实现位于 `apps/server/src/rules/dnd5r/`。普通鉴定沿用 `check:perform` / `check:request` / `check:respond`。可选 `options` 交规则校验，`check_requests.options_json` 保存已校验的请求选项以供重连和回溯。攻击会读取目标团内人物卡，结果省略目标 AC。
- `rule:action` 封装规则专属动作，由团所属 `RuleSystem` 校验和执行。通用层核验团状态、角色席位和阶段并持久化变更；未识别的动作名返回 `RULE_ACTION_UNSUPPORTED`。D&D 用该指令处理遭遇、伤害、治疗、状态、资源和休整；CoC 7e 用它处理 `san-check`、`spend-luck`、`recover-luck` 与 DEX 顺序遭遇。规则运行态（遭遇）写入 `sessions.rule_state_json`。迁移 `0008_rule_runtime` 添加这两个可空 JSON 列。
- D&D 2024 的效果变更按显式优先级排序，缺省为 FVTT 模式编号乘以 10。同优先级保留输入顺序。白名单内的 custom 模式按字面值赋值，不执行脚本。
- D&D 长休默认恢复所有已消耗的生命骰。GM 可为本次长休启用团规，仅恢复一半生命骰（向下取整，至少一枚）。
- `rule:event` 是通用的规则结算事件 `{ ruleId, kind, characterId?, payload }`（如 CoC 幸运恢复 `kind: "luck-recovered"`），随历史与运行检查点保存；客户端由对应 `RuleComponent.formatRuleEvent` 渲染。历史中旧版 `luck:recovered` 事件不再产生，但仍可回放，由 `RuleComponent.formatLegacyEvent` 渲染。
- `RuleRuntime.findContentEntry` 通过当前事务的资料库仓储查找已启用包内的指定类型条目。鉴定和规则动作可读取武器、领域卡、敌人等条目。
- `resolveCheck` 的可选 `ruleState` 与人物变更及鉴定事件在同一指令事务中写入。匕首之心可在行动检定中更新恐惧、聚光灯和动态倒计时。快照、实时更新与历史补发使用 `viewRuleState` 的可见性投影，GM 专属的恐惧池和倒计时从玩家视图移除。
- `validateNewCharacter` 与 `validateCharacterUpdate` 是可选的人物生命周期钩子，用于校验建卡资料引用并对已存人物执行进阶或撤销。
- 游戏指令通过绑定到当前指令事务的 `GameplayRepository` 读写团规则状态及角色团内状态。NPC 状态事件在写入后通过同一仓储读取公开字段配置。

- 客户端实时状态保留 `usePlayStore` 作为公开入口。`apps/client/src/stores/play/` 下的 Zustand 切片管理各业务状态，快照协调器和事件处理器负责路由 WebSocket 更新。页面继续使用现有选择器与 Store 方法，默认主题消费插槽属性。

### D&D 2024 资料与团内结算

- 内置 SRD 5.2.1 内容包在启动时安装或升级。人物卡以 `packId/entryId` 引用职业、背景、物种、法术和装备，旧目录 ID 在读卡时映射，未知 ID 保留为自定义内容。
- 活动从内容条目读取。地图模板按规则距离投影，服务端重新核对覆盖与目标可见性。攻击与伤害骰由服务端生成，豁免请求发给目标持有者或 GM。GM 在卡片或 token 面板应用伤害，按各伤害类型处理免疫、抗性和易伤，再扣除临时生命值。
- 效果实例记录来源、持续时间和专注关联。专注豁免失败、失能或手动结束时清除同源的关联效果。伤害、资源消耗和休息变更进入团内检查点，可随历史回溯。
- 多职业按总等级确定熟练，按职业确定生命骰、特性与准备法术。常规法术位和契约位分开扣除和恢复。主卡以受版本保护的人物卡动作写入升级选择与生命骰结果，可撤销最近一级。团内仍由 GM 显式同步新卡。

## 回合追踪

通用层只管「谁在场、谁在行动」的展示与同步，判定与状态推进由规则实现，各规则允许重复代码。

- `packages/shared/src/turn-tracker.ts` 定义 `TurnTrackerView { mode, round, active, combatants[] }`；参战者含稳定 `id`、`characterId`、`tokenId`（规则可选填写；客户端未填时按 `characterId` 关联地图 token）、`kind`、`hidden`、`acting`、`order` 与规则提供的 `badges`。
- `RuleSystem.viewTurnTracker(ruleState, viewer)`：对 GM 返回完整视图（隐藏者带 `hidden` 标记，便于取消隐藏）；对其他人必须在服务端滤掉 `hidden` 的参战者，当前行动者是隐藏者时玩家看不到谁在行动。动作仍走 `rule:action`（`encounter-start` / `next` / `end` / `add` / `remove` / `set-order` / `hide` 等，均为 GM 专属）。
- 同步：快照携带按请求者投影的 `ruleState` 与 `turnTracker`；一次规则状态变更拆成两条 `rule:state-changed` 事件——`gmOnly` 带完整状态与 GM 视图，`playerOnly` 带经 `viewRuleState` 过滤的状态与玩家视图，隐藏的参战者不会出现在任何下发给非 GM 的载荷里。规则运行态在检查点内，回溯自动恢复，无需额外处理。
- dnd5r：先攻排序按先攻值、DEX、名字；支持延迟行动（轮转跳过，恢复后紧排在当前行动者之后）、中途加入与移除、重设先攻、隐藏。旧遭遇状态缺少 `dex` / `hidden` / `delayed` 时由 schema 默认值补全。
- daggerheart：`mode: "spotlight"` 可同时标记多个行动者。恐惧结果将聚光灯交给 GM，地图按当前行动者高亮关联 token。
- coc7e：`mode: "dex-order"`，按 DEX 降序，持枪就绪者按 DEX+50；支持增删、切换持枪就绪与隐藏；轮次推进同 dnd5r。
- 客户端：通用 `TurnTrackerPanel`（`features/turn-tracker/`）渲染视图，规则经 `RuleComponent.turnTrackerControls` 提供操作区；入口为玩家工具栏（桌面气泡 / 移动弹窗，仅在有进行中的回合时出现）与 GM 工具坞「战斗顺序」。

## 内容包（`.cogmpack`）

- 规则代码只负责机制，职业、法术、怪物等数据以内容包安装。包为 zip：`manifest.json` + `entries/<type>.jsonl`（每行一个条目）+ 可选 `assets/`；协议在 `packages/shared/src/content-packs.ts`，清单区分 `kind: "content" | "language-overlay"`，含授权署名（`license`）与来源（`source`）。
- 每个规则在 `packages/shared/src/rules/{ruleId}/content.ts` 导出 `contentEntrySchemas`（按条目 type 索引），服务端 `RuleSystem.contentEntrySchemas` 声明后该规则才接受内容包。安装整包校验：清单、条目类型、逐条 `data`、包内 id 唯一、图片引用、语言覆盖包的底包存在；任何一条失败整包拒绝（不做部分安装），错误响应的 `metadata.report` 列出失败条目与行号。同 id 只能以更高 semver 升级并保留启用状态。
- 存储：迁移 `0017_content_packs` 新增 `content_packs`、`content_entries` 与 FTS5 虚表 `content_entries_fts`（trigram 分词，中日韩文本可按 ≥3 字符子串命中，更短的查询退回 LIKE；虚表由仓储在安装/删除时维护，不在 Drizzle 模型内）。图片存于配置 `[contentPacks] dir`（默认 `data/content-packs/<packId>/assets/…`），经 `GET /api/v1/content/assets/:packId/*` 提供，路径防逃逸且只允许位图格式。
- API：管理员 `POST/GET /api/v1/admin/content-packs`、`PATCH/DELETE :id`、`GET /api/v1/admin/content-importers`；登录用户 `GET /api/v1/content/entries`（`ruleId`、`type`、`q`、`lang`、`limit`、`cursor`，键集分页）、`/entries/:packId/:entryId`、`/assets/:packId/*`；公开 `GET /api/v1/content/attributions`。停用的包对用户接口与资源不可见。
- 语言覆盖包清单声明 `targetPackId`、semver 范围 `targetVersionRange`、`language` 与可选整数 `priority`（默认为 0）。P1 的 `overlayOf` 继续可读。底包被覆盖包依赖时不可删除，版本不匹配的覆盖包不会参与读取或搜索。
- 覆盖条目由 `id` 和 `type` 定位，可设 `name`、用于检索的 `nameAlt` 和嵌套文本补丁 `data`。规则通过 `RuleSystem.contentTranslatablePaths` 按条目类型声明相对于 `data` 的点分路径，`*` 匹配一个已存在的键或数组下标。安装报告列出找不到的条目、未声明路径和无效文本，相关补丁跳过。资料库通过 `lang` 请求对应语言，列表与详情通过 `original=true` 返回底包原文。读取时逐字段叠加，优先数值较大者，同优先级按安装时间及包 ID 确定顺序。改名时 DTO 的 `nameAlt` 保留底包原名；检索将底包及所有生效覆盖包的名称和别名归并到同一底包条目。
- 导入器框架：`ContentImporter { id, ruleId, label, remoteSource?, accepts, convert }`，注册表按 ruleId 分组（规则专属优先，`*` 为通用）；原生 `.cogmpack` 导入器逐行解析 JSONL。声明 `remoteSource` 后，管理员可调用 `POST /api/v1/admin/content-importers/:id/install`，由服务端下载注册的固定来源。匕首之心导入器校验锁定归档内的中英文 Markdown 摘要，远程安装和离线上传经同一转换路径生成条目和覆盖报告。
- 导入器框架：`ContentImporter { id, ruleId, label, remoteSource?, accepts, convert }`，注册表按 ruleId 分组（规则专属优先，`*` 为通用）；原生 `.cogmpack` 导入器校验路径与大小并逐行读取 JSONL。D&D 2024 导入器支持 Foundry VTT 的 YAML、JSON 和 LevelDB 提取的 JSONL，以及 5e-bits 的 2024 JSON。可一次选择多个文件，职业表和等级表需一并上传。
- 内置 `dnd5r-srd` 位于 `apps/server/content/dnd5r-srd/`。服务端启动迁移完成后自动安装或升级该包，沿用整包校验、版本检查和署名接口。内置基础包保持启用，以便历史人物卡能解析引用。构建内容包使用 `bun apps/server/scripts/generate-dnd5r-srd.ts`，需要网络、`tar` 与 `pdftotext`。覆盖报告随包提交。加上 `--archive /tmp/dnd5r-srd.cogmpack` 可离线打包供原生导入器上传。
- D&D 2024 人物卡在规则解析时将旧目录 ID 升级为 `{ packId, entryId }`，未知旧 ID 保留在卡内的 `customId` 中。旧角色版本和团快照继续按同一规则解析，保存新版时写出引用。服务端从已安装包读取衍生数据，客户端经内容包接口加载建卡、怪物与法术目录。
- D&D 2024 的效果实例随团内人物状态存储。规则动作 `effect-apply` 和 `effect-remove` 由主持人管理，回合推进与休息可产生 `effect-expired`。效果变更仅接受规则定义的数值与布尔键。活动动作 `activity-use` 校验角色所属条目和可用资源，产生 `activity-used` 卡片并关联标准检定请求。团内地图从已保存的模板坐标与可见 token 在服务端重算覆盖，卡片提供骰点、命中与豁免结果供裁定。
