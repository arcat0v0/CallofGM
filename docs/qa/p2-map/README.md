# P2 战斗地图巡检（2026-11-28）

使用 Bun 服务端、Vite 和 Playwright 控制的 Chromium。GM 与玩家各用独立浏览器上下文，在同一个 CoC 7e 团内验证同步。桌面视口为 1440 × 900，手机视口为 390 × 844，启用触摸输入。SQLite、上传文件、浏览器脚本及生成的 PNG/WebM 测试素材均放在临时目录。

## 功能结果

| 功能 | 桌面 | 手机 |
| --- | --- | --- |
| 模组地图向导 | 上传 PNG，读取 1600 × 960 尺寸，选择两个网格交点并应用偏移，创建后切入团内。[两点对齐](wizard.webp) | 用触摸选择两个网格交点并应用结果，另用 WebM 完成创建并打开地图编辑器。[两点对齐](mobile-wizard.webp) |
| Token | 放置关联 PC，选中打开 HUD，旋转 45°、拖动并框选。服务端确认位置与角度更新。[HUD](desktop-select.webp) · [框选](desktop-box.webp) · [拖动](desktop-drag.webp) | 放置 PC、触摸选择、单指拖动和框选，从长按菜单旋转 45°，服务端确认角度更新。[长按菜单](mobile-longpress.webp) · [框选](mobile-box.webp) · [拖动](mobile-drag.webp) |
| 标尺 | 拖出测量路径、添加中途点，WS 记录多段路径。[标尺](desktop-ruler.webp) | 触摸拖动并追加中途点，WS 消息包含 3 个点。[标尺](mobile-ruler.webp) |
| 测量模板 | 服务端接受 4 种形状。[圆](desktop-template-0.webp) · [锥](desktop-template-1.webp) · [线](desktop-template-2.webp) · [矩形](desktop-template-3.webp) | 点按预览并逐个确认放置。[圆](mobile-template-0.webp) · [锥](mobile-template-1.webp) · [线](mobile-template-2.webp) · [矩形](mobile-template-3.webp) |
| 绘图 | 手绘、矩形、椭圆、多边形与文字全部收到文档创建事件。[绘图](desktop-drawing-shapes.webp) | 用触摸输入创建同样五种文档。[绘图](mobile-drawing-shapes.webp) |
| 贴图与屋顶 | 上传地面贴图；将玩家拥有的 PC 从屋顶外移到屋顶内，玩家视角中的屋顶淡出。[贴图](desktop-tile.webp) · [屋顶外](desktop-roof-outside.webp) · [屋顶内](desktop-roof-inside.webp) | 上传地面贴图，玩家视角也观察到屋顶淡出。[贴图](mobile-tile.webp) · [屋顶外](mobile-roof-outside.webp) · [屋顶内](mobile-roof-inside.webp) |
| 笔记 | 填写标题和说明，点地图提交，WS 确认创建。[笔记](desktop-note.webp) | 折叠选项后触摸地图放置，WS 确认创建。[笔记](mobile-note.webp) |
| 手动迷雾 | 开关、矩形揭开与遮蔽；WS 确认两种操作。[迷雾](desktop-fog.webp) | 触摸拖框揭开与遮蔽；WS 确认两种操作。[迷雾](mobile-fog.webp) |
| Ping 与共享光标 | Alt + 点击发出 ping，独立玩家上下文收到普通 ping、GM 拉视角与共享光标。[玩家光标](desktop-player-cursor.webp) · [玩家 ping](desktop-player-ping.webp) · [拉视角](desktop-ping-panel.webp) | 长按空白发出 ping，独立玩家上下文收到普通 ping、GM 拉视角及触摸滑动的光标坐标。[玩家光标](mobile-player-cursor.webp) · [玩家 ping](mobile-player-ping.webp) · [拉视角](mobile-ping-panel.webp) |
| 团内布局与工具栏 | GM 竖向工具栏、玩家侧栏；切换本地网格，使用适应画面并打开场景设置及画质面板。[布局](desktop-player-layout.webp) | GM 底部横向可滚动工具栏、工具面板可折叠，玩家底部聊天面板可展开；图层、场景设置及画质面板可达。[布局](mobile-player-layout.webp) · [聊天](mobile-player-chat.webp) |
| 浮动对话与立绘 | 玩家收到 GM 演绎发言并显示浮动对话框；团设置同步切换立绘。[对话](desktop-player-dialogue.webp) · [立绘关闭](desktop-portraits-off.webp) · [立绘开启](desktop-portraits-on.webp) | 竖屏也收到设置与发言事件并更新画面。[对话](mobile-player-dialogue.webp) · [立绘关闭](mobile-portraits-off.webp) · [立绘开启](mobile-portraits-on.webp) |
| 回合追踪 | 开始 CoC DEX 顺序战斗，点击当前行动者行定位关联 token。[追踪器](desktop-turn.webp) | 从 GM 底部工具进入，点击当前行动者定位关联 token。[追踪器](mobile-turn.webp) |
| 按需绘制、异步纹理及视频 | PNG、贴图和 token 纹理加载后可见。交互后无持续 WebGL 绘制。视频纹理随播放更新，测试跨过一次循环边界。[视频帧 A](desktop-video-a.webp) · [视频帧 B](desktop-video-b.webp) | 图片与贴图可见，编辑器 WebM 播放时两次取样内容不同。团内视频在玩家视口也自动播放，切回图片地图后旧视频暂停。[视频帧 A](mobile-video-a.webp) · [视频帧 B](mobile-video-b.webp) · [团内视频](mobile-live-video.webp) |

