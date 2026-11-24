# P0 浅色模式设计（2026-11-24）

上位约束：`2026-11-24-vtt-rules-roadmap-design.md`「明暗模式」。

## 意图

站点支持 浅色 / 深色 / 跟随系统 三档。现行深色保持不变，新增「和纸」浅色：白练底、墨色字、橄榄绿主色。

## 定稿配色（方案 A1）

由 `@material/material-color-utilities` TONAL_SPOT、种子萌黄 `#7BA23F` 生成（与现行深色同引擎，已复核深色值逐一吻合）；中性色相改为白练色相（hue 124.1，neutral chroma 4 / neutral-variant chroma 8）。状态色沿用现行深色同一色盘的浅色档位。

| 角色 | 值 | 角色 | 值 |
|---|---|---|---|
| primary | `#4e6629` | on-primary | `#ffffff` |
| primary-container | `#d0eda1` | on-primary-container | `#374d13` |
| secondary | `#00687b` | secondary-container / on | `#aeecff` / `#001f26` |
| tertiary | `#4e5a9a` | tertiary-container / on | `#dee0ff` / `#051353` |
| error | `#ba1c06` | error-container / on | `#ffdad4` / `#3f0300` |
| warning | `#745b00` | warning-container / on | `#ffe08b` / `#241a00` |
| success | `#256c2c` | success-container / on | `#a9f5a5` / `#002205` |
| surface / bright | `#fbf9f1` | surface-dim | `#dcdad2` |
| container lowest / low | `#ffffff` / `#f5f4eb` | container / high / highest | `#f0eee6` / `#eae8e0` / `#e4e3db` |
| on-surface | `#1b1c17` | on-surface-variant | `#46483c` |
| outline | `#76786b` | outline-variant | `#c6c8b8` |
| inverse-surface / on | `#30312c` / `#f3f1e9` | inverse-primary | `#b4d087` |
| dossier-gold（装饰） | `#a78e4c` | dossier-gold-ink（文字，新增） | `#715c1f` |

`*-fixed` 系列与深色共用（MD3 规定 fixed 角色不随明暗变化）。primary 对白练底 6.1:1，on-primary 对 primary 6.45:1。

预览：claude.ai artifact「CoGM 浅色方案预览」。

## 机制

### Token 切换

- `theme.css` 的 `@theme` 继续定义深色值（默认值，零回归）。
- 同一文件内、`@theme` 之后新增 `:root[data-scheme="light"]` 规则块，只重定义 `--color-md-*` 角色、`--color-dossier-*` 与需要变化的阴影 token；语义别名（accent、surface、field、border…）通过 `var()` 自动跟随，不重复定义。
- 新增 `[data-scheme-island="dark"]` 选择器复用深色角色值，用于「深色孤岛」（见下）。CLAUDE.md 要求 token 只在 theme.css 定义，以上两块均放 theme.css 并按分区注释。
- Tailwind 加 `@custom-variant dark (&:where([data-scheme=dark], [data-scheme=dark] *));`，让 shadcn 组件里残留的 `dark:` 工具类按实际明暗生效。

### 深色孤岛

舞台属于美术层，两种模式下都保持深色：`session-stage`（背景、立绘、对话框、舞台毛玻璃）与 GM 浮动卡（`gmFloatingCard` 使用 stage-glass）根节点加 `data-scheme-island="dark"`，子树内 md 角色回到深色值。地图画布（P2）同样处理。

### 偏好与解析

- 偏好值 `light | dark | system`，默认 `system`。
- 服务端：新增 `user_preferences` 表（`user_id` 主键、`color_scheme`、`updated_at`），`GET/PUT /api/v1/me/preferences`，schema 定义在 `packages/shared`。
- 客户端：偏好缓存于 localStorage；`index.html` 内联一小段脚本在首帧前读缓存 + `prefers-color-scheme` 写 `data-scheme`，避免闪烁；登录后以服务端值为准并回写缓存；`system` 时监听 `matchMedia` 变化。
- 同步更新 `<meta name="theme-color">`（深 `#12140e` / 浅 `#fbf9f1`）与 `root.style.colorScheme`。

### 主题插件

- `ThemeManifest.tokens` 扩展为二选一：旧的扁平 record（视为仅适用于其 `colorScheme`，缺省 dark），或 `{ light?: record, dark?: record }`。
- `colorScheme` 语义：主题声明了哪些配色方案。只支持一种的主题生效时锁定明暗切换（开关禁用并提示「当前主题仅支持深色/浅色」），`data-scheme` 强制为该方案。
- `theme-dom` 不再把 token 写成 `:root` 内联样式（内联会压过明暗规则与孤岛），改为注入一个 `<style>`：`:root[data-scheme=light]{…}`、`:root[data-scheme=dark], [data-scheme-island=dark]{…}`。
- 现有已安装主题视为仅深色；`ThemeSummaryDto` 增加 `colorSchemes: ("light"|"dark")[]`。

