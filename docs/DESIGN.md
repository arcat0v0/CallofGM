# 设计规范（UI/UX）

本文档是 CoGM 视觉与交互设计的单一事实来源，面向 UI/UX 设计师与前端工程师。开始任何 UI 工作前必读。

## 设计方向：Material Design 3 Expressive

全站采用 **M3 Expressive**（2025-05-13 随 Google I/O 发布）设计语言。它是 Material Design 3 的扩展，**不是 M4、不取代 M3**：在 M3 的动态颜色、字阶、组件体系上叠加"情感化表达"层——更鲜活的色彩、弹簧动效、35 种形状、强调字重。官方研究（46 项研究、18,000+ 参与者）结论：Expressive 界面让用户定位关键 UI 元素的速度最高提升 4 倍，各年龄段用户均偏好，且在 playful / energy / creativity / friendliness 维度得分一致更高。

## 调研结论（2026-09-18 核实）

### 1. 官方组件库：Web 平台没有，且不会跟进

| 平台                           | 状态                                                                        | 证据                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Android（Jetpack Compose）     | ✅ 唯一官方完整实现（组件 + 形状库 + MotionScheme）                         | [developer.android.com 参考](https://developer.android.com/reference/kotlin/androidx/compose/material3/package-summary) |
| Web（Material Web Components） | ❌ 维护模式，官方明示 **"Material 3 Expressive is not implemented on Web"** | [m3.material.io/develop/web](https://m3.material.io/develop/web)                                                        |
| Flutter | ⚠️ 官方 material_ui 已独立发布；Expressive 开发中，尚非完整实现（2026-09-19 源码复核） | [Flutter 发布说明](https://flutter.dev/blog/decoupling-material-cupertino) |

社区 React 实现（均非官方，仅供规格参考，**不作为依赖引入**）：

- [`gersilva96/react-material-expressive`](https://github.com/gersilva96/react-material-expressive)（MIT，React 19+）：自称首个完整 Web 端 M3 Expressive 实现，全套官方 token + 预编译 CSS，[Storybook 演示](https://react-material-expressive.vercel.app)。星数极少、单作者，成熟度风险高。
- [`md3-react`](https://md3-react.ngs.io/)：普通 M3，非 Expressive。

### 2. 决策：shadcn/ui 基底 + 全套 M3 Expressive 规范改造

官方没有 Web 组件库 → 按既定方案：以仓库内的 **shadcn/ui 原子组件**（`apps/client/src/components/ui/`）为基底深度改造，把 M3 Expressive 的 token 体系、组件规格、动效曲线落到 Tailwind v4 / CSS 变量层。shadcn 组件源码在仓库内、天然可改，业务逻辑（Radix 行为、可访问性）全部复用，只重做视觉与动效。改造时以官方 Figma 套件与规范页面为准绳，逐组件对齐。

自定义字阶必须在 `tailwind-merge` 的 `text` theme 分组注册，避免字号与前景色互相覆盖。组件专项动效可按已固定版本的 Dart 弹簧参数采样为 CSS `linear()` token：Switch 分离位移与尺寸；导航位移单调收敛，局部形变每侧不超过 4px，不随跨项距离放大；普通按钮和图标按钮使用真实半径形变，不插值 `9999px`、不靠整体缩放替代形变。按钮仅使用单一状态层，连接按钮固定外圆角、只过渡内圆角。参数仍统一放在 `theme.css`，来源与 Web 中断限制见 `docs/design-system/README.md`。

### 3. 官方资源（设计师/工程师入口）

| 资源                                                       | 链接                                                                                                                                                       | 用途                                                              |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| M3 Expressive 总览博客                                     | [m3.material.io/blog/building-with-m3-expressive](https://m3.material.io/blog/building-with-m3-expressive)                                                 | 发布说明、7 条战术、组件清单                                      |
| **Figma 官方设计套件**（已含 Expressive 组件与 35 形状库） | [figma.com/community/file/1035203688168086460](https://www.figma.com/community/file/1035203688168086460)                                                   | 设计师主工作文件，组件/形状/token 的权威视觉源                    |
| Material Theme Builder                                     | [material-foundation.github.io/material-theme-builder](https://material-foundation.github.io/material-theme-builder/)                                      | 输入种子色生成全套 MD3 配色方案并导出 token（CSS 变量可直接粘贴） |
| 颜色规范                                                   | [m3.material.io/styles/color](https://m3.material.io/styles/color/overview)                                                                                | 26+ 颜色角色、三级对比度、色调表面                                |
| 字体规范                                                   | [m3.material.io/styles/typography/type-scale-tokens](https://m3.material.io/styles/typography/type-scale-tokens)                                           | 15 baseline + 15 emphasized 字阶                                  |
| 形状规范                                                   | [m3.material.io/styles/shape](https://m3.material.io/styles/shape/overview-principles) · [圆角阶](https://m3.material.io/styles/shape/corner-radius-scale) | 35 形状、形状变形、圆角 token                                     |
| 动效规范                                                   | [原理](https://m3.material.io/styles/motion/overview/how-it-works) · [规格（含 Web 换算表）](https://m3.material.io/styles/motion/overview/specs)          | 弹簧物理、motion scheme、Web 曲线换算                             |
| 组件规范                                                   | [m3.material.io/components](https://m3.material.io/components)                                                                                             | 逐组件结构与状态规格                                              |
| Google Design 案例库                                     | [design.google/library](https://design.google/library)（如 [Expressive UX 研究](https://design.google/library/expressive-material-design-google-research)，文章底部 Related 链接相关指南/套件/模板）                                                              | 官方落地案例、教程、研究方法；查新需求官方参考的第一站            |

## 新需求 UI 的设计流程（先查官方，再自行设计）

新增组件或为全新需求构建 UI 之前，必须按以下顺序查证 Google 官方是否已有相关模板/模式，**有官方方案一律优先采用，不另行发明**：

1. **[m3.material.io/components](https://m3.material.io/components) 与 foundations**——查是否已有对应组件规范或交互模式（注意 15 个 Expressive 更新组件的新行为）。
2. **[Figma M3 Design Kit](https://www.figma.com/community/file/1035203688168086460)**——查套件中是否已有可直接复用的组件/模板。
3. **[design.google/library](https://design.google/library)**——Google 官方设计案例库，含各产品的 Expressive 落地案例与教程；文章页底部 "Related" 区块会链接相关指南、套件与模板，顺藤摸瓜找齐参考。
4. 以上都没有 → 按本文档"风格系统规范"与"组件策略"自行设计。

无论参考来源，最终落地都必须收敛到本文档的 token 体系与工程约束，不引入体系外的样式与动效。

## 核心理念与设计思路

### Expressive 的抓手：7 条设计战术

1. **多样形状**——混合圆与方制造张力；打破周围形状风格以突出特定元素（但小形状会削弱主操作的重要性）。
2. **丰富有层次的色彩**——用 primary / secondary / tertiary 角色对比排优先级；用表面色调（surface container 层级）建视觉层级。
3. **字体引导注意力**——emphasized 字重用于标题、主操作、选中态；制造"编辑排版（editorial）"时刻。
4. **容器分组强调**——内容按逻辑分组进容器，最重要内容给足空间与最亮表面。
5. **流畅自然动效**——弹簧动效、形状变形、表面效果，让交互"活"。
6. **组件灵活性**——组件随环境与设备形态变化（本项目为桌面 Web 为主，仍需响应式）。
7. **组合战术制造 Hero Moment**——全产品只保留 1–2 个"高光时刻"（对本项目：场景切换/演绎呈现是天然候选），过多则失焦。

判断 Hero Moment 的标准：这个交互是否有情感冲击力？是否是产品关键交互？

### 与本产品的结合

- **沉浸舞台视图**（背景 + 立绘 + 对话框）是产品自有表面，MD3 无对应组件：保留 `stage-*` / `dialogue-*` token 分区，但其值、圆角、动效一律从 MD3 token 推导，不另起体系。
- GM 后台 / 控制台是工具型界面：组件密度高，**以 standard motion scheme 为主**；玩家沉浸视图用 expressive scheme。单界面内 scheme 可逐元素切换。
- 全站内置主题采用**海岛晚霞**。深色用午夜蓝表面与杏橙主色，浅色用淡蓝白表面与深橙主色。两种模式都采用薄荷绿（`secondary`）与薰衣草紫（`tertiary`）作为辅助色。明暗偏好默认跟随系统，详见[产品需求](product.md#ui)。舞台、战斗地图画布与 GM 浮动卡在两种模式下均保持深色，详见[配色方案与深色孤岛](architecture.md#配色方案与深色孤岛)。

## 页面设计方向（2026-09-19 重设计）

> 上一版仅做了 token 级换皮，布局与视觉语言未动，被判不合格。本节是页面级设计的单一事实来源：每个表面给出**官方参考出处**与版式/层级/形状/动效决策，实现与验收均以本节为准。

### 官方参考实例（版式模式的直接来源）

| 参考 | 提取的模式 | 用在 |
|---|---|---|
| [m3.material.io](https://m3.material.io) 官网自身 | 左侧 **navigation rail**（图标+短标签垂直堆叠，选中态为 secondary-container 横向椭圆指示器）；页头巨型 display 字 + pill 分段页签 | GM 后台布局、GM 各页页头 |
| [building-with-m3-expressive](https://m3.material.io/blog/building-with-m3-expressive) 的 Serafina 音乐播放器示例 | 大标题、成组色块与圆角主按钮共同突出首要操作 | 入口页 `/` |
| [styles/shape](https://m3.material.io/styles/shape/overview-principles) 35 形状库 | 拱形肖像框与围绕表单的圆角几何形 | 立绘/头像框、入口页背景 |
| [components/button-groups](https://m3.material.io/components/button-groups/overview) | 连接按钮组：非对称内圆角、选中段弹簧变形 | GM 控制台阶段切换、骰盘预设 |
| 官网组件页 pill 分段页签 | 圆角容器内 tonal pill 选中 | 聊天频道切换（Tabs）、各处 segmented |

### 全局语言修正

- **层级靠容器色不靠描边**：面板与背景之间用 surface-container 层级差（`bg-md-surface-container-low` 面板 on `bg-background` 页面），分隔线只在列表内部使用，去掉面板大边线。
- **每页一个 Hero Moment**。入口页突出「围坐一桌」，玩家视图突出舞台对话，GM 团管理突出当前团和控制台入口，控制台突出阶段切换。其余元素降噪。
- **入场动效**：页面/区块 `animate-in fade-in slide-in-from-bottom-4 duration-500 ease-expressive-default-spatial`，列表子项依次 `delay-75/150/225`；GM 工具面用 standard 曲线。
- **编辑排版时刻**：衬线仅用于入口品牌与沉浸演出中的场景名、演绎者名、情报标题等表达性内容；工具界面的页面标题、列表项和弹窗标题使用 `font-sans` + emphasized 字阶，描述 `text-body-large text-md-on-surface-variant`。

### 入口页 `/`（20「围坐一桌」× 海岛晚霞）

- [桌面构图](../design/targets/home-circle/v3/desktop.png)与[手机构图](../design/targets/home-circle/v3/mobile.png)采用同一组八枚矢量图形，环绕入团区，仅作装饰。每枚图形在纯色底上叠加一组纹样，复用夜灯的奶油白和深紫色。骰点、星轨、月牙等纹样随所在图形一起移动。窄屏让两侧底形延伸出画，纹样向内收，宽度小于 22.5rem 时隐藏两侧纹样。
- 左上角使用全站共用的 `Logo` 组件与衬线字标。标志在手机上为 40px，平板与桌面为 48px。右上角的账号登录与页脚版本、授权署名使用 14px 字号，点击区至少高 44px。
- 「加入跑团」复用 MD3 强调字阶，随容器宽度从手机的 Display Small（36px）切换为平板的 Display Medium（45px）及桌面的 Display Large（57px）。说明分别使用 Body Medium（14px）与 Body Large（16px）。图稿仅供构图参考，字号与配色以本文为准。
- 输入框和「进入」按钮均使用 16px 字号及 56px 高度，随系统字号缩放。表单在手机上分行，在容器宽度达到 48rem 时并排，整体最宽 32rem。窄屏为错误提示预留两行空间。
- 图形按顺序弹入并轻微浮动。输入框聚焦时图形向中心靠拢，提交成功时向外散开，输入错误时轻摇并显示文字。动效在 `home-circle.css` 中使用 Expressive 曲线，遵循 `prefers-reduced-motion`。
- 背景、文字、表单和页脚使用[全站颜色角色](#颜色)。从左上角起按顺时针为八枚图形依次填入[八种共享扩展色](#共享扩展色)，每种颜色用一次。浅色模式下左上角图形用杏橙，「进入」按钮用深橙。

### 统一登录页 `/login`（12「夜灯探头」）

- [桌面构图](../design/targets/login-nightlight/v1/desktop.png)与[手机构图](../design/targets/login-nightlight/v1/mobile.png)沿用入口页的品牌区。右上角为「返回入口」，版本入口居于页尾。主持人、玩家和管理员共用同一个登录表单，首屏只需填写用户名和密码。
- 标题随容器宽度从 Display Small Emphasized（36px）切换为 Display Medium Emphasized（45px）。副标题、明文输入内容与主按钮为 16px，字段标签、提示及版本号为 14px。密码隐藏时，加大原生遮罩圆点的字号至 22px 并增加字距。输入框和登录按钮高 56px，辅助按钮的点击区至少 44px。以上为默认缩放下的实装尺寸，优先于图稿中偏大的标题及偏矮的手机输入框。
- `login.css` 管理垂直布局。面板最大宽度为 500px，桌面输入区最宽 420px。高度不足 52rem 时收紧面板和页头、页脚的间距，保留输入区高度。极窄容器隐藏字段前置图标，为放大的文字让出空间。可在短横屏、软键盘弹出或增大字号时滚动整页。
- 夜灯使用与标志一致的 `nightlight-cream` 与 `nightlight-ink` 专色，周围图形复用共享座位色。`login-nightlight.css` 负责角色动作。夜灯探头后偶尔眨眼，视线随用户名光标移动，输入密码时遮眼，切换明文时从指间探看。提交时轻跳，出错时歪头。表单独立显示错误文字，登录跳转无需等待动画。启用减少动态效果时直接呈现对应姿态。

### 进团页 `/join/$sessionId`

- 页头：团名 `text-headline-medium-emph font-serif`，导语 `text-body-large`。
- 访客说明使用淡紫底。登录认领为主操作，匿名观战使用浅紫辅助按钮。
- PC 座位卡使用 `rounded-2xl` 和 `surface-container-low`，可选座位的拱形头像框使用 `tertiary-container`。OB 位使用紧凑列表行。
- 已选座位使用 `secondary-container`、`on-secondary-container` 与两像素 `secondary` 外环，显示「已选择」标记。已认领座位保持中性灰，错误说明沿用错误色。

### 玩家沉浸视图 `/play/$sessionId`

与 GM 控制台共享“浮岛”语言：场景全屏铺满，交互层以悬浮卡片叠在画面之上，玩家侧只保留聊天与必要操作。

- **舞台**：外围使用同场景暗化模糊背景铺满全屏（保留聊天与工具浮岛的毛玻璃氛围），核心 16:9 舞台以柔和画框（`rounded-lg` 极细描边与 `shadow-modal`）完整适配在聊天栏左侧与顶部操作坞下方的可用区内，内部采用统一 `1440×810` 虚拟画布等比缩放，确保背景、立绘、左上角场景信息/音频条与对话框的构图比例在桌面玩家、主持人控制台与舞台编排器间完全一致；名牌与状态条悬浮叠在立绘底部淡出边缘，不顶高立绘。
- **顶部工具坞**：位于 16:9 舞台画框上方的预留带内居中（无论展开还是收起聊天栏均避让画框），形制与 GM 控制台一致；桌面端显示图标 + 文案（窄视口自动收为纯图标），提供掷骰/鉴定、人物卡、情报、在线玩家四个入口。点击展开浮层或对话框，不占用聊天侧栏。
- **对话框**：底部居中的悬浮卡（最大 860px），说话人名牌为半悬浮 pill（`-top-4`，`bg-md-primary-container`，serif emphasized），正文 `text-body-large`；新消息 `animate-in fade-in slide-in-from-bottom-2 duration-350 ease-expressive-fast-spatial`。正文按视口限制可视行数（桌面 8 行、横屏与竖屏 4 行），超长发言在框内滚动，不把卡片撑高遮住立绘。
- **无立绘人物**：角色发言呈现时，玩家舞台与 GM 控制台在对话框内显示姓名和台词。静场仅呈现背景及已编排的立绘。舞台编排的编辑画布以可拖动的紧凑姓名牌标记无立绘人物的机位，人物列表显示素材状态，玩家视角预览直接呈现实际舞台效果。
- **聊天浮岛**：右侧悬浮 `rounded-xl` 面板（`bg-md-surface-container-low/92` + blur + border），宽度随视口 344–400px，可收起；结构为标题 + 频道筛选 + 消息流 + 作曲器，不再内嵌骰盘。
- **消息**：本人/己方 `bg-md-primary-container`，他人 `bg-md-surface-container-high/70`，系统骰点/鉴定记录为带骰子图标的独立小卡（`rounded-xl`，失败/成功用左侧 2px 状态色），气泡 `rounded-2xl`、连续同人消息收紧间距。
- **审查状态**：玩家发言进入待呈现队列时，作者侧立即显示「待审查」与放行提示；主持人拒绝时可填写理由，玩家侧保留原发言并显示「未通过」与拒绝理由。
- **作曲器**：说话人 + 发言模式/表情（表情经浮层选择）+ 单行输入；骰盘、人物卡、情报、在线列表均以浮层/对话框展开。
- **界面显示**：工具坞的「界面显示」浮层可逐项隐藏场景信息、音乐播放器、人物状态卡、对话框与情报提示；设置仅保存在本机。
- **竖屏/横屏**：背景与立绘统一锁定 16:9 画幅，场景栏、名牌与对话框保持手机原生可读字号；竖屏时 16:9 画面在顶部完整呈现、对话框独立排在画面正下方不遮挡立绘、下方为聊天面板（操作坞并入聊天面板）；横屏时 16:9 画面避让右侧聊天浮岛。

### GM 后台 `/gm/*`（C「几何拼合」）

- 后台沿用 `gm-admin.shell` 和 `gm-admin.nav` 主题插槽。九个导航入口各有几何底形、线性图标与文本，当前项使用薄荷绿的次级容器色与强调字重。宽屏采用 208px 侧栏，1024px 起用 176px，768–1023px 用 80px 图标加短标签，手机改为 56px 顶栏与抽屉。侧栏高度不足时只滚动入口列表。账号菜单包含个人资料、配色与登出。版本入口桌面端在侧栏下方，手机在页尾。
- 团管理和模组库共用 `AdminLibraryHeader`，搜索居中。人物库在中栏标题下放置搜索框。页面标题依可用宽度使用 24px 或 28px，导入使用薰衣草紫，创建使用杏橙主色。窄屏触控区预留 44px。页面响应系统明暗偏好。
- [团管理](../apps/client/src/routes/gm/index.tsx)首屏按进行中、准备中、等待开始、已结团排序，同状态优先展示新建的团。主卡展示阶段、模组、规则和当前可用操作。点团号复制短编号，点「邀请」复制入团链接。内容区窄于 352px 时从更多菜单复制链接。搜索按团名、模组或编号匹配，其他匹配项在下方分批展开。库内展示最近四个模组与八名人物。
- 数量区将全部团、进行中、模组、人物卡分配给拱门、花朵、扇面与波纹四种底形，配骰点、星轨、弧线与月牙。后两项带方向箭头，分别进入模组库和人物管理。图形为装饰，文本与数值保留在 DOM。布局和配色组合由 `gm-dashboard.css` 维护。侧栏与统计图形均复用[共享扩展色](#共享扩展色)。
- 统计链接保留整块点击区域。悬停与按下使用底色变化，键盘聚焦通过 `:focus-visible` 在对应 SVG 路径上绘制 3px 的主题焦点描边。描边宽度不随容器拉伸。
- [手机团管理](../apps/client/src/features/gm-admin/dashboard-sessions.tsx)先展示拱形封面，团号与状态并排，下方提供控制台入口。Excel 导入移至主卡下方。平板宽度允许时，四项统计排成一行。
- 模组默认显示用户封面，缺失或加载失败时按模组 ID 选择灯塔插图的天色。人物默认显示立绘，缺图时使用按姓名稳定选色的首字。插图与首字仅用于后台显示，不写入素材库。
- 黑名单保留 20px 统计卡。模板、审核和回收站保留紧凑列表，分隔线限于表内，窄屏允许在表格内滚动。音乐使用 `LibraryNavigation` 选择模组，窄屏选择器位于台账上方。

后台使用下列 `theme.css` 字阶和形状。手机优先给操作留出触控空间，宽屏上放大页标题和统计数值。

| 变量 | 值 | 用途 |
| --- | --- | --- |
| `--text-headline-small-emph` | `1.5rem` | 窄屏页标题 |
| `--text-headline-medium-emph` | `1.75rem` | 宽屏页标题与手机统计值 |
| `--text-display-medium-emph` | `2.8125rem` | 宽屏统计值 |
| `--radius-xl` | `28px` | 列表与资源区外角 |
| `--radius-xl-inc` | `32px` | 宽屏主团卡 |
| `--radius-arch` | `50%` | 人物画框上角 |

### GM 控制台 `/gm/session/$sessionId`（导演工作台）

以可直接编排的 16:9 舞台为中心，桌面工具收拢在左右外缘，移动端保留「控场 / 对话 / 舞台」主导航。

- **顶部导航**：44px 返回键与更多菜单分别对齐左右圆钮列。标题区包含模组题名、「导演工作台」副题及版本入口，窄屏优先显示团名作为副题。右侧保留状态、在线人数、带琥珀草稿提示的「玩家视角」、「全展 / 全收」及带无障碍标签的恢复默认图标。
- **导演画布**：`CanonicalStageFrame` 等比贴合 `1440×810` 舞台，外缘由暗化模糊的场景背景延展。桌面画面无边框并延展到顶栏渐隐遮罩下，对话框最大宽度为 `740px`，窄桌面随视口进一步收束。单击立绘选中，移动超过 5px 后才改动草稿，拖拽磁吸可用 Alt 暂停。选中时使用 1px 主色选框与四角圆形缩放柄，点空白处退出选中。桌面控制条优先位于选中立绘上方，避让顶栏、草稿条与两侧浮窗，提供表情、翻转、层级、「精调」与「下台」。精调包括 X、以 0% 为原点的双向 Y、缩放和站位复位。
- **草稿与放映**：草稿状态在画框四角显示琥珀取景标记，顶部放映条包含「草稿 · 仅主持人可见」及改动数，并提供「看线上 / 还原 / 同步放映」。看线上锁定编辑，可随时返回草稿。同步放映等待服务端广播确认，线上发生冲突可载入最新线上或保留草稿。开启「实时同步」时已有草稿，必须先选择同步草稿、丢弃草稿或取消。结团后舞台编排只读。
- **5+1 圆钮浮窗（`>= 1024px`）**：左列为舞台编排、团内阶段、待呈现、角色状态、背景音乐，右列为桌边对话。默认各自收为距外缘 `20px` 的 44px 双环圆钮。舞台编排与桌边对话默认展开时顶边对齐，未移动的同侧圆钮在展开窗下连续排列。舞台草稿数和危急角色数分别使用琥珀、珊瑚色数字角标；待审队列显示提示点，播放中的 BGM 显示旋转细弧。浮窗使用磨砂炭玻、38px 拖拽顶带、边缘磁吸、前置层和底角缩放，并以 `cogm:gm-floating-layout:v1` 持久化。
- **舞台编排浮窗**：演员名单负责上下台、选中与素材状态；只在编排时显示可拖动的无立绘名牌。可临时叠加玩家 HUD 和立绘名牌作为编排参考。排版与机位提供快速排版、聚焦发言人和本团机位快照的保存、载入、覆盖与删除。实时同步位于固定底栏。
- **原位玩家视角**：顶栏中央工具坞原位切换成单行预览工具条，提供草稿 / 线上、桌面 / 竖屏、试景及「显示项」开关。试景只替换本地预览背景。预览期间隐藏浮窗与布局控制并保留原有位置，退出时恢复。舞台采用独立玩家主题上下文及 NPC 公开状态投影。桌面右侧的半透明聊天区含只读输入示意，位于对话框上方。两项同时显示时，对话正文最多显示三行，超出可滚动。竖屏以 9:16 手机框依次呈现场景 HUD、16:9 舞台、对话和聊天预览，名牌使用底部同基线的单行姓名胶囊。
- **移动舞台**：先轻点选中，再拖动立绘。草稿放映条只出现一次，置于 16:9 舞台上方；对话与内联编排面板在画面下方。精调、演员名单、排版机位使用下划线二级页签，主导航保留胶囊样式。底部工具区为系统安全区留出空间。
- **原地圆钮与一键复位**：点任意展开窗（含 6 类工具窗）顶带 `−` 均在原位折回可自由拖动的 44px 圆形光圈钮（拖动位移 `> 5px` 移动圆钮，轻点展开）；点顶栏「全收」或「恢复默认」以 standard spring 统一收拢回左右外缘默认阵型（后者同时关闭活动工具窗并清空自定义布局）。
- **导播仪内容精炼**：空「待呈现」与未选曲「背景音乐」收束为紧凑单行条（不保留空进度与冗余副题）；「角色状态」固定 `66px` 整行高、按规则组件 `stateBars()` 匹配摘要双微条并带底部柔和渐隐；「桌边对话」消息流顶部采用 `32px` 渐隐遮罩避免硬裁切，阶段记录显示紧凑的时间、阶段名和徽记。移动端不启用桌面浮窗门户。
- **中央工具坞与工具浮窗**：顶部居中的精简胶囊工具坞（场景与地图 / 人物 / 情报 / 鉴定 / 战斗顺序 / 资料库 / 声音 / 语音），横向空间不足时自动下移至顶栏下方（`top-24`）。桌面端打开的工具面板同样挂载于自由浮窗容器（无阻塞遮罩，支持拖动、缩放、原地收成圆钮与 Esc 关闭）：紧凑工具（场景、鉴定）默认 `352px` 并按碰撞感知停靠左翼外侧（有左列展开窗时自动顺延至其右侧 `12px`，避免遮挡角色状态与中央舞台焦点），宽工具（人物、情报、声音、语音）居中展开；场景列表选用暗色描边高亮与底部渐隐，底栏避让右下缩放角。
- **场景与地图**　桌面工具坞显示全团当前场景的类型与名称。面板在搜索框右侧提供「新建地图」，列表置顶当前场景并标注「全团展示中」，区分舞台、模组地图、本团副本和本团独立地图。点名称或缩略图只在本地展开信息，模组底图缩略图与团内实况分开标识，无图时显示占位。独立的「切换全团」按钮发起切换，服务端确认后收起面板。手机的舞台页签在地图模式下改为「地图」。
- **地图工具与棋子**　桌面竖栏与手机抽屉优先展示选择、角色相关操作、目标与标尺。选择按钮之后，主持人看到「放置 token」，有可见己方棋子的玩家看到「我的」。桌面选中棋子显示贴近棋子的快捷操作条，靠近边缘时换侧，拖动时隐藏。多选时操作条避让已选棋子和名牌，必要时移到选区外缘。右键或「属性」按钮展开完整面板，收起属性保留选择。触屏沿用长按环形菜单。主持人单选时，资源条可打开数值预览，明确当前值、目标值、截断提示与连接状态。断线、输入无效或结果未变时禁用应用。结束战斗需要独立确认，初始焦点在取消键，Tab 在确认框内循环。
- **战斗操作与反馈**　棋子移动时分别显示路程和消耗。人物卡把常用技能和战斗入口放在长历史之前，待裁定项目保持可见。需要折行的页签列表设置 `data-wrap="true"`，让容器随行数增高。聊天卡明确区分待反应、已结算和实际扣费。卡片展开时仅在用户原本跟随最新消息时滚动到底部。
- **目标和测量**　用四角标记区分目标与当前选择。目标面板保留计数、多选追加与清空，窄屏收起长说明。切换工具后焦点交给画布。移动尺标签优先放在棋子上方，放不下时翻到下方，并在画布边缘留出间距。队友的目标标记保留来源区分，关闭共享时不清空自己的目标。分段路线显示路点、分段距离与总消耗，阻挡提示优先，空间不足时省略会重叠的分段文字。可达路线用实线，受阻段用虚线和交叉标记，避免只靠颜色表达阻挡。无约束移动开启时，画布上保留能直接关闭的提示。
- **定位与镜头**　桌面主持人可直接打开「地图对象」，手机从「更多工具」进入。搜索框只在非触屏自动聚焦。定位时避开面板，遇到遮挡或底部抽屉时关闭目录。定位圈短暂显示，遵循减少动态效果偏好。初始视角的保存和重置归入场景设置，本机回到初始视角和适应画面归入图层。 预览弹窗明确标示只读与当前全团场景。棋子气泡不拦截指针，镜头跟随由使用者独立开启，并让位于正在进行的手势。
- **声音浮层**桌面最大宽度 880px，左侧为「当前播放 + 全团音量」，右侧为「选择曲目 / 播放设置」页签；窄于 768px 时按此顺序上下排列。保留波浪进度、上一首/播放暂停/下一首的播放卡片；无当前曲目时只显示紧凑空态，不保留空进度与传输区。桌面滚动曲库时播放列保持可见。
- 默认进入「选择曲目」：支持按曲名、艺术家搜索本模组的 BGM 与音效，背景音乐列表与即兴音效按钮分组展示，长列表限制高度；音效直接点击向全团播放。空库、无搜索结果、载入与错误分别展示，不把无匹配结果当作空库；搜索不改变上一首/下一首的完整曲库顺序。
- 「添加平台曲目」打开独立居中弹窗，提供搜索、链接与歌单导入；声音面板内只保留添加入口。关闭弹窗后再次打开保留输入、当前来源页签、结果、勾选与正在执行的导入；Esc 只关闭最上层弹窗，焦点返回添加入口。弹窗标题与关闭按钮固定可见，内容独立滚动，适配窄屏。全团音量与播放模式不随页签切换隐藏，淡入淡出归入播放设置。
- 播放卡片下方提供两列四枚图标文字单选按钮：「列表循环」「单曲循环」「随机播放」「播完停止」，当前模式清晰高亮并用一句说明解释曲末行为；切换等待权威广播后更新选中态，不重启当前曲目。随机模式的上一首/下一首均由服务端随机选另一首，其余模式按曲库顺序切换。淡入淡出时长与执行合并为单一设置和单一淡出/恢复操作。全团音量拖动时本地即时预览，释放时只提交一次权威 `audio:bgm volume`，等待版本更新后再允许下一条 BGM 指令。
- 曲目区同时提供本地上传与网易云/QQ 官方搜索；搜索结果只表示候选并标注「可播性待验证」，添加时由服务端再次验证。不可播、平台超时与链接无效均以中文错误就地反馈，不新增曲目、不显示假播放。平台播放失败可重试，平台/艺术家与官方详情链接保持可见。
- 平台曲目来源区分为「搜索歌曲」「单曲链接 / ID」「导入歌单」三个页签，歌单与单曲入口不混称；搜索结果与链接解析预览仅显示在各自页签内。歌单导入按「链接 / 数字 ID → 歌单名、总数与官方详情 → 候选歌曲 → 选择与导入」组织；每页最多 50 首，按 `nextOffset` 追加并去重，末页隐藏「载入更多」并显示无更多状态。默认只勾选新加载且尚未进入当前模组的候选；同 provider + externalId 的已有曲目无论 BGM/SE 均禁用并标注「已在模组」。
- 导入按钮与常驻提示明确「只导入当前已加载并勾选的歌曲」，不把首页或部分页面暗示为整份歌单。选择 BGM/SE 后逐首串行验证并添加，展示真实 `completed/total` 与当前曲名；每首成功立即进入模组曲目列表。单首失败继续后续，结束汇总新增 / 已存在 / 失败并可展开曲名与中文原因；全部失败不得出现成功提示。「完成后停止」只在曲目间生效，不伪装取消进行中的请求，未处理歌曲保留选择。
- 动效以 standard 曲线为主：宽度变化直接停靠，颜色单独平滑过渡，避免共享底板横向滑动。

### GM 人物库 `/gm/characters`

人物管理在 1024px 起采用原有三栏布局，沿用 C 版配色与拱形头像，各栏独立滚动。

- 左栏使用 `LibraryNavigation`，常驻规则、全部人物、类型、归属、模组和对应数量。同组再次点击取消选择，跨组叠加。切换到「全部人物」清除分类并保留人物搜索词。模组超过 8 个时显示独立的模组搜索框。
- 中栏标题随筛选范围更新，搜索、排序和视图切换在列表上方。桌面列表行高约 44px，姓名旁显示 PC/NPC，始终保留模组和更新时间，中栏宽度达到 576px 时补充归属列。立绘墙先展示有图人物，再集中显示无立绘名牌。方向键遵循当前显示顺序。
- 右栏预览选中人物。未上传立绘时显示小号首字头像。编辑或查看、资料与立绘、所属模组、规则摘要及更新时间根据权限直接展示。摘要由规则组件提供。
- 窄屏将分类与排序放入底部抽屉，保留规则选择和视图切换。点选人物打开单独详情，返回时保留查询。

### GM 模组库 `/gm/modules` 与模组工作台 `/gm/module/$moduleId`

- [模组库](../apps/client/src/routes/gm/modules.tsx)在一排工具中提供规则与素材状态筛选、排序和视图切换。画廊用 7∶2∶7 三条轨道，左右卡片逐行交替占用中间轨道。窄屏收为单列。封面下展示规则、非零资源数和管理入口，其余操作放入更多菜单。台账保留对齐的资源列与缩略图。
- **模组工作台 `/gm/module/$moduleId`**：取消常驻左栏设置卡，释放 100% 宽度给读优先资源画布。顶置精简头部 + 严丝合缝左齐的 5 页签下划线栏（场景 / 人物 / 音乐 / 情报 / 设置），全操作收口至静默 `...` 菜单与弹窗：
  - **场景**：3–4 列 16:9 舞台卡片，支持大图预览、行内重命名、更换/移除背景图、前移/后移与一键设为封面，空图槽采用对称取景框一键上传。
  - **人物**：按当前模组 `ruleId` 严格过滤的 4 列 3:4 竖版定妆立绘卡（与 `/gm/characters` 一致，无立绘统一取景框单字底片），通过同规则人物库弹窗搜索与一键关联/移出。
  - **音乐**：读优先 50/50 双栏 BGM / SE 可试听音轨台（Howler 即点试听、序号 `01`/`02`、拖放文件直接按区预选 BGM/SE），接入网易云/QQ 平台曲目与歌单导入弹窗（`MusicSourcePanel`），有曲目时零常驻上传表单。
  - **情报**：3 列紧凑档案卡（`#01 · 图文/文档 · 字数`），配图以 4:3 内嵌缩略图展示并支持大图预览与弹窗增删改（含换图/移除配图）。
  - **设置**：全宽 7:5 双栏，左栏编辑名称/简介/玩家端主题（`themeId`），右栏展示规则元信息与低饱和描边删除区。
- 完整评审轮次与截图记录见 `design/DESIGN-RECORD-gm-modules.md`。

### 角色编辑页 `/pl/characters/$characterId` 与 `/gm/characters/$characterId`

- 一级信息架构只保留两个职责：`资料与立绘`、`完整人物卡`。
- `资料与立绘`负责姓名、规则标识、背景与表情立绘；背景属于规则卡时只显示只读派生摘要，不提供第二套文本编辑入口。
- `完整人物卡`负责规则属性、职业、技能、结构化背景、装备与经历；不重复姓名、头像上传或纯文本背景输入。
- 规则在客户端注册表中声明 `backgroundSource`：`sheet` 表示背景由规则卡派生，`profile` 表示背景属于通用资料并在资料页编辑。CoC 7e 使用 `sheet`。
- 两个一级页签共享同一个保存动作；保存仍通过一次人物 PATCH 携带 `expectedVersion`，服务端继续权威校验并处理版本冲突。

## 风格系统规范（落地参数）

### 颜色

内置主题的所有页面共用 MD3 完整的 `--color-md-*` 角色体系。组件优先使用下表中的语义别名。表面层级由五档 `surface-container` 色调区分，避免使用 elevation 阴影叠色。

全站的 `Logo` 组件使用 A05「夜灯」尖帽版（`/brand/cogm-logo.svg`）。深浅模式均保留原图的深紫底、奶油白帽子和金黄屏风，不添加调色滤镜。默认标签页图标使用为小尺寸单独调整的 `/favicon.svg`。

| 用途 | 语义别名（省略 `--color-`） | MD3 角色（省略 `--color-md-`） | 深色 | 浅色 |
| --- | --- | --- | --- | --- |
| 主操作 | `accent` | `primary` | `#ffb692` | `#a74500` |
| 主操作上的文字与图标 | `accent-foreground` | `on-primary` | `#521e00` | `#ffffff` |
| 分段与页签选中底色 | `segment` | `secondary-container` | `#005144` | `#72f9d7` |
| 选中项上的文字与图标 | `segment-foreground` | `on-secondary-container` | `#83f7dd` | `#005142` |
| 页面背景 | `background` | `surface` | `#141723` | `#f7f5ff` |
| 面板 | `surface` | `surface-container` | `#202330` | `#e9eafb` |
| 输入框底色 | `field` | `surface-container-high` | `#272936` | `#e3e4f5` |
| 正文 | `foreground` | `on-surface` | `#efedf3` | `#25252a` |
| 辅助文字 | `foreground-muted` | `on-surface-variant` | `#c6c5d0` | `#4c4d56` |

#### 全站用色准则

- **杏橙突出主操作**。登录、入团、创建和保存等首要操作使用 `primary` 配 `on-primary`。需要弱化的主色提示用 `primary-container` 配 `on-primary-container`。
- **薄荷绿标明当前位置和选择**。导航、页签、分段、筛选及已打开的工具使用 `secondary-container` 配 `on-secondary-container`。选中标记可用 `secondary` 配 `on-secondary`。导航按钮可复用 `Button` 的 `tonal` 变体。
- **薰衣草紫区分辅助操作与相关信息**。导入、浏览资料库等辅助操作使用 `Button` 的 `tertiarySoft` 变体。资源图标、头像占位和说明块使用 `tertiary-container` 配 `on-tertiary-container`。中性表面上的辅助图标可直接用 `tertiary`。原有 `tertiary` 按钮变体保持中性。
- **连续内容保持中性**。以 `surface` 为页面底色，`surface-container-low` 分隔导航或工作区，`surface-container` 承载列表与表格，`surface-container-high` 承载输入框和局部控件。大面积辅助底色可降低不透明度，正文优先使用 `on-surface`，说明用 `on-surface-variant`，按混色后的实际背景检查对比度。
- **舞台工具坞与浮层**使用 `stage-glass`。以 `surface-container-low` 为底，深色及深色孤岛的不透明度为 80%，浅色为 94%。在纯白背景上检验深色浮层，在纯黑背景上检验浅色浮层，确保辅助文字对比度至少 4.5∶1。场景背景、立绘与对话框各自的透明度独立控制。
- 错误、警告和成功沿用独立的 `error`、`warning`、`success` 角色及各自的容器与前景色。语义别名 `danger` 映射到 `error`。
- 对比度遵循三级体系（standard / medium / high），默认 standard，至少满足 WCAG AA。

#### 共享扩展色

全站共用 `--color-seat-*` 八种扩展色。下表按首页图形从左上角起的顺时针顺序排列。交互控件仍使用 MD3 角色及其语义别名，保证前景与背景配对。

| 顺序 | 颜色 | Token | 深色 | 浅色 |
| --- | --- | --- | --- | --- |
| 1 | 杏橙 | `--color-seat-apricot` | `#ffb692` | `#ff8644` |
| 2 | 蓝绿 | `--color-seat-teal` | `#32777f` | `#198293` |
| 3 | 薰衣草紫 | `--color-seat-lavender` | `#b5acff` | `#876cda` |
| 4 | 靛蓝 | `--color-seat-indigo` | `#4f61b1` | `#4b60bc` |
| 5 | 薄荷绿 | `--color-seat-mint` | `#68ddc4` | `#12b697` |
| 6 | 蜂蜜黄 | `--color-seat-honey` | `#e9bb64` | `#fbb632` |
| 7 | 珊瑚红 | `--color-seat-coral` | `#d76d80` | `#ff748a` |
| 8 | 天蓝 | `--color-seat-sky` | `#569fe1` | `#4595ed` |

黑名单等页面的常规统计卡将各自的扩展色赋给 `--metric-tint`。`theme.css` 的 `@theme inline` 让工具类在实际元素上用 `color-mix(in srgb, …)` 混合扩展色和 MD3 基色。下表百分比表示扩展色所占比例，其余为基色。

| 用途 | 工具类 | 基色 | 深色占比 | 浅色占比 |
| --- | --- | --- | --- | --- |
| 卡片背景 | `bg-metric-surface` | `--color-md-surface` | 18% | 24% |
| 图标 | `text-metric-icon` | `--color-md-on-surface` | 58% | 58% |
| 数值 | `text-metric-value` | `--color-md-on-surface` | 38% | 26% |

#### 色板复现

使用 Theme Builder 同引擎 `@material/material-color-utilities` 0.4.0。以 `seed = Hct.fromInt(argbFromHex(hex))` 读取种子，通过 `TonalPalette.fromHueAndChroma(seed.hue, chroma).tone(tone)` 取色并用 `hexFromArgb` 导出。表中数值按角色顺序排列，「原值」表示取种子自身的 HCT 分量。

`secondary` 和 `tertiary` 分别以当前模式的 `--color-seat-mint` 和 `--color-seat-lavender` 为种子。表中只列一个种子的角色在深浅模式下共用该种子。

| 全站角色（省略 `--color-md-`） | 种子（深色 / 浅色） | 彩度 | 深色色调 | 浅色色调 |
| --- | --- | --- | --- | --- |
| primary / on-primary / primary-container / on-primary-container | `#FF8644` | 原值 | 80 / 19 / 30 / 90 | 42 / 100 / 90 / 30 |
| secondary / on-secondary / secondary-container / on-secondary-container | `#68DDC4` / `#12B697` | 原值 | 80 / 19 / 30 / 90 | 42 / 100 / 90 / 30 |
| tertiary / on-tertiary / tertiary-container / on-tertiary-container | `#B5ACFF` / `#876CDA` | 原值 | 80 / 19 / 30 / 90 | 42 / 100 / 90 / 30 |
| surface / surface-dim / surface-bright | `#394470` | 12 | 8 / 8 / 24 | 97 / 87 / 97 |
| surface-container 五档（lowest / low / 默认 / high / highest） | `#394470` | 12 | 5 / 11 / 14 / 17 / 21 | 100 / 95 / 93 / 91 / 89 |
| on-surface / on-surface-variant | `#394470` | 5 / 8 | 94 / 80 | 15 / 33 |
| outline / outline-variant | `#394470` | 12 | 67 / 30 | 40 / 80 |
| inverse-surface / inverse-on-surface | `#394470` | 5 / 12 | 94 / 20 | 20 / 95 |

三组强调色的固定角色在两种模式下均使用各自的**深色种子**。`*-fixed`、`*-fixed-dim`、`on-*-fixed`、`on-*-fixed-variant` 依次取 90、80、10、30 色调。`surface-tint` 取当前模式的 `primary`，`inverse-primary` 取另一模式的 `primary`。`scrim` 与 `shadow` 均为黑色。

### 字体排印

- 采用 M3 字阶：**15 baseline + 15 emphasized 共 30 种样式**，同一标尺（Display → Label）。Emphasized = 更高字重 + 微调，用于标题、主按钮、选中态、未读提示；**与 baseline 混用，组件默认仍用 baseline**。
- baseline 标尺（Material 默认值，dp/sp ≈ px）：Display L/M/S = 57/45/36，Headline L/M/S = 32/28/24，Title L/M/S = 22/16/14，Body L/M/S = 16/14/12，Label L/M/S = 14/12/11；Title 与 Label 级字重 500。Emphasized 各档精确值以 Figma 套件 / 规范页 token 表为准。
- 双字族：**brand typeface** 用于入口品牌与沉浸演出中的表达性内容，**plain typeface** 用于工具界面标题、Body/Label 与列表内容。本项目映射：brand → 系统 serif 栈（`ui-serif` / Songti SC / SimSun / Georgia），plain → 系统 sans 栈（`system-ui` / PingFang SC / Microsoft YaHei），数字与英文 UI 小字沿用系统 UI 字体。全站不请求、不下载外部字体，`font-mono` 同样使用系统等宽栈。
- 中文属 **Medium 语言高度**（行高约比拉丁 +7%），行高按此设定；固定高度组件注意防裁切。

### 形状与圆角

- 圆角采用 M3 十级阶梯 token：**none 0 / xs 4 / sm 8 / md 12 / lg 16 / lg-increased 20 / xl 28 / xl-increased 32 / xxl 48 / full 全圆角**（px）。Expressive 更新点：新增 20/32/48 三档，全圆角用 `full` 不再用 50%。
- 组件默认映射：按钮全圆角（full）、卡片 md–lg、对话框 xl；菜单、split button 等紧密分组用**非对称内圆角**（inner corner）。
- 35 种装饰形状（Figma 套件 / Compose Shape Library）只用于非交互装饰：立绘裁切、头像遮罩、loading、进度指示。**形状不承载语义**（同一形状不绑定固定含义），抽象形状克制使用。
- 形状变形（shape morph）用于：选中态切换、进行中状态、环境变化提示；Web 端用 CSS `border-radius` / `clip-path` 过渡实现。

### 动效（motion physics → Web 换算）

MD3 Expressive 用**弹簧物理**取代传统 easing+duration，两类弹簧 × 三档速度：

- **spatial spring**：位置/旋转/尺寸/圆角，允许过冲回弹；
- **effects spring**：颜色/透明度，无过冲。
- 两档 scheme：**expressive**（默认，回弹明显，用于玩家视图与关键时刻）与 **standard**（功能性，回弹极小，用于 GM 工具界面）。

Web 端按官方换算表落为 `cubic-bezier` + 时长（CSS transition / tw-animate-css）：

| Spring token               | cubic-bezier               | 时长          |
| -------------------------- | -------------------------- | ------------- |
| expressive fast spatial    | `(0.42, 1.67, 0.21, 0.90)` | 350ms         |
| expressive default spatial | `(0.38, 1.21, 0.22, 1.00)` | 500ms         |
| expressive slow spatial    | `(0.39, 1.29, 0.35, 0.98)` | 650ms         |
| expressive fast effects    | `(0.31, 0.94, 0.34, 1.00)` | 150ms         |
| expressive default effects | `(0.34, 0.80, 0.34, 1.00)` | 200ms         |
| expressive slow effects    | `(0.34, 0.88, 0.34, 1.00)` | 300ms         |
| standard fast spatial      | `(0.27, 1.06, 0.18, 1.00)` | 350ms         |
| standard default spatial   | `(0.27, 1.06, 0.18, 1.00)` | 500ms         |
| standard slow spatial      | `(0.27, 1.06, 0.18, 1.00)` | 750ms         |
| standard effects（三档）   | 同 expressive effects      | 150/200/300ms |

速度选用：小元件（switch、按钮）→ fast；半屏级（对话框、面板）→ default；全屏级 → slow。尊重 `prefers-reduced-motion`。

## 组件策略

Expressive 更新涉及 15 个组件（App bars、Button groups🆕、Common buttons、Extended FAB、FAB menu🆕、FABs、Icon buttons、Loading indicator🆕、Navigation bar、Navigation rail、Progress indicators、Sliders、Split button🆕、Toolbars🆕）。shadcn/ui 基底改造时的对应关系：

| 现有 shadcn 组件                                             | MD3 Expressive 对应                       | 改造要点                                                   |
| ------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------- |
| `button`                                                     | Common buttons                            | 全圆角/方角变体、尺寸阶、emphasized 字重、按压 shape morph |
| —（新增）                                                    | Button groups / Split button              | 非对称内圆角、连接态                                       |
| `dialog` / `alert-dialog`                                    | Dialogs                                   | xxl 圆角、expressive spatial 进出                          |
| `card`                                                       | Cards                                     | 色调表面、圆角 lg–xl                                       |
| `switch` / `checkbox` / `radio-group`                        | Switch / Checkbox / Radio                 | fast spatial 弹簧、state layer                             |
| `slider`                                                     | Sliders (Expressive)                      | 波浪轨道、手柄形状                                         |
| `progress`                                                   | Progress indicators + Loading indicator🆕 | wavy 变体、形状循环                                        |
| `tabs`                                                       | Tabs / Navigation                         | 指示条弹簧滑动                                             |
| `badge`                                                      | Badges                                    | emphasized label                                           |
| `dropdown-menu` / `popover` / `select`                       | Menus                                     | 内圆角分组、expressive 展开                                |
| `input` / `textarea` / `input-group`                         | Text fields                               | 容器态、state layer、标签动效                              |
| `tooltip`                                                    | Tooltips                                  | plain tooltip 规格                                         |
| `sonner`                                                     | Snackbar                                  | 容器色 + 动作按钮                                          |
| `separator`                                                  | Divider                                   | outline-variant                                            |
| `avatar` / 立绘裁切                                          | Shape library 装饰用法                    | 35 形状遮罩、shape morph                                   |
| `table` / `pagination` / `accordion` / `label` / `input-otp` | 无直接对应                                | 按颜色/字体/圆角/动效 token 体系套用，保持视觉一致         |

逐组件视觉以 Figma 套件为对齐基准；交互行为沿用 Radix/shadcn 现有实现，不为对齐像素重写行为逻辑。

## 工程约束（硬性）

- **样式文件职责分离**：`apps/client/src/styles/globals.css` 仅作为全局样式入口（聚合 `@import` 与 `@layer base`）；全部设计 token（颜色、阴影、圆角、字体、动效）必须定义在 `apps/client/src/styles/theme.css` 的 `@theme` 块中并按文件内分区归类，禁止写回 `globals.css` 或在其他文件中新建 `@theme`。
- 组件**只使用 token 生成的 utility class**，禁止硬编码颜色、圆角或时长字面量。按[色板复现](#色板复现)中的参数生成品牌色与表面色。
- **token 命名**：MD3 规范角色以 `md-` 前缀落 token（`bg-md-primary`、`bg-md-surface-container-high`、`text-md-on-surface-variant`…），色值为 Theme Builder 同引擎生成结果，禁止手调；`accent`/`danger`/`field`/`stage` 等语义别名是 products 层的稳定接口，视图优先用语义别名，别名不够时才直接用 `md-*` 角色。
- **字阶落 token**：`text-{display|headline|title|body|label}-{large|medium|small}[-emph]` 携带 size/line-height/weight，禁止再叠加 `leading-*`/`font-medium` 等重复定义；入口品牌、场景名、演绎者名与情报标题等表达性文本用 `font-serif`（brand 字族），工具界面标题、列表项、弹窗标题与正文用 `font-sans`（plain 字族）。
- **全站共用明暗偏好**。在 `theme.css` 的 `@theme` 中定义深色默认值，在 `:root[data-scheme="light"]` 中覆盖浅色角色与共享扩展色。调整角色、扩展色及语义别名时，同步更新 `[data-scheme-island="dark"]`，确保深色孤岛内的别名引用深色角色。
- 新增动效一律引用上表曲线 token，不自创缓动。
- **站点文案一律走 i18n**：新增 UI 文案必须加入 `apps/client/src/i18n/messages/zh-CN.ts` 并在组件中通过 `t("域.键")` 读取，禁止在 JSX 中硬编码中文；这样运行时主题才能按 key 覆盖文案。基础语言为 `zh-CN`，缺失键逐级回退。
- **运行时主题是 token 约束的文档化例外**：自部署者可通过主题包覆盖插槽、`--color-md-*` token 与文案，详见 `docs/theme-system.md`。主题 CSS 与 `manifest.tokens` 不得写回核心 `theme.css`；核心代码仍只使用本文档规定的 token。
- **主题化边界**：核心拥有的路由、状态与 GM 主题浮钮不可被主题替换；主题只实现 `packages/theme-sdk` 声明的页面级插槽，未覆盖部分回退内置 `default` 主题。

## Dart 源码迁移组件库（2026-09-20）

原有 27 个 shadcn 原子组件全部纳入重绘，补齐社区 Dart 的 40 个组件入口映射。固定源码、许可证、Pen 新画板、组件清单与平台差异见 [组件库说明](design-system/README.md)。官方 material_ui 作为基础参考，material_3_expressive 仅作明确标注的补充来源。

组件样式统一维护在 expressive.css，形状关键帧由 expressive-shapes.css 承载，二者均不定义 @theme。theme.css 仍为唯一 token 来源。Button 五档尺寸为 32/40/56/96/136 px；旧变体名继续兼容。新增 /design-system 开发预览页，生产不开放。
