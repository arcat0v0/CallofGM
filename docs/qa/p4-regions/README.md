# P4 区域与环境音验收

在本地测试团通过 REST 和 WebSocket 验证，使用 GeForce GTX 1050 Ti 的 ANGLE/Vulkan 渲染。桌面视口为 1440 × 900，手机视口为 390 × 844，使用触屏输入事件。

| 操作 | 桌面 | 手机 |
| --- | --- | --- |
| GM 绘制区域并保存进入时传送的行为 | [范围](desktop-bounds.webp)、[行为编辑器](desktop-region.webp) | [范围](phone-bounds.webp)、[行为编辑器](phone-region.webp) |
| 玩家棋子靠近声源 | [画面](desktop-ambient-near.webp) | [画面](phone-ambient-near.webp) |
| 进入区域后服务端将棋子传送到目标点 | [画面](desktop-entered.webp) | [画面](phone-entered.webp) |

浏览器测得 Howler 声道音量。桌面棋子传送并离开声源前后为 0.500 → 0.034，手机为 0.160 → 0.010。数字反映测试位置到同一声源的不同距离。环境音沿用 GM 的广播音量及本地静音，另有客户端的「环境音」音量。无选中棋子时，玩家取音量最大的己方棋子；GM 取视口中心。距离衰减开启时使用二次曲线，关闭时在半径内使用恒定音量。

矩形、椭圆拖绘，多边形点按顶点。点按起点、Enter、右键、长按或「完成多边形」提交多边形。默认吸附网格顶点，也可选择格心；Ctrl 或 Command 临时关闭吸附。选择后可拖动区域或形状手柄。

`RuleComponent.regionActions` 提供规则动作选项，`RuleSystem.regionAction` 将动作、伤害或状态转为该规则的命令。D&D 5r 提供长休，CoC 7e 提供幸运恢复。区域移动成本通过 `MeasurementPolicy.movementCost` 计算。标尺把段长按区域边界分配给各倍率，重叠困难地形取最大倍率。`suppressWeatherAt({ regions }, point, elevation?)` 可供天气层查询。

`region:triggered` 是仅 GM 可见的历史事件。一次性触发器按场景实例和行为记录，回滚后被归档的触发记录可重新触发。`region:scene-requested` 为需要 GM 确认的切场景请求。传送更新棋子位置并进入运行态回滚，传送本身无需递归触发区域。
