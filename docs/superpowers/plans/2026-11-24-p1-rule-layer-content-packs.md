# P1 规则层重构、回合策略与内容包实施计划（2026-11-24）

设计：`docs/superpowers/specs/2026-11-24-p1-rule-layer-content-packs-design.md`。分支：`feat/p1-rule-layer`（从合并 P0 后的 main 切出）。每个任务完成即提交。

1. **SAN / 幸运改走 rule:action**：coc7e 规则实现三个 action；删除三个命令类型与对应 handler；新增 `rule:event` 事件与客户端 `formatRuleEvent`；旧 `luck:recovered` legacy 渲染；测试迁移。
2. **检定选项收敛**：Perform/CreateCheckRequest 去掉顶层难度与奖惩骰；`check_requests` 迁移回填 `options_json` 并删列；`CheckRequestDto` 同步；客户端 CoC 检定面板改写 options；旧检定事件兼容渲染。
3. **状态编辑收敛**：`EditCharacterStateCommand` → `{ characterId, edit }`；各规则 `applyGmStateEdit` 自行校验；客户端两个规则的 stateEditor 适配。
4. **成长与能力门控**：服务端 growth 路由与生命周期按 `SkillGrowthCapability` 门控；客户端 `capabilities.growth` / `capabilities.sanity`；i18n 中 CoC 文案迁入 `coc7e.*`；移除 `FALLBACK_RULE_ID`，未知规则占位。
5. **回合追踪接口**：shared `TurnTrackerView`；`RuleSystem.viewTurnTracker`；通用 `TurnTrackerPanel`（桌面侧栏 + 移动端入口）与 `RuleComponent.turnTrackerControls`。
6. **dnd5r 遭遇迁移**：迁到新接口，补同值排序、延迟、增删参战者、GM 隐藏参战者；测试。
7. **coc7e DEX 遭遇**：DEX 降序、就绪火器 DEX+50、轮次推进、增删；控制组件；测试。
8. **内容包 shared 与存储**：manifest/entry schema；`RuleSystem.contentEntrySchemas`；三张表 + FTS5 迁移；安装（整包校验）、启停、删除、资源文件存取；测试。
9. **内容包 API 与导入器框架**：管理员与用户 API；`ContentImporter` 注册表与原生 `.cogmpack` 导入器；语言覆盖合并；`/api/v1/content/attributions`。
10. **内容包 UI**：管理后台内容包页；通用资料库浏览组件（桌面 + 移动）；`RuleComponent.contentEntryView` 默认实现（JSON 字段表）；`/credits` 页。
11. **收尾**：更新 `docs/architecture.md`（规则抽象新增点、rule:event、回合追踪、内容包）、`docs/product.md`、CHANGELOG；旧库副本迁移验证；测试、类型检查、lint、构建全绿。
