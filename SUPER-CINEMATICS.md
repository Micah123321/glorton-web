# 超级技特写与时停

最终约定：六角色超级技成功释放时，播放各自特写与音效，并暂停全场0.5秒。

- 草莓：粉色放射光束与激光声。蜜桃：橙色火箭轨迹与发射声。圆球：青色闪电与雷鸣。
- 垃圾桶：紫色虚空环与低沉气流。咖啡：暖色蒸汽与重低音冲击。茄子：紫色剑阵与专属高频破空合成声（原Woosh片段不足半秒，使用固定500ms合成音）。
- 特写使用原角色图像，按施放朝向镜像，支持同时多角色分条展示；实际技能名称跟随当前规则。
- 时停冻结角色、弹道、平台、伤害处理、冷却、比赛计时与镜头跟随。只更新特写计时；特写结束后恢复模拟。手动暂停也暂停特写。
- 时停状态参与快照，回滚恢复一致；迟到出现的特写会补播专属音效，同一场同一施放去重。普通射击声音保留。
- 音效500ms，6ms淡入、12ms淡出，支持静音/暂停/退出清理；音频调度与回退有假WebAudio测试，实际浏览器确认解码和播放调度，本轮未作人工听音评价。

## 验证

80项专项逻辑、音频、快照、回滚和输入测试及类型检查通过；生产构建通过。实际页面http://127.0.0.1:5173/验证桌面1440×1000、手机390×844、六角色、双人同时、CPU自主释放，逐步断言500ms冻结与恢复。10场实际页面测试及14项浏览器操作回归均通过，无控制台错误、资源缺失或横向溢出。并行入口修改已由其所属任务恢复，本轮保留了其改动。恢复后的当前源码再次通过80项专项、类型检查和生产构建，最新快照为 /var/tmp/glorton-super-cinematic-UWC5GI，记录见[当前源码日志](artifacts/super-cinematic/focused/verification.log)。14项操作回归的完整结果保留在isolated/verification.log。

[实际页面结果](artifacts/super-cinematic/live/results.json) · [隔离日志](artifacts/super-cinematic/isolated/verification.log) · [手机特写](artifacts/super-cinematic/live/strawberry-390-cutin.png) · [双人同时特写](artifacts/super-cinematic/live/peach-1440-both-cutin.png)。

现有旧剑雨/平射测试在移除本轮特写触发的独立基线中仍有45项失败（378项中333通过），记录于[基线日志](artifacts/super-cinematic/baseline/verification.log)。本轮保留并行剑雨修改，使用本任务专项测试验收，不宣称全仓测试通过。
