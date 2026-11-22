# 还原差距审计

审计日期：2026-11-22。依据限定文件的静态代码与既有官方 SWF 分析；没有运行游戏、截图、测试或桌面操控。仅新增本报告。行号为读取时快照，其他代理正在改动实现，结论需在合并后复核。原 AS 是反编译参考；官方二进制证据与近似推导分别注明。不计算还原百分比。

## 1 已确定差异

| 范围 | 原版证据 | 当前实现及差距 |
|---|---|---|
| 角色 | [as4b.as:61](<../glorton-research/reference-code/as4b.as:61>)：六个角色类 | [main.ts:28](<./src/main.ts:28>) 只呈现草莓、蜜桃；Trash/Coffee/Default/Aubergine 尚未纳入。属于设计切片，完整复刻仍有内容差距。 |
| 地图 | [as4b.as:60](<../glorton-research/reference-code/as4b.as:60>)：Rooftop/Mogadishu/B52/Space | [main.ts:30](<./src/main.ts:30>) 只有屋顶卡；另外三图未纳入。 |
| 道具 | [as10b.as:332](<../glorton-research/reference-code/as10b.as:332>) 初始化 Mine/Grenade；[ItemGen.as:7](<../glorton-research/reference-code/ItemGen.as:7>) 频率与生成器 | [main.ts:30](<./src/main.ts:30>) 明示无道具；[engine.ts:26](<./src/game/engine.ts:26>) 现有对局对象只有角色/投射物/效果。首版主动关闭，完整复刻仍缺道具系统。 |
| 人数 | [as4b.as:66](<../glorton-research/reference-code/as4b.as:66>) 四电脑演示，四份按键配置见同文件4–7行 | [main.ts:28](<./src/main.ts:28>) 固定两选人槽；[engine.ts:60](<./src/game/engine.ts:60>) 输入二元组。四人未纳入。 |
| 模式/菜单 | [as451b.as:3](<../glorton-research/reference-code/as451b.as:3>) tutorial、[as453b.as:3](<../glorton-research/reference-code/as453b.as:3>) endurance、[as454b.as:3](<../glorton-research/reference-code/as454b.as:3>) oneonone、[as455b.as:3](<../glorton-research/reference-code/as455b.as:3>) quick、[as456b.as:3](<../glorton-research/reference-code/as456b.as:3>) vsmode；[as462b.as:3](<../glorton-research/reference-code/as462b.as:3>) time/stock 切换 | [main.ts:27](<./src/main.ts:27>) 主页只有单人/双人；[main.ts:34](<./src/main.ts:34>) 固定3命。教程、耐力、计时和原菜单演示流程未实现。3命是项目默认，不能称为原版默认。 |
| 外观与动画 | 官方动作摘要 [design-data.json:128](<../glorton-research/design-data.json:128>)：普通拳符号416/7帧，跑拳459/13帧；蜜桃497/7帧、549/13帧见[design-data.json:184](<../glorton-research/design-data.json:184>) | [art.ts:9](<./src/game/art.ts:9>) 手工 Path2D 图形；[art.ts:135](<./src/game/art.ts:135>) 普通拳/跑拳/空中拳共享摆动公式；[art.ts:121](<./src/game/art.ts:121>) 待机/跑步用正弦。动作类别存在，但不是原时间轴姿态。 |
| 镜头 | [VCamera.as:45](<../glorton-research/reference-code/VCamera.as:45>) 使用对象 getRect，59行各方向扩50；77行位置和宽高每步差值1/5 | [scene.ts:139](<./src/game/scene.ts:139>) 只用脚点与固定51高度，横纵边距146/138，缩放限制0.69–1.47，拉远/拉近速度不同；目标、缩放限制、缓动均与参考实现不同。 |
| 背景 | [VCamera.as:101](<../glorton-research/reference-code/VCamera.as:101>) 单 Backdrop 按 x/2、y/2定位并随相机尺度重算尺寸 | [scene.ts:22](<./src/game/scene.ts:22>) 自绘天空与城市；149行两层独立0.10/0.23视差且固定绘制尺寸。背景变换明确不同；原素材视觉相似程度未实测。 |
| HUD | [OSD.as:22](<../glorton-research/reference-code/OSD.as:22>) OSDDamage 位于(150*i+60,340)，支持队伍着色，48行区分非stock规则 | [main.ts:31](<./src/main.ts:31>) DOM双人HUD与自绘头像；[main.ts:36](<./src/main.ts:36>) 固定三个命数图标。原四人/计时HUD及队伍显示未覆盖；CSS不在读取范围，像素布局不作判断。 |
| 出生 | [Fighter.as:108](<../glorton-research/reference-code/Fighter.as:108>) Spawn1/2动画控制显隐和控制权，3000ms无敌 | [engine.ts:538](<./src/game/engine.ts:538>) 固定出生点减65、600ms锁定；[art.ts:125](<./src/game/art.ts:125>) 单姿态，149行透明闪烁。无敌时长已有对应，出生流程是近似替代。 |
| AI | [AIControl.as:51](<../glorton-research/reference-code/AIControl.as:51>) 世界碰撞/J帮助区、[AIControl.as:79](<../glorton-research/reference-code/AIControl.as:79>) 目标评分、108行按Level排队延迟 | [engine.ts:563](<./src/game/engine.ts:563>) 固定屋顶范围与单目标阈值策略；不是原AI控制器。当前仅两人，目标评分缺口不影响一对一选择，但寻路/反应节奏有差异。 |
| 倒地恢复 | [Fighter.as:160](<../glorton-research/reference-code/Fighter.as:160>) 起身攻击门槛按伤害×10；624行自然恢复按 TimeKo>DamageAmnt | [engine.ts:158](<./src/game/engine.ts:158>) 起身攻击固定150ms，自然恢复clamp(伤害×10,300,1800)，另加150ms无敌。与参考门槛明确不同；反编译状态语义仍需运行校准。 |
| 上击触发 | [Fighter.as:180](<../glorton-research/reference-code/Fighter.as:180>) punchUp仅地面且水平速度为0才触发 | [engine.ts:220](<./src/game/engine.ts:220>) upModifier直接选择uppercut，没有该地面/静止门槛。可在空中/跑动触发出原分支之外的上击。 |

