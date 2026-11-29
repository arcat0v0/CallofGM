# P5 `dnd5r` 补全到 FVTT 系统档实施计划（2026-11-28）

设计：`docs/superpowers/specs/2026-11-24-p5-p8-dnd-and-extras-design.md`（P5 节）。分支：`feat/p5-dnd5r`（从合并 P4 后的 main 切出）。每个任务完成即提交。

1. **条目 schema**：`packages/shared/src/rules/dnd5r/content.ts` 按 FVTT dnd5e v4 扩为 class/subclass/species/background/feat/spell/weapon/equipment/consumable/tool/loot/container/monster；activities（attack/damage/heal/save/check/utility/summon）含消耗、目标、范围、持续；effects（changes 六种 mode、duration、来源、专注关联、状态图标）；单测。
2. **导入器**：FVTT dnd5e compendium JSON 与 5e-bits `src/2024` JSON 导入器（注册到 `ContentImporter`）；生成仓库内 `dnd5r-srd` 内容包（SRD 5.2.1，CC-BY-4.0 署名）的脚本与产物；覆盖率报告。
3. **常量迁移**：`catalog.ts`、`spell-data.ts`、`creature-data.ts`、`reference-data.ts` 迁入内容包；人物卡 catalog id → `packId/entryId` 迁移映射（含回填与旧卡兼容）；删除编译期常量。
4. **effects 派生**：派生计算按序应用 Active Effects；持续时间按回合/轮/秒自动到期（接回合追踪）；15 种状态 + 力竭为 effects 与图标；单测。
5. **activities 执行器**：卡片按钮——攻击（对地图选中目标显示命中供裁定）、伤害、豁免（每目标生成豁免请求，自掷或 GM 代掷）、检定；模板放置 → 选中目标 → 豁免/伤害一条流程。
6. **应用伤害与资源**：按抗性/免疫/易伤/临时 HP 结算（一半/加倍/治疗）；法术位（升环选择）、职业资源、弹药、物品次数自动扣除；短休/长休自动回复。
7. **专注**：专注法术建立专注效果；受伤自动提示专注检定（DC = max(10, 伤害/2)，上限 30）；失败移除关联效果；单测。
8. **兼职**：多职业等级、施法者等级合并法术位表、先决条件、HP 骰按职业；单测。
9. **引导式建卡与升级**：从内容包选择职业/种族/背景/专长/法术；每级职业特性、子职、属性提升/专长、新法术与准备法术；桌面 + 移动；可回溯。
10. **收尾**：文档（architecture、product、CHANGELOG、`/credits` 署名）、全量测试与构建；端到端巡检：建卡 → 入团 → 地图 → 施法模板 → 豁免 → 应用伤害 → 专注 → 休息 → 升级（兼职），桌面与手机截图。
