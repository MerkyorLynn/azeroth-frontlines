# 维护指南

## V47 / v0.13 首关节奏与好友房热身

先运行 `npm run build` 和 `npm run build:pvp`，再运行 `npm run qa:v47`。沿用 V41 的 6 图锁步摘要与 V38 主堡 52 秒保护窗口。仅战役首关使用敌前哨 980 生命、标准开局 5.5 费及前 45 秒每费 1.85 秒（疾速 1.50 秒）。联盟首场天梯只在没有战绩的低杯存档生效。

教官自动等待 6 秒，仅限前台排位。服务端通过 `hello.roomSpar` 声明好友房热身能力。房主在空房主动发起，热身临时占用独立对局，不进入公共排位。原房间保留身份和选项。好友到场、主动返回或热身结束时销毁临时局，不写战报。

补充访客来源域名与终端机型分布轻统计，便于按入口与触屏/桌面机型优化首屏与操控体验。 仅首条会话头使用 `x` 和 `n`。`n=1xyz` 对应系统、容器、交互档位，枚举只在末尾追加。无标记的历史访次单列。保留原有开关与九字段协议。

## V46 / v0.12 静态玩法百科导览与搜索引擎 / AI 索引支持

先执行 `npm run build` 和 `npm run build:pvp`，再运行 `npm run qa:v46` 与 `npm run qa:v45`。`public/guide/index.html` 与 `public/llms.txt` 为零运行时脚本依赖的静态导览与索引摘要，复用仓内既有 `assets/ui/` 图集懒加载，新增图片资产 `0 B`。开源仓内一律使用相对路径（零私域主机名硬编码）；线上生产静态构建通过环境变量 `VITE_PUBLIC_ORIGIN`（及可选 `VITE_PUBLIC_RSI=1`）注入 `canonical`、`og:url`、绝对 `og:image` 并输出 `dist/sitemap.xml`。战斗模拟、联机协议与线上服务保持不变。

## V45 / v0.11 主城与结算精简

`npm run qa:v45` 覆盖七种视口的主城四层、联机搜索、单排品质筛选、战报入口与结算。先执行 `npm run build` 和 `npm run build:pvp`。测试使用隔离域名，线上仅更新静态文件。旧存档的历史翻倍、激励台账和战报仍可读取，新界面不再触发广告或投票。奖励计算在 `src/data/economy.ts`，联机协议、战斗数值与线上服务保持不变。

## V44 / v0.10 动态受光与第二关联机邀请

先运行 `npm run build` 和 `npm run build:pvp`，再运行 `npm run qa:v44`。可用 `AF_QA_OUT` 指定输出根目录。`v44/lighting.json` 记录四组同帧受光像素差和绘制次数。比较时保留同一帧技能和粒子，只关闭精灵受光。移出光照半径后画面应与关闭受光逐像素相同。`v44/v44-200pct.png` 为 DPR 2 并排图。

技能命中使用表现层的时间过线判定。新增元素时核对 `ImpactShards` 分类、`CombatEffects` 的命中时间和点光颜色，避免在每次渲染同一帧时重复生成。`SpellLights` 最多保留六盏灯，法线从当前动画格读取。禁止在对战模拟里更新这些视觉状态。

`v44/funnel.json` 覆盖首次请求跨过 4 秒、失败快重试、离场清理与七种屏幕的第二关胜局布局。使用隔离的本地联机服务。首次胜负和第二关战败保留单机引导，第二关胜利可直接挂旗或好友约战。结算不再邀请切换疾速，底栏显示「下一关」。开局、大厅和 `?pace=quick` 保留战役节奏选择。联机验证与六图帧时间采样分开运行。

## V42 / v0.08 单机复核

运行 `npm run build && npm run build:pvp && npm run qa:v42`。前一段在 30 Hz 下交叉检查两阵营的四套首发、两种节奏和第 8–12 关。第 10 关首领战沿用标准节奏。另测替换一张卡并重排的暴风父子阵容。联机以 V41 六张地图各 3,600 帧的连续状态摘要为基准。调整引擎时先排查指令或计时差异，不要直接用新结果覆盖基准。

后一段在一次性本机服务上验证单机、挂旗和战败结算。`AF_QA_OUT` 指定证据根目录。图像与记录位于其 `v42` 子目录。`npm run qa:heroic-ui` 覆盖教学、危机计时与模式边界。后期提示与原按钮共用放箭动作，战报只记录本局是否已用箭。

## V41 / v0.07 联机

