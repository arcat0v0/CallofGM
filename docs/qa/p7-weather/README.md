# P7 天气粒子验收

用 Playwright 驱动 Chromium 158。测试页使用实际的 MapEngine、TokenLayerRenderer、SceneConfigPanel、ModuleSceneDocStore 和模组配置适配器，场景文档读取和保存请求使用本地测试数据。桌面视口 1440 × 900，手机视口 390 × 844，模拟触控、DPR 2 与双核。自动画质分别选中 high 和 low。

- 在两端通过场景设置逐一切换雨、雪、雾、落叶、萤火和灰烬，验证粒子移动、强度与风设置的保存载荷、切换后释放旧粒子容器和纹理，以及选择「无」后清空天气层。[双端天气对照](weather-matrix.webp)
- 雨天测过强度、风向、风速三个滑块。启用「减少动态效果」后，雪保持静态，地图空闲时绘制计数停止。随后放大地图，天气容器仍保持屏幕像素坐标。[桌面设置](desktop-settings.webp) · [手机设置](phone-settings.webp)

## 200 个 token 与强雨

桌面 1440 × 900、DPR 1，200 个 token 的名牌全时显示，雨强度 1、风速 0.8。场景静置，预热 700 ms 后连续采样 3.5 秒。间隔由相邻两次 Pixi 实际绘制开始时间相减，含 Chromium 帧调度时间。WebGL2 报告 ANGLE Vulkan 1.4.312、NVIDIA GeForce GTX 1050 Ti。[压力测试画面](desktop-perf.webp)

| 画质 | 雨滴数 | 样本数 | 中位数 | P95 | 最大值 |
| --- | ---: | ---: | ---: | ---: | ---: |
| high | 680 | 209 | 16.7 ms | 16.8 ms | 28.0 ms |
| medium | 340 | 209 | 16.7 ms | 16.8 ms | 20.0 ms |
| low | 136 | 102 | 33.3 ms | 33.5 ms | 50.1 ms |

启动参数为 `--enable-gpu --ignore-gpu-blocklist --use-gl=angle --use-angle=vulkan --enable-features=Vulkan --disable-vulkan-surface --disable-software-rasterizer`。low 沿用地图现有的 30 FPS 帧率上限。

## 配置与图层

`MapConfig.weather` 保存 `{ type, intensity, windDirection, windSpeed }`。旧场景默认 `{ type: "none", intensity: 0.5, windDirection: 0, windSpeed: 0 }`。强度和风速范围为 0–1，风向为 0–360°，0° 向屏幕右侧，顺时针增加。

接入 P4 后，天气层位于光照层之上、视野与手动迷雾之下。玩家启用棋子视野时，天气使用与棋子相同的可见视野蒙版。渲染器把粒子中心换算到场景坐标，使用共享的 `suppressWeatherAt` 查询当前楼层的区域。[楼层与天气联合验证](../p7-levels/README.md)
