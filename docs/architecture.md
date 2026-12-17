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
- 玩家桌面、GM 导演画布与原位玩家预览共享 `CanonicalStageFrame`（`1440×810` 虚拟画布等比 `contain`、`SceneAmbientBackdrop` 暗化延展）。默认 `GmConsoleStage` 委托 `PlayStage`；移动端导演画布与玩家竖屏采用原生等比画框、独立的下方对话区。导演画布和「舞台编排」窗共享一份 Zustand 草稿；「玩家视角」仅替换舞台表现和顶部工具坞，浮窗布局仍保留，可切换草稿/线上、桌面/竖屏及本地试景。预览使用隔离的模组 `themeId` 插槽上下文、NPC 公开状态投影，HUD、名牌、对话及聊天预览独立开关。自由摆台编排通过 `stage:layout` 命令提交结构化 `StageComposition`（`mode: auto | custom`、`emphasizeSpeaker`、`items[]` 含 `characterId/x/y/scale/flipX/zIndex`，上限 12），允许在 `waiting` / `preparing` / `active` 状态执行并持久化至 `sessions.stage_composition_json`（迁移 `0013_stage_composition_and_presets`，保留旧 `portrait_layout`/`portrait_scale` 列作自动模式回退）；本团机位快照经 `POST/DELETE /api/v1/gm/sessions/:id/stage-presets` 持久化至 `sessions.stage_presets_json`（上限 16，仅 GM 快照下发）；移出团内 NPC 时在同一事务内自动从 `stage_composition_json` 清理对应条目。客户端 `PortraitLayer` 使用统一比例底基线（`144/810`）与容器查询单位（`cqh`/`cqw`）跨端渲染，名牌与状态条悬浮叠在立绘底部淡出边缘不改变立绘锚点，并支持编排器的草稿覆写与本地预览表情覆写，不破坏 `@cogm/theme-sdk` 插槽契约。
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
- 两个 D&D 底包分别为 `dnd5r-srd`（2024，SRD 5.2.1）与 `dnd5e-srd`（2014，SRD 5.1）。各自声明可译路径，覆盖包通过目标包和版本独立应用。补译脚本 `bun apps/server/scripts/translate-dnd5r-srd.ts --target <pack-id>` 按相应规则生成 `<pack-id>-zh-llm`，2024 目标还需传入锁定的塞壬舵 ZIP 以跳过已有译文。2014 目标从底包英文直接翻译。生成后，服务重启时会将译包列为可选内置包，管理员可从内容包页面安装。
- 导入器框架：`ContentImporter { id, ruleId, label, remoteSource?, accepts, convert }`，注册表按 ruleId 分组（规则专属优先，`*` 为通用）；原生 `.cogmpack` 导入器逐行解析 JSONL。声明 `remoteSource` 后，管理员可调用 `POST /api/v1/admin/content-importers/:id/install`，由服务端下载注册的固定来源。匕首之心导入器校验锁定归档内的中英文 Markdown 摘要，远程安装和离线上传经同一转换路径生成条目和覆盖报告。
- 导入器框架：`ContentImporter { id, ruleId, label, remoteSource?, accepts, convert }`，注册表按 ruleId 分组（规则专属优先，`*` 为通用）；原生 `.cogmpack` 导入器校验路径与大小并逐行读取 JSONL。D&D 2024 导入器支持 Foundry VTT 的 YAML、JSON 和 LevelDB 提取的 JSONL，以及 5e-bits 的 2024 JSON。可一次选择多个文件，职业表和等级表需一并上传。
- 内置 `dnd5r-srd` 位于 `apps/server/content/dnd5r-srd/`。服务端启动迁移完成后自动安装或升级该包，沿用整包校验、版本检查和署名接口。内置基础包保持启用，以便历史人物卡能解析引用。构建内容包使用 `bun apps/server/scripts/generate-dnd5r-srd.ts`，需要网络、`tar` 与 `pdftotext`。覆盖报告随包提交。加上 `--archive /tmp/dnd5r-srd.cogmpack` 可离线打包供原生导入器上传。
- 塞壬舵导入器的在线和离线路径接受同一 SHA-256 的固定源码 ZIP，按 GB18030 解码 HTML。译名以分类目录及双语标题匹配底包英文名；可提取的法术正文须与两个官方 SRD 版本的对应章节核对。英文文本指纹由 `apps/server/scripts/verify-dnd5r-chm-fields.ts` 从官方 PDF 和底包数据生成。
- 内置目录端点 `GET /api/v1/content/packs/:packId/entries` 也接受 `lang` 和 `original`。客户端保留底包及本地化目录，使用底包名称维持旧卡引用和衍生属性，活动事件携带条目和活动引用供展示时选译文。旧事件继续使用已存内容。覆盖优先级可用管理员 PATCH 接口更新。
- D&D 2024 人物卡在规则解析时将旧目录 ID 升级为 `{ packId, entryId }`，未知旧 ID 保留在卡内的 `customId` 中。旧角色版本和团快照继续按同一规则解析，保存新版时写出引用。服务端从已安装包读取衍生数据，客户端经内容包接口加载建卡、怪物与法术目录。
- D&D 2024 的效果实例随团内人物状态存储。规则动作 `effect-apply` 和 `effect-remove` 由主持人管理，回合推进与休息可产生 `effect-expired`。效果变更仅接受规则定义的数值与布尔键。活动动作 `activity-use` 校验角色所属条目和可用资源，产生 `activity-used` 卡片并关联标准检定请求。团内地图从已保存的模板坐标与可见 token 在服务端重算覆盖，卡片提供骰点、命中与豁免结果供裁定。
- 客户端：管理后台 `/admin/content-packs`、通用资料库 `ContentLibrary`（搜索 + 类型筛选 + 列表 + 详情抽屉，条目详情由 `RuleComponent.contentEntryView` 渲染，缺省为字段表；入口为 GM 工具坞与人物卡页）、公开页 `/credits`。

## 战斗地图（P2）

场景分舞台（`kind = stage`，DOM 立绘舞台，见「渲染与部署」）与地图（`kind = map`）。地图的数据、权限与可见性全部服务端权威，客户端只负责渲染与交互。