同源 /pvp 支持 GET 与 HEAD 请求，仅返回在线、排队、对局席位计数。前端只在大厅和非教学结算页可见时轮询，离线部署可不提供该接口。运行 `npm run build`、`npm run qa:v40` 和 `npm run qa:v41` 复核双浏览器应战、后台挂旗、主动撤旗、无损接管、头像去重及首帧图集。联机确认席位时应先释放单机画布，再生成对战画布。中断只记录离场，已结算记录保持原样。

在线数是 90 秒活跃估算，最多保留 2,048 个进程加盐的短摘要，仅驻留内存。健康检查使用 HEAD，GET 会刷新活跃度。排位和对战席位按各自的实时连接计算。更新服务时以真实套接字空闲为准，不能单靠在线数判断。

按 README 自建。运行 `npm run build && npm run qa:v39`，由独立本地服务、临时 SQLite 与两套无头浏览器验证。浏览器需预装 Playwright Chromium 或通过 CHROME_PATH 指定。修改指令格式或引擎时同步核对旧回放兼容。服务只接受已校验的指令，模拟逻辑只维护在 CombatSim。PvpView 只负责显示和输入映射。

从 [快速开始](README.md) 安装依赖。修改前用 `git status` 核对自己的变更范围。测试使用独立存档。

| 入口 | 维护原则 | 最小回归 |
| --- | --- | --- |
| `src/ui/Launch.ts`、`AppInput.ts`、`DialogHost.ts` | 分别解析深链、委托输入和管理焦点，页面状态由 `src/main.ts` 协调 | `npm run qa:ui` |
| `src/state/PlayerStore.ts` | 迁移旧数据，检查碎片、荣誉、天赋和激励到账 | `npm run qa:progression` |
| `src/engine/CombatSim.ts`、`geometry.ts` | 在世界坐标中推进，固定种子回放 | `npm test`、`npm run qa:balance`（历史策略对照）和构建后的 `npm run qa:v37`（驻防、首通与老兵验收） |
| `src/ui/BattleHud.ts` | 切牌后重新绑定手牌，计时、圣水与血量按显示值刷新 | `npm run qa:landing` 与 `npm run qa:deployment` |
| `src/engine/Battlefield3D.ts`、`Troops.ts` | 检查实例排序、场景释放和纹理缓存 | `npm run qa:stress:ultimate` |
| `src/ui/Gallery.ts`、`ArtRenderer.ts` | 切换时取消旧解码，静态模式释放画布 | `npm run qa:gallery` 与 `npm run qa:lifecycle` |
| `src/platform/analytics.ts`、`tools/insights` | 同源白名单与本地回放分离 | `node src/qa/probe-test.cjs` 与 `python3 -B tools/insights/test_report.py` |

## 复现和排错

- 浏览器回归前先构建。以 `src/qa/probe.cjs` 中的 `probePage` 和 `mountCandidate` 挂载本地文件。核对渲染或下载量时使用空缓存，先完成预热再记录稳态。
- 详情页的攻略首次打开才下载。复测画廊 → 羁绊英雄 → 实战演示 → 返回，检查原英雄、模式和键盘焦点。
- 单张卡由 `src/data/units.ts` 定义，联动技能、战术提示、羁绊、图集与对应 QA。可用 `?motion=244` 检查相位，用 `?showcase=244` 检查完整施法。
- 游戏运行使用仓内预生成的资源。美术重制需要另备制作用的无损素材和编解码工具。切勿为启动客户端而重生成图集。
- 静态站支持相对基础路径。排查缓存问题时先核对入口和延迟模块的文件名。不要清空已上线版本的资源目录。

## V38 / v0.04 首战整备

`starterBond` 和 `starterBondGranted` 按阵营保存。预览只改变选择，确认时才给三人碎片。跳过不会消耗每日补给。旧存档保留自定义牌组。第一关至第四关满编掉落向统帅与核心倾斜。敌方主堡前 52 秒承受的伤害共用一个容量为 120、每秒恢复 95 的承伤预算，守卫塔和后续战役不采用这一规则。

执行 `npm test`、`npm run build`、`npm run qa:v38`、`npm run qa:v37`。界面测试使用隔离域名与双倍像素比，截图随 `AF_QA_OUT` 输出。旧版对照阵容仅用于历史回放。生产统计主机名单只从仓外注入。

旧版未配羁绊存档在完成或跳过教学后获得整备提示。测试需覆盖两阵营、暂停状态、第 3 关和通关存档，以及非战役结算。手动与自动配卡共用一次性补发标记，奖励只计实际配装的第三位候补。
