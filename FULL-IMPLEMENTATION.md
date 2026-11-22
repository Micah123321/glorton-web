# 完整复刻实施契约

状态：完整内容已实现并通过验收（112项逻辑/17项浏览器，164文件哈希一致）；2026-11-22用户明确要求完整实现并启用持续goal。保留60Hz和已验证原音乐。完成标准是实际可玩及隔离回归/截图通过，不能仅凭角色选项或模式按钮标记完成。

## 共享接口（各代理按此兼容，新增信息优先可选字段）

- CharacterId: strawberry | peach | trash | coffee | default | aubergine。
- StageId: rooftop | mogadishu | b52 | space。
- Mode: solo | versus | tutorial | endurance。
- MatchConfig保持旧mode/characters/stocks/seed，同时支持characters:CharacterId[]（2-4）、stage?:StageId、ai?:boolean[]、aiLevels?:number[]、skins?:string[]、teams?:number[]、rule?:'stock'|'time'、timeLimitMs?:number、itemFrequency?:number(0-5)。默认兼容旧2人屋顶无道具配置。
- Fighter增skin?:string、team?:number、score?:number、heldItem?:ItemKind|null、starMs?:number；旧字段保留。
- ArenaEngine.fighters为Fighter[]，step接受ControlInput[]（缺项idle），公开platforms、projectiles、effects、events、timeMs、phase、winner、paused、countdownMs；新增items、remainingMs、enduranceLevel、enduranceKills、tutorialStep可按需公开。
- Stage模块保留platformsAt(timeMs,stage='rooftop')与SPAWNS兼容；新增STAGES[StageId]含name/description/bounds/cameraBounds/spawns，getStage(stage)；各关平台几何有原二进制证据，不编造地图只换背景。
- Projectile.kind扩展bullet|rocket|energy|poop|pencil|garbage；可选power/damage/gravity用于不同弹体。
- ItemKind=mine|grenade|star（以原ItemGen/Star证据区分生成与特殊机制），Item实体id/kind/x/y/vx/vy/owner:number|null/ageMs/armed/heldBy:number|null等可选扩展。拳击拾取/投掷沿原规则；AI也能操作。
- 皮肤颜色沿原Colors枚举；配色与团队独立。原素材导出由主代理负责，渲染先不假定不存在的资源。

## 独占责任

1. 内核代理：src/game/model.ts、engine.ts、engine.test.ts、新角色/道具逻辑模块；读取但不修改stage/art/scene/main/input。
2. 地图代理：src/game/stage.ts、stage.test.ts、stage-data.json，以及自己的研究脚本；不得修改model/engine/render。
3. 主代理：原素材导出、art/scene/audio、前端整合、测试和最终验收。
4. 前端代理将在接口固定后派发，独占main/input/styles与前端测试。

## 验收清单

- 六角色各地面/跑/空中/上拳、特殊与上特殊、背摔、防御闪避、死亡/出生动画可触发；各特殊非同一换皮攻击。
- 四关独立几何/平台/边界/出生点、对应背景/音乐与场景特效。
- 2-4玩家可配置人类/CPU、配色、难度、队伍；同键盘独立改键。
- 道具生成/拾取/投掷/落地/引爆/归属可验证。
- 股票命数、计时积分、耐力换敌升级/记录、教学步骤进度与退出完整闭环。
- 原美术素材逐帧导出/映射，HUD/菜单接近原版，60Hz渲染；素材缺失不静默当完成。
- 所有测试在已有WSL Debian bubblewrap独立副本运行，不直接跑宿主测试、不桌面控制。主代理统一执行，子代理可静态类型检查。

## 已知基础

旧版47逻辑+8浏览器测试通过；核心弹体相对运动扫掠、枪口近距离覆盖、背摔同步处理应保留。无Git仓库，自动提交跳过，不初始化全仓。
