# 形态首版实施与验收记录

依据[设计规格 v1.4](<CHARACTER-FORMS.md>)及最新试玩反馈完成本地修订：6经典+A批6形态，共12项可选；B批6项保留planned。注册、战斗、界面、联机、CPU与成绩元数据已接通。

## 可用内容

| 形态 | 下招 | 终极 |
|---|---|---|
| 荆棘女王 | 寄生种子 | 蔷薇囚庭 |
| 爆破工兵 | 遥控桃雷 | 连环拆楼 |
| 废铁堡垒 | 桶盖架盾 | 压缩机处刑 |
| 双倍浓缩 | 瞬步回杯 | 三段提神 |
| 磁极核心 | 磁力束缚 | 磁极冲撞 |
| 御剑宗师 | 回旋护剑 | 剑阵归宗 |

- 本地/联机/CPU按角色选择形态，形态与皮肤独立；准备状态随形态变更失效。HUD显示技能名称、续段状态、剩余资源和窗口。
- 保留modern及classic输入；下招与终极独立续段。磁极Q锁向200ms后，覆盖前方250、上下80，施加1400ms禁锢，R冲撞接终点径向击退。
- 装置可拆除并跟随平台；同帧拆除先于输出，弹体从枪口起统一比较人物、装置和地形；第三人可打断堡垒抓取；回杯先结算原位置有效伤害。
- 终极分段共享命中预算、限定末段倍率且攻防均不自充能；死亡、决胜和重置清理技能状态。序列化快照v4、协议glorton-online-11；旧客户端需同步更新。
- 原版动作贴图叠加程序化挂件、独立特写纹样、装置归属/生命/预警、冲击特效与形态音效。基础教程保持经典，主页新增形态试用。
- CPU遵循同一语义输入，处理遥控爆区、护剑保留、来弹架盾、无距离限制的可达回撤、磁锁与安全冲撞；耐力CPU从已启用形态确定性抽取。
- 耐力开局冻结可选form，结算/历史/总榜显示并兼容旧记录。计分公式、endurance-v3/global-v2保留。

## v1.4普攻御剑与无地形终极

- 最终1839项逻辑测试、类型检查和生产构建通过：[验收记录](<artifacts/forms/sword-terrain-release/result.json>)。协议11双客户端同步与重连通过，共同权威帧250快照一致。

- Q护剑持续6秒，到期消散；普通拳、跑拳、空中拳和上勾拳每次起手发射一柄。R剩余护剑同样随普攻逐柄射出，保留手动成对放剑。
- 飞剑射程600，飞行寿命1500ms；普攻本身不被替换，最后一柄强化和终极不自充能保持。CPU也使用普攻远射。
- 桃子R三爆、草莓R花园直接在施放位置前方展开：空中无需落脚点，不裁剪短平台范围，不被墙体吞掉或遮挡伤害。只放开这两种终极的地形限制。
- 页面验收包含Q存续5秒后真实键盘普攻、550距离命中、R发射后剩5剑、两种R隔墙和空中展开，以及1375×825与390×844布局：[结果](<artifacts/forms/sword-terrain-live/result.json>)。
- [普攻带剑](<artifacts/forms/sword-terrain-live/basic-launch.png>) · [远距命中](<artifacts/forms/sword-terrain-live/long-range-hit.png>) · [R剩余剑](<artifacts/forms/sword-terrain-live/ultimate-basic-five-left.png>) · [空中三爆](<artifacts/forms/sword-terrain-live/demolition-air.png>) · [空中花园](<artifacts/forms/sword-terrain-live/thorn_queen-air.png>)。

## v1.3试玩修订与验收（历史）

