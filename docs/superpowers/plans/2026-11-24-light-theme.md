# P0 浅色模式实施计划（2026-11-24）

设计：`docs/superpowers/specs/2026-11-24-light-theme-design.md`。分支：`feat/p0-light-theme`。每个任务完成即提交。

## 任务

1. **浅色 token 与孤岛**
   - `theme.css`：在 `@theme` 后新增 `:root[data-scheme="light"]` 块（md 角色、dossier、新增 `dossier-gold-ink`）与 `[data-scheme-island="dark"]` 块（深色角色值）。
   - `globals.css`：加 `@custom-variant dark`。
   - 验证：`bun run build` 通过；手动设 `data-scheme=light` 截图大厅。

2. **硬编码颜色迁移**
   - paper-sheet、system-message-card、check-card、gm-panel-fields、state-editor、gm-styles 中的字面量迁为 theme.css token。
   - 舞台根节点、阶段横幅、GM 浮动卡加 `data-scheme-island="dark"`。
   - sonner 读取解析后的明暗。
   - 验证：上述文件 grep 无 `#xxxxxx` / `rgba(` 字面量；深色截图与改动前一致。

3. **偏好 schema 与服务端**
   - `packages/shared`：`ColorSchemePreference`、`UserPreferencesDto`。
   - 服务端：`user_preferences` 表 + Drizzle migration；`GET/PUT /api/v1/me/preferences`；测试覆盖未登录拒绝、默认值、更新。

4. **客户端解析与首帧**
   - `index.html` 首帧内联脚本；`color-scheme` store（偏好、系统监听、主题锁定、解析结果）；写 `data-scheme`、`color-scheme`、`theme-color` meta。
   - 登录后拉取并回写服务端偏好。
   - 单测覆盖解析优先级。

5. **主题插件双配色**
   - `ThemeManifest.tokens` 支持扁平或 `{light,dark}`；`ThemeSummaryDto.colorSchemes`。
   - `theme-dom` 改为注入 `<style>`；锁定逻辑接入 store。
   - 更新 `docs/theme-system.md`、`theme-dom.test.ts`。

6. **切换入口**
   - GM / PL / 管理员外壳用户菜单与团内设置加三段式控件（复用现有组件），i18n 文案进 `zh-CN.ts`。
   - 主题锁定时禁用并提示。

7. **巡检与收尾**
   - 浅深 × 桌面/手机截图巡检全部主要页面，修复残留深色或对比度问题。
   - 更新 `docs/product.md`（明暗模式）、`docs/architecture.md`（孤岛机制）、CHANGELOG。
   - `bun test`、类型检查、lint 全绿。