- **数据模型**：`scenes.kind/map_json`；模组内的地图场景即地图模板。团内实例表 `session_scenes`：GM 首次切到某模组地图时按模板整体复制（copy-on-first-use，文档换新 id），团内新建的地图只有实例（`module_scene_id` 为空）；团内修改不回写模组，舞台场景不复制。`MapConfig`（`packages/shared/src/map/config.ts`）含网格（方格、四种六角偏移、无网格；size/distance/units/颜色/透明度/偏移）、底图与前景（图片或视频，带尺寸）、`padding`、`initialView`、`backgroundColor`、规则可读的 `measurement` 覆盖项与 `fog.enabled`（缺省关闭）；P4 字段预留为可选。
- **文档集合**：`tokens`、`tiles`、`drawings`、`templates`、`notes`、`fogReveals`、`walls`、`lights`、`regions`、`ambientSounds` 各一张表，共用信封（`id`、`scene_ref` 二选一指向实例或模板、`data_json`、`sort`、`hidden`、`created_by`、时间戳），各集合一份 zod schema（`packages/shared/src/map/docs.ts`）。模板文档与实例文档同 schema。
- **Token 与角色**：PC token `linked`，指向 `session_characters`，地图上改状态即改角色；NPC/怪物 token 默认不关联，放置时（`TokenSpawn`）为每只生成一个 `session_characters` 实例（标记 `tokenInstance`），复用全部规则状态机制，删除 token 时一并删除。人物卡的 `prototypeToken` 作为放置默认值。
- **协议**：`scene-map:create | update`（团内新建地图 / 改地图配置）、`scene:switch`（支持地图实例，切换时下发 `scene-doc:snapshot`）、`scene-doc:create | update | delete`（`{ sceneId, collection, docs }`，单次最多 200 条）。权限矩阵在 `packages/shared/src/map/permissions.ts`，两端共用：GM 全部；玩家只能移动/旋转自己拥有的 token（`ownerUserIds`，PC token 默认为其玩家），创建/修改/删除自己的 templates，团设置 `allowPlayerDrawings`（默认开）时创建/删除自己的 drawings；玩家不能改 `hidden`、tiles、notes、fogReveals。玩家提交移动时校验所有权、场景边界与 token 中心路径的墙体碰撞。PC 可用 `door:toggle` 开关当前地图的普通门，GM 可操作秘密门并上锁或解锁；门的变更以 `scene-doc:updated` 同步。
- **可见性**：`hidden` 文档只发 GM（快照、事件、补发统一经服务端过滤）；关联情报的 note 只发给持有该情报发放记录的玩家，发放/追加情报时补发（`note-reveal`）；未关联情报且未隐藏的 note 对所有人可见。普通地图文档通过客户端视野与迷雾遮挡。密门对玩家投影为墙，隐藏实际门类型与状态。保密内容使用服务端的 `hidden` 权限。地图素材的读取授权见下文素材链路中的「地图素材可见性」（`checkMediaAccess`）。
- **临时通道**（`DirectControlMessage`，不分配 eventId、不进日志、不补发）：`map:cursor`（团设置 `shareCursors` 可关）、`map:ping`（`ping | alert | pull`，`pull` 拉动所有人视角，仅 GM，服务端丢弃玩家的 pull）、`map:ruler`（含中途点，`gmOnly` 私下测量）、`map:targets`（自愿共享最多 32 个当前场景公开目标，15 秒心跳，30 秒过期）、`map:drag-preview`（限频 15Hz，松手后由 `scene-doc:update` 提交；隐藏 token 的预览只发 GM）。服务端转发时附发送者名与座位色（`holderColor`，两端共用）。
- **历史与回滚**：tokens 与 templates 随回溯恢复（含 token 实例角色）；tiles、drawings、notes、fogReveals、地图配置不回滚。检查点记录各实例的 tokens/templates，超过 `MAPS_DELTA_THRESHOLD`（6000 字节）时改存相对上一检查点的差量。门仅记录 `ds`，回滚时写回仍存在的门。
- **探索迷雾**：`MapConfig.fogExploration` 启用后，登录账号通过 `/api/v1/sessions/:sessionId/scenes/:sceneId/fog-exploration` 访问自己的按地图实例存储的位图。GET 返回 `{width,height,revision,bitmap}`，空图的 `bitmap` 为 null。PUT 提交 `{width,height,revision,format:"rle-v1",runs}` 替换位图，两次成功上传至少相隔 10 秒。尺寸以底图或画布为基准，每 8 场景像素采样一格，长边封顶 512 格，等比缩小后向上取整。RLE 从左上按行连续编码，交替为未探索、已探索格数，只有第一段可以是零，格数总和必须等于位图面积，最多 262145 段。GM 用 DELETE 重置全员，或带 `?userId=...` 重置指定账号。服务器更新版本号并直发 `fog-exploration:reset`（`{sceneId}`）通知相关连接。客户端重置或重连时重新 GET，旧版本上传收到 409；该存储独立于运行历史。
- **棋子视野**：`tokenVision` 启用时，玩家使用选中的首个己方棋子视角，未选中己方棋子时使用全部己方棋子的视野并集。GM 可在显示与画质面板选择任意棋子。视野渲染器按配置和墙体快照复用四叉树，按每个棋子的中心、旋转、范围与角度缓存多边形。高、中、低画质以场景分辨率的 1、1/2、1/4 倍绘制可见范围和迷雾，长边受 GPU 与 4096 像素上限约束。可见纹理遮罩地图文档层，迷雾纹理在手动迷雾下方覆盖底图。探索使用单独的高分辨率纹理累积视野多边形，只在存储时降采样成 RLE 位图。重载时用服务器位图恢复柔化边缘；同一标签页暂存限频中的进度。
- **动态照明**：场景光源与 token 的原型发光参数共用亮光、昏暗光半径及色彩 schema。光源按墙体的 `light` 感官规则裁剪多边形。WebGL 在正、负两张发光纹理分别叠加由亮光内圈向昏暗边缘衰减的能量，再将颜色与场景环境亮度合成，乘到地图内容上。启用全局光照且低于黑暗阈值时，或场景黑暗为零时，基础照明覆盖全图。基础视野的零范围棋子只看到墙内被照亮的区域，正数范围保留个人近距感知。黑暗源从局部与全局光照中扣除照亮区域，并压暗画面。可见性由静态光照覆盖决定，动画仅影响外观。高、中、低画质分别以全、半、四分之一分辨率绘制。只有可见动画光源在前台获得持续帧，系统减少动态效果时暂停动画。
- **共享几何与规则感知**：`packages/shared/src/map/geometry` 提供墙体包围盒四叉树、顺时针可见域、移动碰撞和区域线段交点。感知通过 `RuleSystem.senses` 与 `RuleComponent.senses` 读规则定义。视觉模式影响视野遮罩与照明合成。检测模式在独立控件层画棋子提示，不扩大视野或探索范围。
- **区域**：提交移动后按路径交点顺序处理进入和离开，回合追踪视图的行动者变更触发回合开始和结束。`RuleComponent.regionActions` 和 `RuleSystem.regionAction` 提供规则动作、伤害和状态适配。`MeasurementPolicy.movementCost` 应用困难地形，`suppressWeatherAt` 提供天气查询。历史记录 `region:triggered`，需要 GM 确认的切场景发 `region:scene-requested`。棋子与规则状态随历史回滚，区域及光源、环境音和墙体配置保留。
- **环境音**：客户端以己方选中棋子、所有己方棋子或 GM 视口为听者，按范围、黑暗区间及 `sound` 墙体裁剪计算增益。复用 Howler、广播音量和本地静音，并加独立环境音音量。配置、听者或场景变化才重新计算；离场释放声道。
- **网格与测量**（`packages/shared/src/map/grid/`、`template.ts`，纯 TS 两端共用）：统一网格接口（`getOffset`、`getCenter`、`getNeighbors`、`getDirectPath`、`snap`、`measurePath`，六角内部用 cube 坐标）；测量模板覆盖计算。测量策略是规则职责：`packages/shared/src/rules/{ruleId}/measurement.ts` 导出 `MeasurementPolicy`（`diagonals` 取值与 FVTT v12 对齐、默认单位与格距、可选 `rangeBand`、`templateCoverage`），客户端经 `RuleComponent.measurementPolicy` 读取；dnd5r 每格 5 尺 equidistant，coc7e 米制 exact。通用代码不判断 `ruleId`。
- **前端引擎**（`apps/client/src/features/map/`）：命令式 `MapEngine`（PixiJS v8 + pixi-viewport），图层自下而上 background → grid → tilesBelow → drawings → templates → tokens → tilesOverhead（含前景）→ lighting → vision → fog → notes → controls；各功能以渲染器（`registerRenderer`，一文档一显示对象的 `DocLayerRenderer`）与工具（`MapTool`，按 `select | target | ruler | template | drawing | tile | note | fog | wall | light | sound | region` 模式切换，另有 Ctrl 组合键临时工具）接入。React 只做 HUD、面板与菜单（shadcn），经引擎事件通信。颜色经 `MapColorResolver` 从 CSS 变量解析（`--color-map-*`，跟随明暗与深色孤岛）。画质分 `low | medium | high`（按设备自动，可手动，存本地），影响分辨率、抗锯齿、帧率上限与底图来源：完整图、2048 预览、或预览 + 按视口加载的 4096 瓦片（LRU）；`/meta` 不可用时回退原图。视频底图用静音循环的 `HTMLVideoElement` 纹理。
- **本机交互**　团内画布注册独立的 `TargetTool`。目标与操控选择分开维护，选择、指定目标和定位己方棋子通过 `visibleTokens` 复用当前楼层、图层、隐身、视野及手动迷雾判断。拖动尺由当前引擎的 `drag-ruler` 订阅驱动，沿用规则测量策略和场景地形，仅提示本地移动消耗。普通尺计算距离。GM 目录按需读取本层或全场景文档。定位、测距提示、快捷键和发言偏好留在本机。公开演绎发言复用现有实时事件，过滤补发与非当前团消息。
- **分段移动**　更新棋子时可附带 `movePath`，最多 62 个中间点，坐标与棋子左上角一致。服务端补入起终点、转换为中心线、去掉相邻重复点，按段校验玩家移动并按路径顺序处理区域，传送中断原路径。路径不进入持久化棋子数据。团内 GM 的「无约束移动」仅影响当前场景的本机拖动检查。关闭时碰撞索引包含 GM 可见的隐藏墙。权限变化时丢弃缓存，玩家不使用隐藏墙文档，服务端权限检查保持独立。
- **移动方式**　`movementMode` 随棋子保存，默认 `walk`。区域按 `modeMultipliers` 解析对应移动方式的倍率，缺省回退 `multiplier`。沿路径分段应用当前规则的 `movementCost`。回执只使用操作者可见的地形数据。
- **地图与判定**　规则通过 `RuleRuntime.mapSpatial` 请求角色间或到模板原点的距离与墙体遮挡。游戏层处理当前地图、楼层、可见性和角色绑定。规则实现转换单位，决定射程和掩护如何影响结果。角色没有唯一有效棋子时允许沿用手动裁定。
- **并行规则状态**　CoC 7e 的战斗顺序、攻击卡和追逐共同写入 `ruleState`，读取与合成由规则包统一处理。投影时过滤隐藏信息，理智、施法历史和存弹按角色保存。D&D 的反应前记录与结算记录通过窗口 ID 关联，费用仅在发起时展示。
- **棋子资源修改**　客户端由 `RuleTokenBars.edit` 提供可选的预览和命令参数，复用 `state:edit`。服务端由对应 `RuleSystem.applyGmStateEdit` 在团内按当前状态计算结果。预览值不写入地图文档，地图撤销不会回滚角色状态。
- **预览与编辑**　团内副本由 `GET /api/v1/gm/sessions/:id/scenes/:sceneId/preview` 校验主持人和团归属，返回只读快照。预览画布独立于主地图，不接入临时广播和探索写入。`LevelSceneDocStore` 在编辑层记录本机操作，撤销和重做通过原有文档命令提交，冲突时停止覆盖。切换场景、楼层或权限使历史失效。
- **楼层视角与试听**　单层地图沿用 `MapConfig.initialView`。多层地图分别使用 `baseInitialView` 与 `levels[].initialView`。缺省继承全局设置，显式 `null` 表示适配全图。监听位置由当前引擎维护，开启试听时临时替换 `AmbientField` 的听者，沿用已有混音与遮挡计算。
- **棋子交互**　选择工具通过引擎本地事件 `token-open` 请求打开属性或人物卡，`token-dragging` 通知 HUD 避让拖动，`token-menu` 用于触屏长按。React 宿主依据当前选择、可见人物数据和权限决定可用操作。这些界面事件不经 WebSocket，棋子修改仍由文档存储提交给服务端。
- **按需绘制**：静止的图片地图停止地图实例的 ticker。文档修改、交互和异步纹理就绪会唤醒绘制，惯性、ping、屋顶淡出及视频播放在需要时持续绘制。视口与 Pixi 资源维护使用实例 ticker，合成指针事件的系统监听只在地图醒着且拥有事件系统时挂接。
- **文档存储**：`SceneDocStore` 接口两种实现——团内 `SessionSceneDocStore`（play store 的 `map-slice`，从快照与 `scene-doc:*` 事件归约，命令走 WS，带临时通道）与模组编辑器的 `ModuleSceneDocStore`（REST `/api/v1/gm/scenes/:id/docs`，无临时通道）；两者共用纯归约函数，同一套地图组件用于团前准备和团内。
- **模组地图编辑器**：路由 `/gm/module/:moduleId/map/:sceneId`，与团内共用 `MapCanvas` 与 `MapToolbar`，差异经宿主适配器（`features/map/host/`：`MapHost` / `MapEnvironment`，团内与模组两种实现）注入——放置面板列本模组 NPC 与 GM 人物库、笔记的情报选择器列本模组情报、迷雾开关与网格设置经模组 REST 保存，无临时通道。新建地图向导选底图（`map` 用途上传或复用模组场景底图）→ 经 `/meta` 读尺寸（失败时浏览器解码）→ 设网格（默认格距与单位取规则 `MeasurementPolicy`，支持方格两交点、六角两格心的两点对齐 `alignGrid`）→ 创建。模组 token 引用 GM 人物库 NPC（校验归属、规则与 NPC 类型并套用 `prototypeToken`）；copy-on-first-use 时为每个预置 token 创建团内实例并改指向新实例，清空玩家所有者，来源失效时退化为保留名称与图片的普通 token。创建/更新地图场景时校验底图与前景素材存在且与声明的图片/视频类型一致。
- **Token 显示与规则钩子**：资源条与状态图标经 `RuleComponent.tokenBars`（可选字段与当前/最大值，支持公开投影状态）与 `RuleComponent.statusEffects`（图标、标签、当前生效项）提供，coc7e 为 HP/MP/SAN 与 6 种状态，dnd5r 为 HP/临时 HP 与 15 种状态；名牌六档显示模式、性情边框、目标标记（默认本机，主动共享使用临时通道 `map:targets`。服务端校验席位、场景及公开棋子，接收端按视野再次过滤，断线或超时清理）。
- **天气与楼层**：绘制顺序为贴图 → 光照 → 天气 → 视野 → 手动迷雾 → 笔记与交互。天气与棋子共用玩家视野蒙版，粒子中心经楼层变换后查询 `suppressWeatherAt`。天气使用按需帧申请，在标签页隐藏或系统减少动态效果时释放。场景 JSON 存有序 `levels`，文档可选 `levelId`，空值为地面。楼层视图统一投影环境对象，服务端按照棋子楼层处理墙体、区域和测量模板覆盖。探索迷雾按场景、用户、楼层隔离，模组实例化保留楼层 ID。
- **战斗自动化能力**：`RuleSystem.metadata.automationLevels` 声明规则可用的 `{id,label,description}`，团设置 `automationLevel` 默认 `off`。规则返回带期限的 `AutomationWindow`，通用层只保存不透明的规则数据、向 GM 和目标投递提示并验证响应者与期限。提交后定时器把默认响应加入相同的团命令队列，重启恢复未结窗口，历史回溯清空活动窗口。命中、豁免、减伤、专注和反应资源均由规则执行，结果走同一状态与历史路径。