## 修复

- **F1 · 切换工具后 Token HUD 挡住画布。** 选中 token 后切到标尺，原 HUD 仍响应点击，导致测量点击落到人物状态操作上。切换工具时隐藏 HUD 和触屏环形菜单，原选区保留。回归测试验证切到标尺时隐藏、切回选择时恢复。提交 `8fc6dd9`。
- **F2 · 视频底图空白。** 浏览器已解码视频，Pixi 视频源仍未初始化尺寸及播放监听。解码后显式初始化 Pixi 视频源，释放纹理前关闭它的自动更新。回归测试核对真实 Pixi 对象的就绪状态、纹理尺寸与释放结果。提交 `2610847`。

## 约 200 个 token 性能抽查

用共享 `TokenData` 与 `SceneDocCreateCommand` 构造 200 条可见 token，一次通过 GM WS 创建并核对服务端广播。测试地图另有少量关联角色 token，压力样本的 200 个名牌均设为始终可见。记录地图 WebGL 每个动画帧首次绘制的时间戳。下表是真实输入自动化下相邻绘制帧之间的间隔，含测试输入和软件渲染开销。[200 token 画面](perf.webp)

| Chromium / SwiftShader 操作 | 绘制帧数 | 中位数 | P95 |
| --- | ---: | ---: | ---: |
| 1440 × 900 鼠标平移 | 43 | 337.6 ms | 507.6 ms |
| 1440 × 900 滚轮缩放 | 41 | 564.9 ms | 887.4 ms |
| 1440 × 900 拖动 token（另一次 200 token 抽查，验证位置提交） | 14 | 237.3 ms | 363.0 ms |
| 390 × 844 触摸模拟，双指缩放及平移 | 34 | 44.1 ms | 60.8 ms |

桌面与触摸模拟的图片地图，在初次加载稳定及交互结束后的各 1 秒采样窗内，WebGL 均记录 **0 次绘制**。页面仍有 **约 60 次 rAF 回调/秒**，调用栈指向 Pixi ticker。Pixi 全局事件和资源维护仍依赖系统 ticker，因此整页停止 rAF 的验收条件未达到。当前数字来自无硬件 GPU 加速的 Chromium 和自动化输入，尚无法验证桌面 60 FPS、实体中端手机 30 FPS 的目标。[触摸压力样本](mobile-perf.webp)

## 验收范围

- `bun run typecheck`、`bun run test`、`bun run check:boundaries`、`bun run build:client` 全部退出 0。客户端测试 1325 通过；构建仍有大分包体积提示。
- 浏览器巡检用一张方格图片地图和一张 WebM 地图，实体手机、四种六角网格及大图切片未做性能抽样。屋顶位置和关联 token 位置通过常规 GM WS 命令布置，淡出在真实玩家页面中观察。
- 功能巡检通过所列操作，合并前仍需确认目标设备性能，并明确是否接受 Pixi 系统 ticker 的静止回调。
