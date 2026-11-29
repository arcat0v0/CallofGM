# P6 D&D 5e（2014）端到端巡检

Chromium 桌面 1440 × 1000、手机 390 × 844。浏览器通过真实 HTTP 和 WebSocket 连接测试服务及 SQLite。地图画布的 WebGL2 上下文报告 ANGLE、Vulkan 1.4.312、NVIDIA GeForce GTX 1050 Ti。

```text
--enable-gpu --ignore-gpu-blocklist --use-gl=angle --use-angle=vulkan
--enable-features=Vulkan --disable-vulkan-surface --disable-software-rasterizer
```

1. 桌面创建高等精灵法师 Mira Ashbrook。人物卡显示敏捷 +2、智力 +1，背景选择侍僧。选择 Fireball 和 Detect Magic，保存人物，在邀请页提交现有卡。通过测试客户端审核并布置地图和棋子，玩家在浏览器入团。
2. 桌面施放 Fireball，圆形模板覆盖法师和桥卫，并发送敏捷豁免。法师在浏览器掷骰。手机视口也完成一次模板施法和豁免。
3. 在桌面施放 Detect Magic，测试客户端以主持人身份通过伤害应用命令结算 7 点火焰伤害。手机收到 DC 10 体质豁免并掷骰。
4. 测试客户端发起全队短休，玩家在手机选择并花费 1 颗生命骰，主持人随后发起全队长休。
5. 在手机人物卡把 Wizard 5 升为 Wizard 5 / Cleric 1，选择 Life Domain 和 Cure Wounds，保存到 v2。升级记录显示可撤销。

巡检与回归测试覆盖模板选目标、活动发放豁免和伤害触发专注。2014 回归测试确认法术使用所属职业的施法属性，长休仍将力竭降低一级并恢复一半生命骰。地图模板使用视口中心且未覆盖角色时会提示调整，巡检将棋子放入模板范围后继续。

| 画面 | 截图 |
| --- | --- |
| 桌面 | [种族与建卡](desktop-creation.png) |
| 桌面 | [地图](desktop-map.png) |
| 桌面 | [模板与敏捷豁免](desktop-template-save.png) |
| 手机 | [地图](phone-map.png) |
| 手机 | [模板与敏捷豁免](phone-template-save.png) |
| 手机 | [维持专注的体质豁免](phone-concentration-save.png) |
| 手机 | [短休选择生命骰](phone-short-rest.png) |
| 手机 | [兼职升级](phone-multiclass.png) |