- **团内布局**：`selectMapLayoutMode` 在地图场景下切到 `map-sidebar`（桌面与手机横屏：地图占主区，聊天/掷骰/回合追踪在侧栏）或 `map-compact`（手机竖屏：地图铺满，聊天收进可折叠底部面板）；`MapStage` 以 `--map-stage-inset` 让画布避开侧栏。主题插槽 `PlayLayoutCtx.view.mapMode?` / `GmConsoleLayoutCtx.view.mapMode?` 为可选新增字段，旧主题不受影响。演绎发言在地图底部以浮动对话框显示（深色孤岛）；立绘默认隐藏，团设置 `showMapPortraits` 打开。统一工具栏 `MapToolbar`（桌面竖条 / 移动底部抽屉，按权限与 `capabilities` 过滤工具与面板）。回合追踪按 `characterId`（规则给出 `tokenId` 时优先）关联 token：当前行动者高亮，点击参战者平移到其 token。

## 掷骰与鉴定引擎

- 骰点表达式解析、加密随机数生成与判级全部在服务端，结果分配 eventId 广播进聊天区；客户端只提交意图：普通掷骰传表达式，技能鉴定传 `characterId + skillKey + 难度/奖惩骰`，目标值由服务端从库中人物卡查得。
- 公开的实时 `dice:rolled` / `check:resolved` 事件触发客户端舞台上的 3D 骰子动画。客户端使用 `apps/client/public/dice/` 的自包含 glTF 模型与 `orientations/` 四元数表，先翻滚再 slerp 到服务端结果对应朝向；渲染层是覆盖游玩视图/GM 控制台的全屏透明 WebGL 叠层，不套用浮岛卡片或小窗，避免裁切骰子。快照、历史分页与暗骰事件不触发动画。动画层通过主 WS 连接的 `onLiveEvent` 观察实时 `SessionEvent`，不新增第二条连接、不改变在线计数或命令连接，不生成结果，也不把物理模拟结果当作服务端判定。
- 骰式由独立的 DiceScript 解释器进程执行，版本与 SealDice Core 使用的版本相同。Bun 权威服务维护阶段权限、结果可见性和记录。解释器按团与参与者载入变量，运行结果连同细节写入已有骰点活动。解释器通过标准输入输出传递 JSON，并有解析、运行和并发额度。解释器构建见 `bun run build:dicescript`（Go 1.25+）。
- 判级规则（大成功/极难/困难/常规/失败/大失败、奖励惩罚骰取十位、难度阈值）由 CoC 7e 规则模块实现为纯函数（见"规则系统抽象"），类型定义在 `packages/shared` 的 `rules/coc7e/`，用 `bun test` 全覆盖。
- **暗骰**复用秘密情报的定向推送机制：结果事件进事件日志但可见范围 = 仅 GM，断线补发按同一套过滤；玩家响应暗骰鉴定请求时仅收到"已掷出"回执。
- **鉴定请求**：GM 创建请求（目标 PC、`skillKey`、规则专属选项、是否暗骰）→ 定向推送目标玩家 → 玩家确认后服务端校验存在待响应请求再掷骰。待响应请求随快照下发，重连不丢。
- **理智检定**：属于 CoC 7e 的 `rule:action`（`san-check`），GM 发起时附损失表达式 `成功/失败`（如 `1/1d6`），服务端判定后自动掷损失、经统一的状态变更入口扣减团内 SAN，检定结果与状态变更作为两个事件先后广播。幸运花费（`spend-luck`，玩家修正自己最近一次检定）与幸运恢复（`recover-luck`，GM，结团后仍可用）同样走 `rule:action`。
- 阶段权限复用消息裁决逻辑：玩家自主掷骰按"场外发言"规则判允许与否；响应鉴定请求不受阶段限制。