## 2 近似或未验证

| 范围 | 已有依据及限制 |
|---|---|
| 绘制大小/碰撞 | [art.ts:144](<./src/game/art.ts:144>) FIGHTER_SCALE=.75，148行局部上移37；[engine.ts:11](<./src/game/engine.ts:11>) 碰撞固定28×40。普通中立鞋底局部约38，经(-37)平移和.75缩放后约在脚点+0.75；冠顶约-53.25，绘制比40高碰撞框高约13。这能解释画面与命中范围不完全一致，但原版使用HitTester并区分still/thrown（[Fighter.as:609](<../glorton-research/reference-code/Fighter.as:609>)），缺原素材准确包围盒，不能断言必须放大或缩小多少。 |
| 动画帧与有效窗口 | [design-data.json:128](<../glorton-research/design-data.json:128>) 已有动作总帧数；[engine.ts:14](<./src/game/engine.ts:14>) 保留多个总长度与30fps动作时间；18行WINDOWS自注明 authored。总帧数相同不代表命中窗口或姿态相同；原普通近战还依赖世界碰撞/嵌套动作边界，尚未校准。 |
| 移动/跳跃 | [Fighter.as:351](<../glorton-research/reference-code/Fighter.as:351>) Move、389行Jump、493行Gravitron；官方函数偏移见[design-data.json:353](<../glorton-research/design-data.json:353>)。[engine.ts:186](<./src/game/engine.ts:186>) 对应8×speed、0.7衰减、快落8、跳跃-9及二段跳vy>=-3；244行空中拳抬升也有对应。静态常量吻合，实际调度/插值/平台碰撞手感尚未运行核验。 |
| 伤害/击飞 | [Fighter.as:243](<../glorton-research/reference-code/Fighter.as:243>) Combo伤害，281行对数击飞；官方函数Damage偏移1130374、Throw偏移1131305见[design-data.json:327](<../glorton-research/design-data.json:327>)。[engine.ts:420](<./src/game/engine.ts:420>) 与433行对应公式及顺序。不能将整套伤害系统判为未还原；范围、窗口、击停及撞墙/倒地结果仍属近似。 |
| 防御/闪避 | [Fighter.as:224](<../glorton-research/reference-code/Fighter.as:224>) 与263行分开Damage/Throw门槛；[engine.ts:94](<./src/game/engine.ts:94>) 已有-.2/+.1，414行扣damage/5，411行闪避免疫。[art.ts:156](<./src/game/art.ts:156>) 半径23+11×shield/100在空盾仍保留23；原[Fighter.as:555](<../glorton-research/reference-code/Fighter.as:555>) 直接用ShieldSize缩放盾MovieClip，视觉收缩曲线不同，原资产半径未知。破盾400ms为当前实现，尚缺原版对应证据。 |
| 蜜桃弹道/发射点 | [PeachPlayer.as:102](<../glorton-research/reference-code/PeachPlayer.as:102>) 第5帧子弹与>14帧火箭；135行读rocket位置/旋转并算速度15。[engine.ts:361](<./src/game/engine.ts:361>) 时机对应，但367行固定发射点与(9,12)速度、左右对称；[art.ts:140](<./src/game/art.ts:140>) 第7帧就把枪转52度，与第15帧实际发射脱节。原第15帧旋转尚未核定，不能把(9,12)直接判成错误速度。 |
| 屋顶几何/运动 | [design-data.json:5](<../glorton-research/design-data.json:5>) Fixed1及其他区域是包围盒近似，[design-data.json:272](<../glorton-research/design-data.json:272>) Moving4有350条更新；[engine.ts:133](<./src/game/engine.ts:133>) 支持平台携带和回绕脱离。stage实现不在授权读取范围，未审其轨迹、几何与相位，不宣称已精确复原或不存在运动。 |
| 同角色辨识 | [main.ts:28](<./src/main.ts:28>) 文案宣称同角色以颜色区分；[art.ts:145](<./src/game/art.ts:145>) drawFighter没有按id变更身体配色，[scene.ts:156](<./src/game/scene.ts:156>) 仅P1/P2文字/箭头不同。可确定身体沿用同一色板，原角色队伍染色细节尚未核验。 |
| 音频（进行中） | 原[as4b.as:30](<../glorton-research/reference-code/as4b.as:30>) 注册随机拳声/爆炸声与Rooftop、MenuMusic等音乐；[Snd.as:26](<../glorton-research/reference-code/Snd.as:26>) 支持循环和多变体随机。用户确认目前已有简单合成SFX、暂无音乐，主代理正在提取原SWF音频并接入。[main.ts:35](<./src/main.ts:35>) 有战斗事件audio.play调用。此处只列待验收：原音色、随机变体、菜单/屋顶循环及切场停止；不列作最终失败。audio模块未获读取授权。 |
| 60Hz（进行中） | 原IntTime25ms与30fps时间轴是两层证据（[design-data.json:240](<../glorton-research/design-data.json:240>)）；主代理和另一agent正在改造真实60Hz。旧代码的25ms步进与绘制抖动不列作本轮最终失败；合并后只核对速度、动作帧、输入50ms窗口是否保持，不因渲染60Hz改变原动作30fps时长。 |

