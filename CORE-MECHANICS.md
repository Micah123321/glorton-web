# 四项核心机制修复

2026-11-25，本地实现，未发布。

- 自然倒地clamp(damage*10,300,1400)ms；100ms可起身反击、180ms无敌；支持提前点按及落地同帧输入，暂停和重生清空请求。
- W+J地面刹停上勾拳，空中airPunch，允许双跳时保留跳跃意图；已消费组合键松开W不会覆盖攻击缓存。
- Mogadishu boom每角色500ms冷却；跳过无敌、闪避、无敌星、虚空、出生目标；不影响风区。
- AI实际选择盾后持续240+level*5ms，不因决策冷却松盾；盾破、受击、离地取消；放盾硬直期间不预支防御时长。新增状态包含于JSON快照，snapshot版本3，online协议4（并行代码可能继续更新）。

最终专项隔离快照 /var/tmp/glorton-online-lFrbUr，133项全部通过：core-mechanics/input/snapshot/netcode/online-protocol/worker rooms。其中core-mechanics72项，覆盖25ms与60Hz、真实落地、真实组合键、命中保护过期、爆炸限频和免疫、AI选择后持续护盾、暂停重生和JSON恢复。另4条旧引擎倒地/连跳聚焦测试通过。日志 artifacts/core-mechanics/core/verification.log。

实际页面 http://127.0.0.1:5173/，早期实现版本桌面1375x825实际键盘下落反击、跑动/空中W+J、CPU持续护盾全部通过，无控制台错误；已查看截图 artifacts/core-mechanics/live/getup-counter.png、cpu-held-shield.png。后续页面并行修改期间复验因教程等待超时未完成，早期截图不是最终整页验收证明。

整体验证限制：其他并行页面改动数次捕获未完整引用；prepareLesson之后已补齐；最新完整构建检查被presentation/scene新增suddenDeath类型不兼容阻断（ArenaEngine的SuddenDeathState|null与MatchStatusSource的boolean|undefined不匹配），快照/var/tmp/glorton-online-H2dlav。另一次扩展471项测试469通过、2失败，因并行修改锁定首波后的剑雨方向，已不符合上一轮game-feel测试的后续波转向预期；保留并行规则，不回退。旧Mogadishu环境击杀归属测试同样与并行归属保留规则不符。本轮没有宣称全量测试/最终浏览器/生产构建通过，也没有发布或提交。
