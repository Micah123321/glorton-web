# 渲染与资源优化验收记录

本次处理静态审计中列出的资源、动画、Canvas、HUD、快照和资源生命周期问题。实现采用原生 Canvas 2D 宿主替换 Phaser；WebGL 是另一条架构路线，本次没有同时引入第二套渲染后端。工作区原有及并发的战斗规则、教学和联机 CPU 功能修改已保留。

## 实际资源结果

MB 为十进制。RGBA 展开量按纹理宽 × 高 × 4 计算，不是浏览器进程或 GPU 的实测占用，也不包含所有画布、浏览器缓存和音频。

| 图集加载场景 | 下载优化前 → 后 | RGBA 优化前 → 后 | 页数优化前 → 后 |
| --- | --- | --- | --- |
| 普通双人 | 19.21 → 6.16 MB | 257.95 → 75.79 MB | 17 → 7 |
| 四人 | 29.11 → 12.15 MB | 371.20 → 124.88 MB | 23 → 14 |
| 耐久 | 28.62 → 21.98 MB | 329.25 → 192.13 MB | 22 → 21 |
| 全部角色、皮肤和弹体 | 58.03 → 42.98 MB | 757.07 → 346.79 MB | 49 → 34 |

图集按公共特效、角色皮肤和所属弹体重新打包为无损 WebP；Star 按设置加载，删除未用 Spawn2 和重复变体。6,704 帧验证了 RGBA、几何及关键元数据等价，重建产物可复现。证据：[图集校验报告](<E:/code/game/glorton-web/.verification/render-assets-report.json>)。

B52 原始 833 符号并非单张平移图片，而是三个独立图层。现在使用三张子层纹理与连续周期平移，常驻 RGBA 估算 56.80 → 6.75 MiB。原来 18 帧循环的硬重置、微小纵向漂移和远侧空白作了明确修正，因此连续版没有宣称与旧循环逐像素相同。18 帧矢量重构为零误差；纹理重构 MAE 最大 0.243/255，周期边界和空间接缝检查通过。证据：[场景重构报告](<E:/code/game/glorton-web/public/original/scenes/verification.json>)。

## 已落地改动

- 原生不透明 Canvas 宿主替换 Phaser，包括销毁、可见性和尺寸更新。30/60/120 FPS 或跟随屏幕只限制绘制，模拟、输入及网络仍持续推进。
- 资源加载失败可重试；退出取消在途请求、关闭 Bitmap、清除旧帧引用；纹理按当前阵容保留。解码就绪全局共享，删除临时小画布和按上下文重复预热。
- 场景裁掉透明边、无损压缩、背景按可见源矩形绘制；Space 随实际 backing scale 调整背景。场景切换释放缓存；背景重载保留旧图直到新图完成，旧请求不覆盖新请求。
- 静态底层在预算允许时烘焙；屋顶等稀疏场景使用稳定视口缓存，最多 4,194,304 像素。镜头移动、尺寸或密度改变时失效，避免烘焙整个巨大包围盒。900×600 屋顶视口实际缓存 540,000 像素；固定视口样本与原始逐层绘制的 RGBA 像素差为零。
- Projectile 使用真实帧数和插值年龄；rotation 按最短角路径插值；spawn/void 计时处理生命周期跳变；本地回滚和远端首帧保持角色渲染身份。
- 视口裁剪采用保守边界；屏幕空间标识、四队离屏指示、批量电光路径、缓存咖啡光晕和演出背景；星光去掉每角色模糊阴影；保留半透明重叠的叠加效果。
- HUD 缓存节点、只更新变化值，联机路径节流；快照改用显式结构复制并保留可选字段与共享 volley 关系；保留诊断环形缓冲，区分实际绘制帧与暂停跳过。
- 修复独立审计发现的两个问题：回滚后本地渲染对象变化；暂停加载失败后错误文字未重绘。

## 验证

[隔离渲染回归日志](<E:/code/game/glorton-web/.verification/render-isolated/results.log>)：113/113 通过，类型检查和生产构建通过。隔离使用 WSL bwrap、临时副本与合成状态，不挂载宿主用户目录或真实存储，不访问外网。该版本 JS 构建产物 268.43 kB，gzip 95.35 kB；包含工作区已有其他功能。

[页面验证结果](<E:/code/game/glorton-web/.verification/render-after/results.json>)：实际游戏 URL http://127.0.0.1:5173。桌面 Rooftop/B52 1440×1000，Space 2560×1440 全屏，Mogadishu 390×844、DPR 3。检查画质、30/60/120 帧限制、暂停/恢复、退出、控制台和横向溢出；实际画布包含 900×600 和 2560×1359。四场景资源缺失及在途数均为零，退出后角色和场景缓存归零。截图已查看：[屋顶](<E:/code/game/glorton-web/.verification/render-after/rooftop-1440.png>)、[B52](<E:/code/game/glorton-web/.verification/render-after/b52-1440.png>)、[Space](<E:/code/game/glorton-web/.verification/render-after/space-2560.png>)、[手机](<E:/code/game/glorton-web/.verification/render-after/mogadishu-390.png>)。

[角色与竞态验证结果](<E:/code/game/glorton-web/.verification/render-stress/results.json>)：六角色、四皮肤、动作/持物/盾、双超级技演出；慢加载中退出后换角色与地图重入，迟到请求不污染新局，最终 textures/pending/images/imageLoads/bakes 全归零，页面错误为空。截图：[全皮肤](<E:/code/game/glorton-web/.verification/render-stress/characters-all-skins.png>)、[桌面双演出](<E:/code/game/glorton-web/.verification/render-stress/super-cinematics-desktop.png>)、[手机双演出](<E:/code/game/glorton-web/.verification/render-stress/super-cinematics-phone.png>)。

隔离 Worker 真实联机：双人、四人、手机、错误码、网络抖动、重连、追帧、60 ms RTT、CPU 压力下连续点击等 9 项通过；远端连续转向测试首次出拳延迟正好 140 ms，触及原有 <140 ms 阈值，单项复测通过，未放宽阈值。证据：[联机运行日志](<E:/code/game/glorton-web/artifacts/online-verification/smooth/verification.log>)、[远端复测日志](<E:/code/game/glorton-web/artifacts/online-verification/remote/verification.log>)。

## 未通过项与结论边界

最新全量逻辑回归为 1,542 项，1,207 通过、335 失败，不能称为全仓验收通过。失败集中于 balance、engine、rain-duration、super-balance、super-buff、super-knockback、super-specials、sword-rain 和 p3-mechanics 的战斗规则断言；期间工作区存在并发修改的伤害、护盾、开局冷却和突然死亡规则。仅修正了与本次快照验证相关的施法前置状态及类型兼容，未回退这些规则或批量改写其期望值。证据：[全量失败日志](<E:/code/game/glorton-web/artifacts/online-verification/focused/verification.log>)。这些结果不应被简化为已证明全部与本次改动无关。

paintP95 是 Canvas 同步提交耗时，无头 Chrome 的 rAF 也不代表真实显示器刷新率；当前数据不足以宣称 GPU 提升或固定百分比帧率收益。移动端覆盖为浏览器模拟，尚无物理手机耗电与长时 GPU/内存分析。

本次没有部署或推送。自动提交登记因 Git 检查失败而跳过，工作区修改保留。