## 角色团内状态

- `session_characters.state_json` 保存「团 × 角色」状态，由规则模块校验并按入团人物卡初始化。CoC 7e 保存 HP、MP、SAN、状态与成长标记。D&D 保存 HP、临时 HP、条件、力竭、死亡豁免、生命骰、法术位和资源。
- 团内状态经通用入口持久化并生成 `state:changed` 事件，按可见性广播和记录。规则模块计算变更与提示，人物卡同步预览也由规则投影数值。D&D 的 `recalculateStateOnSync` 将当前 HP 限制在新上限内，并按「新上限减去已花费次数，最低为 0」更新生命骰、法术位和仍存在的资源。契约魔法转用更高环阶时仍计入已花费次数。新增资源从满额开始，已移除的资源从团内状态移除。
- 可见性：PC 状态事件默认广播全员；团级设置「OB 可见 PC 数值」关闭后改为 `pcPlayers` 作用域（GM + PC 席位玩家），OB 连接收不到 `state:changed`，快照中的 PC 状态也为 null。
- NPC 状态按团内公开配置投影：GM 的 `state:changed` 保留完整状态并附带 `publicState` / `publicStateFields`；存在公开项时非 GM 连接收 `state:public-changed`（`playerOnly`，内容仅为投影）。快照使用同一投影：GM 附带公开视图，玩家与 OB 的 NPC `state` 为投影或 null。公开配置经 `npc:state-visibility` 修改，产生 GM 配置事件与玩家状态事件；玩家投影不进入历史或检查点，公开配置不参与回溯。全量快照包含对请求者可见的全部角色状态。
- **暗骰作用域贯穿状态变更**：暗骰鉴定成功写入的成长标记记入 `hiddenGrowthMarks`，整次 `state:changed` / `state:hint` 仅发 GM；状态视图由规则模块按观察者裁剪（`viewSessionState`），玩家快照与广播都不含暗骰技能名。非暗骰状态变更保持公开。

## 音频同步（GM 控制）

服务端为每个团维护权威音频状态：

```
BgmState = { trackId, playing, volume, mode: off|single|list|shuffle, seekOffsetMs, startedAtMs(服务器时钟), version }
```

- GM 发出指令（播放/暂停/切歌/音量/淡入淡出/seek）→ 服务端更新状态并广播 → 各客户端 Howler 执行。
- `BgmPlayback` 管理播放状态、时间和版本，指令通过行为方法更新它，写库和广播共用一次值快照。
- 中途加入/重连者从快照恢复：播放位置 = `seekOffsetMs + (serverNow - startedAtMs)`，仅 `single` 模式对曲目时长取模，其余模式限制到曲末。
- `audio:bgm` 的 `mode` 指令切换模式并固化当前进度；`next` / `previous` 由服务端从当前模组未删除 BGM 中选取，列表排序为 `createdAt ASC, id ASC`。随机模式由服务端 `RandomSource` 选择且多首时排除当前曲目；没有候选则停止。
- GM `usePlayAudio` 的 Howler `onend` 回报 `ended + expectedVersion`，不依赖声音面板是否打开。服务端拒绝非 GM、陈旧版本、未到曲末与已暂停的回报，已知时长允许 1 秒结束误差；时长未知时信任 GM 播放器的实际结束。`off` 固化停止，`list`/`shuffle` 从头播放所选曲目，事务写库后通过既有事件总线广播。客户端同版本只回报一次，断线恢复可重试；新版本或重连快照停在曲末时补报。GM 离线期间不运行独立切歌调度器。
- `session_audio_state.mode` 替代旧 `loop` 字段；迁移 `0006_bgm_playback_modes` 先按旧值写入 `single`/`off`，再移除旧列，不保留双轨协议。部署前后端须同时更新；已有团的曲目、音量、进度与版本保留。
- 上传音频的 BGM 快照、事件与 SE 事件附带媒体实际 `audioMimeType`，客户端据此设置 Howler `format`（WAV/MP3/OGG/FLAC/M4A）；平台音频使用 MP3 格式提示，实际解码由 HTML5 Audio 按响应处理。内部媒体/平台代理 URL 无扩展名，不能仅依赖 Howler 从 URL 推断格式。
- **SE 音效**为一次性广播（fire-and-forget），不进快照。
- 玩家本地可静音/调本地音量，不影响他人；进团点击作为浏览器音频解锁手势。

### WebRTC 语音与临时信令