### 硬编码颜色清理

- `components/ui/sonner.tsx` 的 `theme="dark"` 改为读取当前解析后的明暗。
- `features/chat/paper-sheet.tsx` 的纸张变量（`--paper*`、`--ink-*`、`--phase-*`）迁为 theme.css 的 `paper-*` token；纸张是实体隐喻，两种模式下取值不变。
- `features/chat/system-message-card.tsx` 阶段横幅（深色电影字卡）改用 token，并加 `data-scheme-island="dark"`。
- `rules/coc7e/check-card.tsx` 的 rgba 字面量迁为 paper token 派生。
- `shadow-[inset_0_1px_0_#ffffff0a]`（gm-panel-fields、state-editor）与 `gmFloatingCard` 的阴影迁为命名阴影 token，浅色下给出对应值。
- 阴影：MD3 浅色海拔与深色同值，现有 `--shadow-*` 保留；`--shadow-dialogue` 的内高光仅在孤岛内使用，不变。

### 切换入口

- GM、PL、管理员三个外壳的用户菜单里加三段式切换（复用现有 segmented/toggle-group 组件）。
- 团内设置面板同一控件。
- 主题锁定时控件禁用并显示原因。

## 非目标

- 不做浅色专属的骰子皮肤、立绘处理或舞台美术调整。
- 不提供「团内强制深色」开关（Q9 已定团内面板跟随）。
- 不修改 MD3 字阶、圆角、动效 token。

## 验证

- 单测：偏好解析（system 跟随、主题锁定优先级）、theme-dom 注入规则、manifest 两种 tokens 形态的 zod 解析。
- 截图巡检：大厅、人物卡页、模组编辑器、团内（舞台 + 聊天 + GM 控制台）、管理后台，浅深各一，桌面与手机宽度；检查无深色残留与对比度。

## 实施记录（与原设计的差异）

实现时按代码实际情况做了以下最小调整，设计意图不变：

- **孤岛必须重声明别名**：`var()` 在声明它的元素上求值，只在孤岛上重定义 `--color-md-*` 不能让继承自 `:root` 的 `--color-accent` 等别名变回深色。`[data-scheme-island="dark"]` 因此镜像了 `@theme` 中全部引用颜色角色的 token（含阴影色料、`stage-*`、`dialogue-*`），并设置 `color-scheme: dark` 与默认文字色；`tests/theme-tokens.test.ts` 校验镜像与 `@theme`、浅色块同步。
- **`@custom-variant dark` 放在 `theme.css`**：CLAUDE.md 规定 `globals.css` 只聚合 `@import` 与 `@layer base`，故与浅色块、孤岛块同放 `theme.css` 的「明暗变体」分区；选择器额外覆盖 `[data-scheme-island=dark]`。
- **孤岛包在槽位外层**：舞台孤岛由核心 `SchemeIsland`（`display: contents`）包在 `play.stage` / `gm-console.stage` 槽位外层，而不是写在默认主题槽位的根节点上，自定义主题替换舞台时同样保持深色。
- **阴影**：Tailwind 的 `shadow-*` 工具类内联阴影值，不会随 CSS 变量变化，因此随明暗变化的内高光改为颜色 token `field-highlight` + `inset-shadow-2xs inset-shadow-field-highlight`；不随明暗变化的阴影（`shadow-gm-float`、`shadow-paper`、`shadow-phase-*`）仍是命名阴影 token。
- **窄屏 GM 浮动卡**：`< lg` 不显示舞台，毛玻璃后面是页面底色，浅色下会发灰，故该宽度改用不透明的等效深色 token `stage-glass-solid`（深色下与原效果一致）。
- **主题 token 注入**：选择器带 `[data-cogm-theme]` 提高特异性；深色 token 同时写入深色孤岛选择器；token 值拒绝 `;{}<>\@` 与 `/*`（改用 `<style>` 注入后不再有 `setProperty` 的天然隔离）。
- **`colorScheme` 的推导**：主题支持的配色方案由 `themeColorSchemes()` 推导（`{ light?, dark? }` 取出现的键，空 record 也算声明；否则只有 `colorScheme`，缺省 dark）；`ThemeSummaryDto` 同时保留原 `colorScheme` 与新增的 `colorSchemes`。
- **切换入口**：三个外壳此前没有用户菜单，新增头像触发的 `AccountMenu`（含账号信息与配色控件），退出按钮保留原位；GM 后台导航槽位新增可选 `accountMenu` 节点，由核心渲染，自定义导航也能放置入口。
- **`sonner`**：读取 `<html data-scheme>`（`useDocumentScheme`），以便不依赖 store 初始化顺序。
- **`theme-color`**：由 `--color-md-surface` 的计算值得出，不在 TS 里重复 token 值；`index.html` 的首帧脚本因无法读取尚未加载的 CSS，保留两个字面量，由单测对齐 `theme.css`。
