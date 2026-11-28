# P4 最终验收

测试团使用 D&D 5r 规则和 D&D 棋子。使用真实 REST、WebSocket 及浏览器指针事件。桌面视口为 1440 × 900 高画质，手机视口为 390 × 844 触摸模拟中画质。

| 走查步骤 | 桌面 | 手机 |
| --- | --- | --- |
| GM 连续绘制墙段并切换到门 | [墙和门](desktop-gm-walls.webp) | [墙和门](phone-gm-walls.webp) |
| GM 放置光源 | [光源](desktop-gm-light.webp) | [光源](phone-gm-light.webp) |
| D&D 棋子在黑暗中显示灰阶 | [关门](desktop-darkvision-closed.webp) | [关门](phone-darkvision-closed.webp) |
| 玩家点击或触摸门图标，视野即时更新 | [开门](desktop-door-open.webp) | [开门](phone-door-open.webp) |
| 进入区域后传送，环境音随距离衰减 | [传送后](desktop-region-ambient.webp) | [传送后](phone-region-ambient.webp) |
| 再关门并重载，档案室探索保留 | [重载](desktop-explored-reload.webp) | [重载](phone-explored-reload.webp) |

走查地图验证暗区域的灰阶与局部照明的彩色画面并存。玩家位置通过服务端移动命令提交，进入区域后由触发器传送。两种视口的 Howler 音量都从 0.500 降至约 0.040。探索验证读取服务器 RLE 位图中的档案室格子。

## 感知语义

CoC 7e 和 Daggerheart 使用基础视觉。D&D 5r 提供黑暗视觉、盲视、震颤感知和真实视觉。黑暗视觉提亮昏暗区域，将普通黑暗显示为昏暗灰阶；黑暗源可遮蔽这类视觉。盲视忽略光照并可感知隐形棋子，仍受视线墙约束。震颤感知在同一地面上跨墙提示棋子，认定高度为 0 的棋子接触地面。真实视觉穿透黑暗，感知隐形并用单独提示标记幻象棋子。独立检测只画棋子提示，不计入探索。依据 [D&D SRD 5.2.1](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf)、[Foundry 棋子感知](https://foundryvtt.com/article/tokens/) 与 [Daggerheart SRD 2.0](https://www.daggerheart.com/srd/)。

## 压力场景

100 段墙、20 个动画光源、30 个基础视野棋子，使用同一台 GeForce GTX 1050 Ti 的 ANGLE/Vulkan 渲染。取样约 5 秒，忽略前 10 个绘制帧。手机数据为桌面 GPU 的手机视口模拟。

| 视口 | FPS | 帧间隔中位数 / P95 | 主帧 CPU 中位数 / P95 |
| --- | ---: | ---: | ---: |
| [桌面高画质](desktop-stress.webp) | 60.00 | 16.7 / 17.0 ms | 0.4 / 0.6 ms |
| [手机中画质](phone-stress.webp) | 60.01 | 16.7 / 17.9 ms | 0.4 / 0.7 ms |