- 语音复用 `/api/v1/sessions/:id/ws`，协议在 `packages/shared/src/voice.ts` 定义，客户端/服务端消息均运行时 zod 校验。信封使用 `protocolVersion: 1` 与 `requestId`，但不使用 `ClientCommand`，不分配 `eventId`，不写 outbox、历史、聊天或补发日志。`voice:join` 携带权威 `voice:state.roomId`，避免状态下发与自动重入之间跨开启竞态；不匹配返回 `VOICE_ROOM_CHANGED`。
- `VoiceService` 在单进程内保存当前开启、连接成员与按席位 claim id 索引的授权/静音。归属 GM 在准备中/进行中开启后，GM 断线不关闭；显式关闭、结团和进程重启清除。成员 UUID 每次加入重新签发，连接注册表的所有注销路径同步撤销成员，目标发送前再次核验来源、目标、团、开启与 active 连接。
- `SessionLifecycle` 统一判断状态转换、阶段变更、席位认领、名单、同步、成长确认和命令的状态限制。语音房间是否可用取决于团状态，成员的语音发言权限只取决于授权和静音状态。
- 同一 claim/GM 同时只能有一个媒体连接。准入在同团串行队列中原子完成，GM 保留一个名额，PC/OB 不抢占。`sessions.voice_limit` 仅保存可空单团上限；实例配置 `[voice] maxParticipants` 默认 8，实际取两者较小值。运行时成员、房间 UUID、SDP/ICE 和静音不持久化。
- 服务端先完成普通 WS 快照 hydration，再下发 `voice:state`，之后才接受信令；加入时先更新成员状态再允许后续信令。SDP offer/answer 与 ICE candidate（包括 glare 中双向 candidate）只向同开启的目标成员单播。信令采用独立 5 秒 256 帧突发上限，其他语音控制与无效帧复用普通命令 5 秒 50 帧上限。
- GM 获得完整管理列表，已加入成员获得对等列表，未加入的非 GM 只获得人数与自身可用状态。OB 默认 listen-only，授权与 GM 静音在同一 claim 的重连/主动离开再入间保留；替换、释放、踢出清除。阶段、回溯与撤销通过事件投递后的刷新重算 `canSpeak`，已结束团关闭整个语音开启。
- 浏览器按权威状态在发送端停止/禁用采集与轨道，并在接收端 mute、pause、disable 对应远端轨道。服务端不能约束相互串通的客户端再次转发已经收到的媒体，语音不是对恶意合谋参与者的保密通道。
- `VoiceController` 在本地保存音频偏好并管理采集、麦克风测试及按键说话。采集链读取音轨报告的实际约束，使用 48 kHz AudioWorklet 运行降噪 WASM，并支持噪声门与 Web Audio 压限。默认引擎 DeepFilterNet3 由 `native/deepfilter-wasm` 从上游源码编译为无导入的 SIMD WASM，与 ONNX 模型一起作为自托管资源随客户端发布（`apps/client/src/features/voice/vendor/deepfilternet3/`），主线程后台下载后转交 worklet；在此之前及其失败时由 RNNoise 处理。DeepFilterNet3 运行时 RNNoise 仅分析原始帧，提供人声概率驱动噪声门。深度降噪生效时请求关闭浏览器降噪，增强处理不可用时使用可用的浏览器采集与处理。通话发送与本地测试使用同一套采集处理逻辑，回听仅连接本机音频输出。
- 按键说话由客户端按发言权限及按住状态控制发送轨道。松开按键、窗口失焦或页面隐藏时，发送轨道静音，麦克风采集保持就绪。用户关闭麦克风、离开语音或失去发言权限时，客户端释放采集资源。
- WebRTC 优先协商单声道 Opus。浏览器支持时，RTP 发送端设置 32 kbps 码率上限。DTX（不连续传输）与带内 FEC（前向纠错）取决于浏览器能力和协商结果。
- ICE 配置默认空，浏览器可直接尝试 host candidate。`[voice] stunUrls` / `turnUrls`（本地 `config/cogm.toml`，容器 `config/cogm.docker.toml`，systemd `config/cogm.systemd.toml`）配置地址数组；`turnUrls` 与 `VOICE_TURN_REST_SECRET` 环境变量成对配置独立 TURN，服务端按 `turnTtlSeconds`（默认 600）生成 coturn REST 用户名与 HMAC-SHA1 临时凭据，仅向已加入成员下发。长期 REST secret 仅存在服务端环境，不下发前端。
- 语音弱网、WS-only 中断与切网的隔离 Chromium 复验方法、实测证据和边界见 [WebRTC 语音弱网与切网验证](voice-network-testing.md)。

### 语音诊断与隐私

- 语音诊断只由客户端记录。`VoiceController` 在明确同意且已加入语音时启用采集，每 5 秒用浏览器的 `RTCPeerConnection.getStats()` 对各 peer 采样。指标取 RTP 累计值差分、当前选中候选对的类型与协议，并复用 `VoiceActivityMonitor` 的远端 RMS。状态事件采用预定义值，WS 关闭只记录数字代码。SDP、ICE 地址、音频内容、账号和设备标识不进入日志。
- 记录与导出均在浏览器内完成。当前团的日志保存在标签页 `sessionStorage`，最多保留 240 条样本和 128 条事件，到达上限时淘汰最早的记录。存储不可用时使用页面内存。同团 WS 重连换发成员 ID 后仍使用原日志，采样基线重新建立。刷新同一标签页会恢复日志供导出，采集开关回到关闭状态。切换到另一团会清除前一团的日志。
- 下载由语音面板生成 JSON 文件 `cogm-voice-diagnostics.json`。诊断没有 HTTP 或 WS 消息、服务端同意登记或 GM 后台导出。
- 已发布迁移 `0009_flashy_bloodscream` 与 `voice_diagnostic_reports` 表原样保留。Drizzle 继续导出历史表定义，以避免后续生成迁移时把该表识别为待删除。运行时不读写该表，旧记录无应用访问入口。

### 曲目来源与平台接口