## 本轮最值得优先修复的4点

1. **相机目标与缩放曲线**：按[VCamera.as:45](<../glorton-research/reference-code/VCamera.as:45>) 的实际角色矩形加四周50，先统一宽高/取景目标；再将每25ms差值1/5换为连续时间等价 k=1-(4/5)^(dt/25)。当前[scene.ts:140](<./src/game/scene.ts:140>) 的1.47上限是额外限制，会限制近身放大；需把“还原模式”与自选舒适缩放分开。单改镜头即可影响角色大小、近身压迫感和追击视野，无需改物理。静态差异确定，实际效果需主代理验收。
2. **动作视觉按独立总帧归一化**：[art.ts:133](<./src/game/art.ts:133>) 对7/11/13帧拳统一使用(fr+1)/9，导致长动作后段swing归零而普通拳末帧仍有余量；拆开普通拳/跑拳/空中拳的蓄力、伸展、收回曲线，并使伸展与WINDOWS对应。原符号416/459、497/549已有独立总帧证据；这一轮能消除明确的代码内部时序错位，但新曲线仍须称为近似，不能冒称逐帧原作姿态。
3. **修正上击地面/静止门槛**：[engine.ts:220](<./src/game/engine.ts:220>) 在upModifier时检查grounded和水平速度，遵循[Fighter.as:180](<../glorton-research/reference-code/Fighter.as:180>)；不满足时按原规则不发动punchUp，避免把空中/跑动上方向组合当另一套强攻击。改动小，直接影响输入与连招；与60Hz代理先协调独占修改。
4. **倒地恢复门槛分离**：[engine.ts:158](<./src/game/engine.ts:158>) 将起身攻击150ms常量与自然恢复clamp分开记账，对照[Fighter.as:160](<../glorton-research/reference-code/Fighter.as:160>)、624行按伤害推导不同门槛；不要继续把两者共用伤害×10逻辑。属于参考AS确定差异，但应保留开关或独立数据常量，原状态/计时顺序的运行复核后再称精准还原。

**不建议本轮盲改**：没有原角色包围盒与屏幕对照就把.75改成另一数字；没有原火箭发射帧矩阵就改(9,12)；为补内容而同时加入四角色/三地图。它们会把未经证实的视觉印象变成新参数。

## 验证与交接

本轮验证仅为静态证据交叉核对与报告写入核对，没有执行测试。研究资料实际位于glorton-research，初始尝试web根下同名资料为不存在，随后读取了指定研究目录的同名文件。没有扩读model/stage/audio/CSS，没有写入实现、提交或控制桌面。报告覆盖完整内容差距与当前双角色屋顶体验差距；后者优先处理镜头、动作视觉、上击门槛、倒地门槛。进行中的60Hz/原音频以合并后验收状态为准。
