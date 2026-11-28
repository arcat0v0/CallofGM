# P5 D&D 5e（2024）端到端巡检

Chromium 使用桌面 1440 × 1000 和手机 390 × 844 视口。通过 2024 SRD 内容包创建 Ember Archivist（红龙龙裔法师），在审核通过后进入 Ember Crossing。服务端运行真实 SQLite、HTTP 与 WebSocket。棋盘 WebGL2 渲染器报告 ANGLE / Vulkan 1.4.312 / NVIDIA GeForce GTX 1050 Ti。启动参数如下。

```text
--enable-gpu --ignore-gpu-blocklist --use-gl=angle --use-angle=vulkan
--enable-features=Vulkan --disable-vulkan-surface --disable-software-rasterizer
```

1. 浏览器提交建卡并加入团。主持人通过测试客户端准备审核、方格地图和棋子。
2. 从桌面与手机版人物卡分别施放 **Acid Splash**。P2 圆形模板自动选择覆盖的角色，活动卡显示强酸伤害，目标玩家在浏览器完成敏捷豁免。
3. 通过真实 WebSocket 施放 **Detect Magic** 建立专注，并让主持人对具有火焰抗性的角色应用 7 点火焰伤害。确认团内只扣 3 点，手机端收到 DC 10 体质豁免并点击掷骰。
4. 主持人通过 WebSocket 发起短休。手机人物卡选择并花费 1 颗 d6 生命骰，随后由主持人发起长休。
5. 手机升级表单选择 Cleric，勾选 3 个戏法与 4 个准备法术，其中 Detect Magic 已由 Wizard 准备。在浏览器确认升级，然后在桌面核对 Wizard 1 / Cleric 1 和升级记录。
6. 打开 `/credits`，确认 SRD 5.2.1 与 CC-BY-4.0 署名显示。

巡检发现空视口中心会生成一个没有目标的模板，随后活动请求被拒绝。圆形模板现在优先以地图已选棋子为中心，并在发出请求前在模板没有覆盖角色时提示玩家。兼职测试也发现跨职业或同职业重选时，旧法术别名与内容包引用可能指向同一法术，造成升级失败。升级现在以统一的法术标识合并人物目录，各职业仍保留独立准备记录。

| 视口 | 截图 |
| --- | --- |
| 桌面 | [团内地图](desktop-map.png) |
| 手机 | [团内地图](phone-map.png) |
| 桌面 | [模板施法与豁免](desktop-template-save.png) |
| 手机 | [模板施法与豁免](phone-template-save.png) |
| 手机 | [专注豁免请求](phone-concentration-save.png) |
| 手机 | [短休花费生命骰](../p5-creation/runtime-actions.png) |
| 桌面 | [已保存的兼职升级](desktop-multiclass.png) |