- `OfficialMusicService` 按平台选择适配器。适配器解析引用并实现平台 API 和音频主机策略，`MusicHttpClient` 统一执行超时、重定向、Range 和流大小限制。
- `tracks.source` 为 `upload | netease | qq`。上传曲目引用 `audio_asset_id`；平台曲目的该字段为 NULL，并保存 `external_id`、`artists_json`、`album`、`source_url`。临时 CDN URL、vkey、Cookie 与账号凭据不入库。`template_tracks` 和模板 JSON 快照保存同一来源信息，实例化生成新曲目行。
- 搜索：`GET /api/v1/gm/music/search?provider=netease|qq&query=<关键词>&limit=1..20`，返回 `{ items: MusicTrackDto[] }`。搜索结果的 `availability` 为 `unknown`，不把关键词命中当作可播保证。
- 解析：`POST /api/v1/gm/music/resolve`，body 为 `{ provider, reference }`；`reference` 只接受平台歌曲 ID 或严格白名单的官方歌曲页。服务端读取官方元数据并实际读取首字节，成功后返回 `availability=available`。
- 添加：沿用 `POST /api/v1/gm/modules/:id/tracks`。上传 body 保持 `{ source?: "upload", name, audioAssetId, type, duration }`；平台 body 为 `{ source: "netease" | "qq", reference, type, name? }`，名称、艺术家、专辑、时长和 canonical `sourceUrl` 以服务端解析结果为准，显式 `name` 可覆盖曲名。添加前同样验证真实音频首字节。
- 歌单解析：`POST /api/v1/gm/music/playlists/resolve`，body 为 `{ provider, reference, offset?, limit? }`，`offset` 默认 0，`limit` 默认且最大 50；仅接受数字歌单 ID 或严格白名单的官方歌单页。返回 `MusicPlaylistDto { provider, playlistId, name, coverUrl, description, creator, sourceUrl, totalCount, items, nextOffset }`，`totalCount` 与 `nextOffset` 可空，曲目可播性一律为 `unknown`，不请求逐首音频流。空歌单、不可公开访问/不存在歌单和非法引用分别返回 `MUSIC_PLAYLIST_EMPTY`、`MUSIC_PLAYLIST_NOT_FOUND`、`MUSIC_PLAYLIST_REFERENCE_INVALID`。
- 网易云歌单通过官方 `v6/playlist/detail` 的完整 `trackIds` 与每页 `song/detail` 分块获取，按 ID 列表重排；QQ 音乐通过官方 `CgiGetDiss` 的 `song_begin/song_num` 分块获取。客户端可按 `nextOffset` 串行连续加载并跨页保留选择；整份导入必须加载至 `nextOffset=null` 且选择全部，部分导入只能包含当前已加载并勾选的歌曲且须明确标示范围，不能只导入第一页却宣称完整。客户端先在所选歌曲内按官方歌曲 ID 去重，再按模组内 `provider + externalId` 去重，最后逐首调用现有 `POST /api/v1/gm/modules/:id/tracks`，以获得真实进度与部分失败；没有歌单持久化实体、持续同步或批量长事务，数据库结构不变。
- 曲库列表：`GET /api/v1/gm/modules/:id/tracks`（单个模组）与 `GET /api/v1/gm/modules/tracks`（当前 GM 所有未删除模组的曲目，游标分页，项为 `GmTrackLibraryItemDto = TrackDto + moduleName`）。两者都不返回已软删除曲目；`DELETE /api/v1/gm/modules/tracks/:id` 只写 `deleted_at`（已被团引用的历史保持不变），之后该曲目对列表、模组 `trackCount`、单曲查询/修改/重复删除（404）与音频流代理均不可见。
- 媒体下载 `GET /api/v1/media/:id` 支持单段 `Range: bytes=a-b`（含 `a-`、`-n`）：返回 `206` 与 `Content-Range`，越界 `416`，其余写法忽略并返回整文件；所有响应带 `Accept-Ranges: bytes`。浏览器 `<audio>` 跳转到未缓冲位置（GM 试听进度条、BGM 进度同步）依赖这一点。
- 素材链路（地图用）：`MediaPurpose` 含 `map | token | tile`。`map` 上限 200MB（管理员把全站上限调得更高时随之放宽）、允许 png/jpeg/webp/gif/webm/mp4；`token`/`tile` 沿用全站上限且仅允许四种位图；其余用途不变。上限与 MIME 白名单在本地上传、`presign`（声明类型明确且不在白名单时直接拒绝）与 `complete`（魔数嗅探后复核）三处一致生效。位图（`audio` 用途除外）上传后由 sharp 读尺寸（已应用 EXIF 方向）并生成 512px 缩略图、宽高大于 2048px 时的 2048px 预览、宽或高大于 4096px 时的 4096 webp 瓦片（动图只出缩略图），登记进 `media_assets.metadata_json`（`MediaAssetMetadata`）；视频只解析容器头（MP4 `tkhd`、WebM `PixelWidth/Height`，OSS 直传按 Range 读取，不整文件下载）记录尺寸，超过 4096 写入 `warnings`，解析失败仅记 `kind`。派生文件与原图同后端，键为原图 `storageKey` 追加 `.thumb.webp`、`.preview.webp`、`.tile-<col>-<row>.webp`；存储迁移到 OSS 时随原图一起搬运，`MediaFileCleaner` 在彻底清除资产时连同派生文件一并删除（软删除仍保留文件）。读取：`GET /api/v1/media/:id/meta`（`MediaAssetMetadata`）、`GET /api/v1/media/:id?variant=thumb|preview`（无派生时回退原图）、`GET /api/v1/media/:id/tiles/:col/:row`（越界 404），三者与原图共用同一套可见性校验，OSS 模式同样 `302` + `Cache-Control: private, no-store`。失败策略：像素数超过 16384×16384（防解压炸弹）一律以 `IMAGE_DIMENSIONS_EXCEEDED` 拒绝；`map/token/tile` 的位图无法解码或派生文件写入失败则整体失败（不留文件）；其余用途保留原图、不带派生图并记 warn 日志。
- 地图素材可见性（`checkMediaAccess`，`/api/v1/media/:id`、`/meta`、`?variant=`、`/tiles/:col/:row` 共用）：持有效（未释放）claim 的玩家/OB 可读其所在团**当前地图实例**（`sessions.current_session_scene_id` 指向的 `session_scenes`）引用的素材——`map_json` 的底图与前景 `assetId`，实例内**未隐藏、未删除**的 token 与 tile 的 `img`，以及未隐藏的关联 token（`linked`）在自身没有 `img` 时回退展示的人物 `prototypeToken.img`。`hidden` 文档、非当前实例、模组模板（`module_scene_id` 文档）、已删除文档都不授权，避免 GM 可见的内容经可猜 URL 泄漏；note 的 `icon` 是内置图标枚举、不引用素材，note 关联的情报图片仍按情报发放规则授权。GM 通过所有权读取自己上传的素材（本期只有 GM 能在文档里放素材引用，玩家只能改自己 token 的 `x/y/rotation`，也没有协同 GM）。查询经文档表的 `*_session_scene_idx` 先按当前实例收窄，再对 `data_json` 做 `json_extract`，不新增索引。
- `TrackDto` 增加 `source`、`externalId`、`artists`、`album`、`sourceUrl`，`audioAssetId` 对平台曲目为 null。BGM 快照/事件与 SE 事件增加内部 `playbackUrl`：上传曲目为 `/api/v1/media/:assetId`，平台曲目为 `/api/v1/music/tracks/:trackId/stream`。客户端不接触临时官方直链。
- 平台流接口仅允许曲目所属模组的 GM 或在该模组团内持有效席位的玩家/OB 读取，其他 GM 的资源统一 404。接口接受单个 `Range: bytes=start-end`（也支持开放尾部/后缀范围），转发官方 200/206、Content-Length、Content-Range 与 Accept-Ranges；多重 Range 返回 416。
- 代理只从代码内官方端点构造目标：网易云 `music.163.com` 与 `*.music.126.net`，QQ 音乐 `*.stream.qqmusic.qq.com` / `aqqmusic.tc.qq.com`。每次重定向重新校验 hostname，禁止凭据、端口、非 HTTPS 与非白名单目标；官方返回的 HTTP CDN 地址仅升级 HTTPS 后读取。没有任意 URL 代理入口。
- 请求/流空闲超时 10 秒，最多 5 次目标校验（含初始地址），音频上限 64 MiB，Content-Length、Content-Range 总大小与实际流字节均受限，Content-Type 必须为 `audio/*`。QQ 匿名 vkey 返回合法响应但空 `purl` 时，最多重试 3 次且每次使用新的匿名 guid；仍为空、上游 401/403/404/451、网易云 404 跳转映射为 `MUSIC_UNAVAILABLE`；超时、上游故障、非法响应与超限分别返回稳定错误，不假播放。
- 官方公开接口本身没有稳定性或永久版权保证；搜索、添加与每次播放都可能遇到平台变更。默认确定性测试使用受控 Provider，真实只读网络测试独立为 `bun run --cwd apps/server test:music:network`，不使用任何生产凭据。

## 情报发放

- 情报条目存于模组（标题、正文、可选图片），发放记录存于团：`{ handoutId, sessionId, visibility: 'all' | pcIds[] , grantedAt }`。
- GM 发放/追加对象 → 服务端写入发放记录 → 公开情报走 topic 广播、秘密情报走定向推送 → 玩家端弹出展示并计入情报面板。
- 可见性判定只在服务端：REST 拉取情报列表与 WS 推送/补发共用同一套过滤逻辑。
- 已读状态存于 `handout_reads`（`grantId × playerId` 唯一）：玩家发送 `handout:read` 命令后落库，快照与 REST 返回的 `GrantedHandoutDto` 携带 `read` 字段；自动弹窗只显示未读条目，重连/重进不再重复提示。
- GM 端的发放回执：快照仅对 GM 下发 `handoutGrants`（每笔发放的接收人、当前认领与已读状态，公开发放附受众与已读人数）；`handout:grant` / `handout:append` / `handout:read` 提交后通过定向消息 `handout:grants` 向 GM 推送最新回执，玩家连接不接收该字段。
- 团名与人卡可见性：`sessions.name`（可空，界面回退模组名）与 `sessions.share_pc_sheets` / `sessions.ob_see_pc_state`（默认开启）。GM 通过 `session:settings` 命令切换可见性并广播 `session:settings-changed`，客户端收到后重新拉取全量快照，使已连接的玩家立即按新规则生效。

## 历史时间线与回溯

历史回看、GM 审计与回溯共用持久化时间线，不依赖内存 ring buffer，也不把 `session_outbox` 改造成永久事件溯源——outbox 只保持「数据库已提交但尚未广播」的投递语义。

- `session_history_events`：时间线活动事件，保存 `eventId`、`type`、`payload`、`visibility`、`playerVisible`、`anchorable`、`occurredAt`，`(sessionId, eventId)` 唯一；`archived_at` / `archived_by_rewind_id` 标记被回溯移出活动时间线的条目。
- `session_runtime_checkpoints`：`(sessionId, eventId)` → 可回溯运行态 JSON（阶段、当前场景、人物表情与团内状态、鉴定请求、规则运行态、情报发放及接收者/已读）。建团时写入 `eventId = 0` 的基线检查点。
- `session_rewinds`：回溯/撤销操作记录，含 `action`、锚点与锚点时间、回溯前水位 `headEventIdBefore`、本次产生的 `rewindEventId`、撤销目标 `targetRewindId`、`reason`、归档计数与 `undoneAt`。
- `session_messages` 增加 `archived_at` / `archived_by_rewind_id`；已驳回/已丢弃发言不进入时间线，只由 GM 审计查询读取。

