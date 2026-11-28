# P4 墙体、光照、视野、探索迷雾、区域与环境音实施计划（2026-11-28）

设计：`docs/superpowers/specs/2026-11-24-p4-walls-lighting-vision-design.md`。分支：`feat/p4-walls-lighting`（从合并 P3 后的 main 切出）。每个任务完成即提交。

1. **shared 几何**：`packages/shared/src/map/geometry/`——四叉树索引、clockwise-sweep 可见多边形（sight/light/sound，limited 透一层、proximity 距离、单向墙、门状态）、`testMovement` 碰撞、区域形状（rect/ellipse/polygon）进入判定；对照用例单测（交叉、共线、门开关、limited、proximity）。
2. **文档集合与迁移**：`walls`、`lights`、`regions`、`ambientSounds` 四个集合表与 zod schema；`MapConfig` 新增 `tokenVision`、`fogExploration`、`globalLight`、`darkness`、`fogColors`；token 新增 `sight` 与 `detectionModes`；模组模板与 copy-on-first-use 覆盖新集合；不纳入历史回滚（门开关除外）。
3. **规则感知类型**：各规则 `senses.ts`（coc7e 基础视觉；dnd5r darkvision/blindsight/tremorsense/truesight；daggerheart 按 SRD 能力）；`RuleSystem` 暴露感知定义；通用层只执行定义；单测。
4. **服务端权威**：玩家 `token:move` 穿墙校验（GM 跳过）；`door:toggle`（未上锁门玩家可开关）；秘密门对玩家过滤；门开关进入事件日志并随回滚；测试。
5. **探索迷雾存储**：按用户 × 场景实例的探索位图（压缩 PNG/RLE）上传接口（节流 ≥10 秒）、读取、GM 重置；不回滚；测试。
6. **渲染：视野与迷雾**：MapEngine 视野层（拥有 token 视野并集、GM 任意 token 视角 / 全知）、探索迷雾层、屋顶按视野淡出；按需渲染调度接入；画质分档（高/中/低，移动端默认中）。
7. **渲染：光照**：光源受墙裁剪多边形纹理、bright/dim 渐变、颜色混合、8 种动画着色器、黑暗源、场景 darkness 与全局光照阈值；画质分档降级。
8. **编辑工具**：墙体工具（连续绘制、吸附网格顶点与已有端点、类型快捷切换、门/秘密门、批量改类型；移动端点按端点 + 底部抽屉）；门控件图标（玩家点按开关）；光源、环境音放置与半径拖拽、属性面板。
9. **区域与触发器**：区域多边形绘制；行为编辑器（困难地形倍率接入标尺移动消耗；触发：进入/离开/回合开始/结束 → 规则动作（`RuleComponent.regionActions`）/伤害/状态/传送/切换场景/显示笔记）；服务端在提交移动后判定并执行、写历史；测试。
10. **环境音**：听者位置（拥有 token / GM 视角中心）距离衰减、sound 墙遮挡；接入现有 BGM/SE 音量控制与混音；darkness 区间。
11. **收尾**：更新 `docs/architecture.md`（几何、可见性分级、探索迷雾存储）、`docs/product.md`、CHANGELOG；全量测试、类型检查、构建；性能抽查（100 墙段 + 20 光源 + 30 视野 token，桌面 60fps、中端手机中档 ≥30fps）；桌面与手机截图巡检。