- 盾反前方150×110反击范围、55减免预算；显示蓄能、覆盖和反击冲击波。
- 桃子R三段12/12/24基础伤害，前两爆推向下一爆点，连续模拟无需重置目标即可三次命中；游戏原有连击倍率仍生效。
- 草莓Q附700ms禁锢；花园避开实体墙并在末段覆盖全域；空中种子侧碰和顶碰改为落在同侧，继续生长。
- 咖啡二段回返取消距离与AI距离门槛，仍检查残影期限和实体墙路径。
- 磁铁Q900ms禁锢衔接R冲撞；上下70的受控目标可被冲撞捕捉，墙体截停后外爆，后续受击打断。
- 御剑护剑48范围接触4伤，每目标400ms间隔、单次施放最多3次；主动剑组和环绕独立预算，终极均无攻防充能。
- 形态试用默认无冷却开关保持可用；六角色挂件使用独立本体边界。
- 1819/1819逻辑回归、TypeScript检查和生产构建通过：[隔离验收](<artifacts/forms/rework-final/result.json>)。
- 当前页面1375×825、390×844、320×844验证六角色、禁锢、远距返回、三爆、盾反命中、Q接R、环绕伤害，无控制台错误：[页面验收](<artifacts/forms/rework/result.json>)。
- 新版临时Worker双端输入传播与重连通过，共同权威帧248快照一致、最终双端273帧：[联机验收](<artifacts/forms/network/result.json>)。
- 旧版枪口拦截测试显式隔离新加的环绕装置伤害，原拦截优先级断言保持。
- [盾反范围](<artifacts/forms/rework/scrap_fortress-guard.png>) · [三爆终结](<artifacts/forms/rework/demolition-blast-3.png>) · [全域花园](<artifacts/forms/rework/thorn_queen-garden-final.png>) · [磁锁](<artifacts/forms/rework/magnetic_core-lock.png>) · [冲撞终结](<artifacts/forms/rework/magnetic_core-burst.png>) · [护剑伤害](<artifacts/forms/rework/sword_master-orbit.png>)。

## 首版验证证据（历史）

- 基线1707项通过：[基线结果](<artifacts/forms/baseline/result.json>)。
- 最终1791/1791逻辑测试通过，TypeScript和Vite生产构建通过：[终验结果](<artifacts/forms/verified/result.json>)、[完整测试日志](<artifacts/forms/verified/logic.log>)。
- 隔离方式：临时复制源码/配置/资源，清除外部服务环境，数据库仅合成SQLite内存实例；保留真实工作区和业务数据。
- 四人同形态组队在延迟、乱序确认、JSON恢复和快照修正后与权威状态一致；两步长技能及经典行为回归通过。
- 六形态各四人CPU连续3600帧：模拟耗时141–262ms、装置峰值1–8、施放记录峰值4–6、快照峰值9930–12793字节。此为本机无渲染逻辑样本，不代表浏览器FPS或平衡性结论。
- 实际页面：http://127.0.0.1:5173/。独立无头浏览器验证1375×825、390×844、844×390、320×740，检查六种下招/终极、选角、HUD、特写与布局。真实触屏点按验证双通道续段、pointercancel无幽灵输入；无横向溢出和控制台错误。[页面结果](<artifacts/forms/live/result.json>)。
- 独立临时Worker8796与两端实际页面验证成员/CPU形态、准备失效、刷新重入、技能传播和战斗中重连；共同权威帧248的网络JSON快照完全一致，最终两端272帧、v4、2个装置。[联机结果](<artifacts/forms/network/result.json>)。
- 榜单用拦截API的合成新旧记录验证1375×844和390×844，展开明细正常、无溢出和控制台错误：[榜单结果](<artifacts/forms/board/result.json>)。

## 截图

[荆棘特写](<artifacts/forms/live/thorn_queen-cinematic.png>) · [爆破预警](<artifacts/forms/live/demolition-ultimate.png>) · [堡垒架盾](<artifacts/forms/live/scrap_fortress-down.png>) · [磁极方向](<artifacts/forms/live/magnetic_core-down.png>) · [御剑资源](<artifacts/forms/live/sword_master-ultimate.png>) · [手机独立续段](<artifacts/forms/live/touch-independent-channels.png>) · [横屏布局](<artifacts/forms/live/battle-844x390.png>) · [联机实战](<artifacts/forms/network/match-host.png>) · [手机榜单](<artifacts/forms/board/board-390.png>)。

## 发布边界

本次交付为本地代码与验收，不包含部署、推送或真实数据库迁移。[0005形态元数据迁移](<migrations/0005_form_metadata.sql>)仅新增默认classic的列，已在合成历史库验证；发布新Worker前应在对应环境按既有迁移流程应用。旧协议客户端应同步更新。

数值使用规格首轮参数；短程逻辑/交互验收不证明长期耐力得分上限与竞技平衡。若后续试玩确认显著改变上限，按规格升排行榜规则版本隔离。

保留用户原有图集和渲染优化。自动提交登记工具返回Git检查失败而跳过，因此未产生自动提交；未用全仓提交替代。

## 重放

```powershell
node scripts/verify-forms-isolated.mjs verified-replay
node scripts/check-forms-live.mjs
node scripts/check-forms-rework.mjs
node scripts/check-trial-cooldown.mjs
node scripts/verify-forms-network.mjs
node scripts/check-forms-board-live.mjs
```

页面脚本需要当前游戏开发服务5173可用；网络脚本自行创建并清理临时Worker，默认业务API被合成响应隔离。