写入时机：

- 事件总线在分配 `eventId` 后、事务提交前写历史行。常规条目包括掷骰与鉴定、状态变更、规则运行态变更（`rule:state-changed`）、阶段和场景变化、表情、情报和回溯。`state:changed` 仅进入 GM 历史，`session:rewound` 不可作锚点。
- 影响运行态的事件在事务内写检查点，包括未进入常规时间线的 `check:requested`。不产生事件但改变运行态的命令（如 `handout:read`）覆盖当前水位的检查点。
- 不做事后回填；历史功能上线前的旧开发数据不保证可读。

回溯与撤销：

- 仅 GM。`history:preview-rewind` 返回预览（将被撤销的条目与状态变化），`history:rewind` 在二次确认后执行；锚点必须是当前活动时间线中的条目。
- 以锚点之前最近的检查点恢复运行态，包括团阶段、角色团内状态、场景指针、人物表情、鉴定请求、规则运行态与情报发放/接收者/已读。锚点条目及其之后的时间线内容被标记归档，已呈现消息一并移出活动时间线。
- 不恢复 BGM/SE、舞台布局与缩放、席位认领、踢人/黑名单/在线状态、团可见性设置与团内 NPC 编组。
- `RuleSystem.reconcileRuleState` 按当前团内名单修正规则运行态。NPC 移出时同步写入名单与规则运行态，然后发送 `session:refresh`。回溯与撤销按当前名单修正检查点中的规则运行态，避免已移出的 NPC 回到先攻顺序。
- 整个待呈现队列清空并通知作者；这些消息不进入时间线。
- 回溯与撤销均产出公共事件 `session:rewound`（payload 含 `action`、`rewindId`、`anchorEventId`、`anchorOccurredAt` 与归档计数；GM 填写的 `reason` 只写入 `session_rewinds` 供归档查看，不下发玩家），同时清空该团内存 ring buffer，并向所有连接发送 `session:refresh` 强制重建快照；`eventId` 继续单调递增，不回收。
- `history:undo-rewind` 仅在团结束前可用，按 LIFO 撤销最近一次回溯；恢复旧时间线与运行态，并把回溯后新产生的已呈现内容移入归档。撤销同样产出 `session:rewound`（`action = "undo"`）。
- 在线玩家直接收到 `session:rewound` 事件与系统提示；离线玩家重连时，快照携带最近一次回溯提示 `lastRewind`。已结团只读，拒绝回溯与撤销。

命令：`history:page` 对所有查看者开放（结团后只读可用）；`history:preview-rewind` / `history:rewind` / `history:undo-rewind` 仅 GM 且团未结束；`history:archive` / `history:archive-items` / `history:audit` 仅 GM，结团后仍可只读查询。`history:archive` 返回回溯/撤销分组，`history:archive-items` 分页返回某次操作移出的条目，`history:audit` 分页返回已驳回/已丢弃发言。

## 账号、所有权与在线

- 统一账号表 `users`：`username_normalized` 全局唯一、`password_hash`、`role`（`admin` / `gm` / `pl`，创建后不可变）、`disabled_at`、`deleted_at`。玩家账号可记录创建归属 `created_under_gm_id` 与来源 `creation_source`，角色与创建归属均不可通过账号管理接口修改。角色之间无能力继承。
- 统一会话表 `user_sessions`：只存 token 哈希；登录成功撤销该账号全部旧会话并签发新 HttpOnly Cookie `cogm_session`。同浏览器多标签页共享 Cookie；新浏览器登录会顶替并断开旧连接。密码修改保留当前会话、撤销其他会话；admin 重置密码和禁用账号撤销全部会话。
- 无公开注册。管理员可创建账号，GM 可在玩家账号页创建及查看归属自己的 PL。未登录玩家可凭有效人物提交链接注册 PL，注册事务同时写入归属主持人和首个登录会话。首个 admin 由 `bun run setup:admin` 引导。至少保留一个可用 admin。软删除后用户名继续占用，可恢复。
- 匿名 OB：保留 `anonymous_players` 与 `player_tokens`，指纹签发 30 天 HttpOnly `player_token`；只能认领 OB。PC 席位必须由 `pl` 账号持有。
- 服务端 actor 为判别联合：`{ type: 'user', userId, role } | { type: 'anonymous', anonymousPlayerId }`。
- **所有权**：模组、团、人物、模板、媒体均带 `owner_id`。GM 列表/详情只查自己的资源；他人资源与不存在资源都返回 404。admin 不进入任何 GM/PL 内容路径。PC 人物归 PL（GM 预建后分配时转移所有者），NPC 始终归 GM。
- **软删除**：所有业务表带 `deleted_at`，运行时仓储不执行物理 `DELETE`；外键不使用运行时物理级联。已删除资源停止新引用，但旧团仍可读取当前已引用内容。每个所有者有隔离回收站与恢复接口；admin 回收站只含账号。实际媒体文件保留。
- 在线列表来自 WS 连接注册表（连接 ↔ 团 ↔ 席位持有者）。账号被顶替或禁用时按 userId 关闭全部连接。
- 踢出 = 团内禁入：`player:kick` 写入 `session_kicks`（按 `sessionId × 持有者`，`lifted_at` 为空即生效）并关闭该席位在本团的连接；生效期间认领返回 `SESSION_KICKED`（403），WS 握手直接下发 `session:kicked` 后以 4000 关闭。禁入只作用于该团。
- 拉黑 = 指纹写入黑名单表（含过期时间，NULL 为永久），HTTP 与 WS 握手均校验；无 Origin/Referer 的非浏览器客户端按现有来源策略处理。已通过账号会话鉴权的请求优先于指纹黑名单。
- 所有写接口（`/api/v1/{gm,pl,admin}/*` 的 POST/PATCH/PUT/DELETE）校验 Origin/Referer；GET 不受影响。
- 个人偏好：`user_preferences` 以 `user_id` 为主键存放账号级偏好（当前仅 `color_scheme`），`/api/v1/me/preferences` 只服务登录账号本人，匿名 OB 的偏好只存浏览器。

## 人物版本、提交与团内快照

- `characters` 保存当前姓名、背景、`sheet_json`、`owner_id`、`kind`、`rule_id`、`sheet_version`、`profile_version`、`version` 与来源字段；`character_versions` 保存追加式完整快照。
- 客户端规则组件声明背景来自人物卡时（CoC 7e：`backgroundSource=sheet`），顶层 `background` 是保存时由规则卡派生的展示摘要；服务端仍按请求字段独立存储，不反向推导，客户端不得为该规则提供第二套背景编辑入口。
- 审核记录绑定 `sheet_version`；规则数值/技能/终生字段变化提升 `sheet_version` 并使旧审核过期，资料/立绘变化只提升 `profile_version`。
- 提交链接 `character_invites`：目标为模组或团，token 哈希存储，默认 7 天，可撤销；PL 注册或登录后提交新建人物或已有同规则人物，生成 `character_reviews`。审核通过后建立模组关联或将人物纳入团内 PC 列表。进入未结团时，服务端优先按提交者与当前审核版本匹配唯一可用角色，客户端沿用既有席位认领接口自动进团。
- 链接可带规则专属的车卡生成方式 `creation_options_json`（NULL 为手填）。`character_creation_rolls` 以 `(invite_id, user_id)` 唯一：`POST /api/v1/pl/invites/:token/creation-roll` 首次调用时由服务端掷骰并保存，重复调用返回同一结果；`POST .../creation-roll/choice` 仅在未选定时写入 `chosen_index`（只有一套可选时掷骰即自动选定）。设定了生成方式的链接，新建人物提交前必须已选定，否则返回 `CREATION_ROLL_REQUIRED`；提交已有人物不受此限制。提交后人物卡仍可修改（如年龄调整），审核列表附带提交者在该链接的掷骰记录与提交版本卡面，由客户端规则组件比对差异，服务端不强制一致。
- `session_characters` 保存入团快照（姓名、背景、`sheet_json`、`base_sheet_version`、`base_profile_version`），检定与状态初始化读取团内快照。主卡变化不会自动同步。GM 通过差异预览与显式同步更新所选字段，规则模块在同步规则卡时按新卡调整团内状态上限。
- GM 修改规则声明的终生字段、结团成长确认都写入追加式 `character_audits` / `character_growth_entries`；成长确认对主卡技能做增量累加，历史团保持旧快照。
- 并发更新携带 `expectedVersion`；同字段冲突返回 409 与最新版本，增量成长可累计，禁止整卡静默覆盖。

## 模板

- `templates` 是独立模组快照，含当前内容（`template_scenes` / `template_tracks` / `template_handouts` / 设置 / `template_characters`）与 `current_version`；`template_versions` 保存显式另存后的不可变 JSON 快照。
- 直接编辑只改当前内容；实例化默认当前内容，也可指定历史版本。新建模组/团记录 `source_template_id` 与 `source_template_version`。
- 实例化为源模组创建全新的场景/曲目/情报行与新的 NPC 人物行，媒体资产可复用同一存储但逻辑引用互不影响；NPC 副本记录模板来源。
- “快速开团”在一个事务内创建模组 + 等待开始的团，允许暂无 PC；失败整体回滚。

## 前端路由（TanStack Router）

| 路径                     | 视图                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `/`                      | 入口：输入/选择团号或链接；已登录按角色进入对应工作台                                |
| `/login`                 | 统一登录（admin / gm / pl），成功后按角色跳转                                        |
| `/admin`                 | admin 控制台：账号、主题包、内容包、实例设置                                         |
| `/credits`               | 公开授权与署名页：项目内置 SRD 署名与已安装内容包的授权署名                          |
| `/pl`                    | PL 工作台：我的人物、参与的团、提交记录、回收站、账号设置                            |
| `/submit/$token`         | 玩家注册或登录后建卡或选择已有角色，可返回个人工作台                                 |
| `/join/$sessionId`       | 玩家进团：自动进入已确定的角色，其他玩家选择角色或观战，未登录玩家先登录              |
| `/play/$sessionId`       | 玩家沉浸视图                                                                         |
| `/gm`                    | GM 后台：模组/人物/团/模板/审核待办/回收站                                           |
| `/gm/player-accounts`    | GM 创建玩家账号，查看归属自己的账号与注册来源                                         |
| `/gm/session/$sessionId` | GM 控制台：控场、切场景/立绘/音乐、发放情报、演绎队列放行、历史与回溯、在线管理      |

选 TanStack Router 而非 React Router：路由参数与 search params 全类型安全，`$sessionId` 这类参数不会出现手写字符串取参的运行时错误，与 Eden Treaty / Drizzle / zod 的端到端类型安全路线一致。路由树按角色挂守卫：`/admin/*` 仅 admin，`/gm/*` 仅 gm，`/pl/*` 仅 pl；未登录访问重定向到 `/login`，已登录但角色不符时重定向到当前角色自己的工作台，不继承其他角色权限。

## Excel 人物卡导入

GM 后台与 PL 工作台上传 `.xlsx` → 服务端 SheetJS 解析 → 按 `packages/shared` 的人物卡 zod schema 校验映射 → 返回预览确认 → 入库。解析器由 `RuleSystem` 按 `ruleId` 提供，未来适配其他规则时新增实现即可。上传与暂存记录带所有者；暂存记录软删除，不物理清理。

## 渲染与部署

- 舞台场景用 DOM + CSS 实现（绝对定位立绘 + transition 切换表情/转场）；地图场景用 PixiJS v8（WebGL，见「战斗地图」），引擎代码按需懒加载，不进首屏包。需要更复杂的舞台动画时再加 GSAP。
- 生产部署：`vite build` 产物由 Elysia 静态托管，单 Bun 进程提供 HTTP + WS，支持基于 `oven/bun` 的 Docker 部署或直接由 `systemd`（`deploy/systemd/cogm.service`）托管。
- 已安装主题属于运行时数据，位于应用配置的 `[themes] dir`（本地默认 `data/themes`，容器 `/app/data/themes`，systemd 默认 `/opt/cogm/data/themes`），与数据库、上传媒资一并持久化；不进入镜像。内容包资源位于 `[contentPacks] dir`（默认 `data/content-packs`，容器 `/app/data/content-packs`，systemd 默认 `/opt/cogm/data/content-packs`），同样需要持久化。

## 全站配置与对象存储（S3 兼容 OSS）

- **配置持久化与热生效**：SQLite 表 `site_settings` 按分组（`storage` / `voice` / `security`）覆写 `config/cogm.toml` 与环境变量默认值，实例级 `gmThemeId` 沿用 `ui_settings`；Admin 在 `/admin/settings`（`GET/PUT /api/v1/admin/settings`、`POST /api/v1/admin/settings/reset`）修改后立即在内存热生效（含存储模式、上传上限、STUN/TURN、CORS/trustProxy、HTTP 限流与 GM 主题），无需重启。`server.host/port`、`database.url`、`media.dir`、`themes.dir` 等启动期基础设施参数在面板只读展示。
- **敏感密钥保护**：OSS `SecretAccessKey` 与 `turnRestSecret` 经 `SecretBox`（AES-256-GCM）静态加密存库；主密钥优先取环境变量 `COGM_SETTINGS_SECRET`，未配置时首次启动在数据库同目录自动生成 `0600` 权限 `settings.key`。所有读取接口永不回传明文，仅返回配置状态与脱敏尾号。
- **防锁死保护**：更新或重置 `security` 分组前，服务端以新 `trustProxy` / `corsOrigins` 预检当前管理员请求的 Origin/Referer，会拒绝当前来源时返回 `400 ORIGIN_LOCKOUT`。
- **S3 兼容直传与魔数校验**：开启 OSS（`mode = "s3"`）后，媒体上传由客户端调用 `POST /api/v1/media/presign` 取得临时 PUT 预签名 URL（支持独立公网 `publicUploadEndpoint`），浏览器直传 OSS 后调用 `POST /api/v1/media/complete`；服务端通过 `HEAD` 校验对象存在与大小一致，并仅用 `Range` 抽读头部（及 M4A 尾部 `moov`）做字节魔数检验，非法即删对象拒绝落库。过期未提交票据记录在 `pending_media_uploads`，由 `StartupService` 定期清理。
- **指定域名下载与权限隔离**：媒体读取继续统一经 `GET /api/v1/media/:id` 完成团成员、当前场景与秘密情报可见性校验；通过后对 `storage_provider = "s3"` 资产返回 `302 Found`（`Cache-Control: private, no-store`）重定向至指定下载域名（支持「公有读 / CDN 自定义域名」与「私有桶 S3 短时预签名」两种模式）。
- **主题包与骰子资产托管与混合迁移**：`.cogmtheme` 仍由服务端解压校验路径白名单与 `bundleHash`，OSS 模式下批量上传至 `<keyPrefix>/themes/<id>/<version>/` 并将元数据写入 `installed_themes`；公有读模式在 `GET /api/v1/themes/:id/manifest` 附带 `assetBaseUrl` 直连自定义域名，私有桶模式保持 `/api/v1/themes/:id/versions/:version/*` 逐文件 `302` 签名跳转。内置 3D 骰子资产（`*.gltf`、`orientations/*.json`、`previews/*.webp`）支持通过同一迁移任务上传至 `<keyPrefix>/dice/`；迁移完成后 `/api/v1/public/runtime-config` 下发 `diceAssetBaseUrl`（公有读直连自定义域名，私有桶经 `/api/v1/dice/*` 302 签名跳转，失败时回退本地 `/dice/`）。历史本地资产与 OSS 资产按各自 `storage_provider` 混合共存，Admin 面板提供端到端连通性 + 浏览器直传 CORS 自检及「本地资产、主题与 3D 骰子一键迁移到 OSS」后台任务（不删本地源文件）。
