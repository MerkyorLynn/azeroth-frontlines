# 《艾泽拉斯战线：部落与联盟》Codex CLI 接力开发交接文档

> [!IMPORTANT]
> 仓库根目录已同步写入自动加载规范 [AGENTS.md](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/AGENTS.md) 与 [CODEX_HANDOFF.md](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/CODEX_HANDOFF.md) 并推送至 GitHub。当您在 `/Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines` 目录下启动 Codex CLI（`GPT-6.3-Astra MAX`）时，它会自动读取全部架构红线、美术尺寸与服务器隔离规则。

---

## 一、 仓库、预览地址与核心材料清单

| 类别 | 路径 / 地址 | 说明与权限约束 |
| :--- | :--- | :--- |
| **本地工程主目录** | [azeroth-frontlines](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines) | 纯 `Three.js` + `TypeScript` + `Vite` 从零构建独立包（零遗留汉字战争/Cocos代码） |
| **GitHub 私有主仓库** | https://github.com/MerkyorLynn/azeroth-frontlines | 分支 `main`，已包含全部 100 卡、6 战场、128 帧新动作图、10 首重装机兵原曲与 `AGENTS.md` |
| **腾讯云线上独立预览** | https://dl.merkyorlynn.com/azeroth-frontlines/ | 服务器 `ssh tencent`，物理路径 `/var/www/dl.merkyorlynn.com/azeroth-frontlines/` |
| **本地常驻预览** | http://127.0.0.1:4173/ | `npx vite preview --host 127.0.0.1 --port 4173 --strictPort` |
| **源码与构建压缩包** | [azeroth-frontlines-src.zip](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines-src.zip) / [azeroth-frontlines-web-dist.zip](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines-web-dist.zip) | 已通过 `unzip -tq` 完整性校验 |
| **同步目录** | [CokeHub](https://github.com/cokelei/CokeHub/tree/main/azeroth-frontlines) 与 [wordWar2-merkyor](https://github.com/lzq123007-rgb/wordWar2-merkyor/tree/merkyor/azeroth-frontlines) | 每次发布仅同步各自的 `azeroth-frontlines/`，回读子树并对照主仓发布树 |
| **旧项目隔离禁区** | https://dl.merkyorlynn.com/paper-war/ | 禁止改动旧项目、镜像仓库其他目录及无关服务 |
| **音乐母带唯一音源** | https://www.bilibili.com/video/BV1oaxv6tEQz/ | 《重装机兵》原声合集（24 曲完整时间戳对照表已附于第三节） |
| **暂存未启用配音备份** | [jaina_vo_backup](file:///Users/lynn/.gemini/antigravity/brain/e7870b26-607f-4f40-91a2-eaebc0297c8a/scratch/jaina_vo_backup) | 友人吉安娜真人配音精修母带（当前版本按约定暂不打入线上包） |

---

## 二、 核心产品基因与已落位基线（四大支柱）

```mermaid
flowchart LR
  CR["⚔ 皇室战争基因<br/>双桥禁趟河 · 三冠主副塔<br/>10格双倍圣水 · 加时突然死亡<br/>空投弹跳 · 真实步频 · 近战突刺"] --> CORE["《艾泽拉斯战线》<br/>Three.js WebGL2 60FPS"]
  HS["🃏 炉石传说基因<br/>5阶3D浮雕异形金属/盘龙卡框<br/>战吼伴生召唤 · 亡语 · 护盾<br/>潜行 · 群体沉默 · 冰封 · 魔免"] --> CORE
  WOW["🦁 魔兽世界基因<br/>49部落 + 49联盟 + 2中立 = 100卡<br/>四攻四防克制 · 陆空五大兵种<br/>朝北我方要塞 vs 朝南敌方要塞"] --> CORE
  MM["🎸 重装机兵基因<br/>BV1oaxv6tEQz 原版10曲切轨<br/>战车恰恰 · 穿云箭《战斗！》<br/>赏金首之战 · 全局单音轨零叠加"] --> CORE
```

### 1. 100 卡池结构与四红神定案
- **总卡池 `100` 张独立原画（零复用）**：`49 部落专属 + 49 联盟专属 + 2 中立无阵营红卡 = 100`（金字塔 `4 红 + 10 金 + 20 紫 + 34 蓝 + 32 绿`；每阵营可选卡池均为 `51` 张：`3 红 + 5 金 + 10 紫 + 17 蓝 + 16 绿`）。
- **4 张神话红卡铁律**：
  - `144` **巫妖王·阿尔萨斯**（中立通用，跨阵营同步等级/碎片/天赋）：7 费重甲近战主坦，霜之哀伤顺劈减速 + 召唤冰霜死灵。
  - `145` **恶魔猎手·伊利丹**（中立通用，跨阵营同步）：6 费**地面近战恶魔猎手**（双蹄踏地疾奔过桥，绝不悬空；邪能突进切后排 + 眼棱兼顾对空）。
  - `136` **希尔瓦娜斯**（部落专属红卡）：6 费轻甲远程，穿心箭与群体沉默。
  - `244` **海潮统帅·吉安娜**（联盟专属红卡）：6 费轻甲法师，纤细高颜值经典魔兽女法师造型，暴风雪冰封打断 + 召唤水元素。
- **IAA 模式开关**（[PlayerStore.ts](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/src/state/PlayerStore.ts#L10)）：
  - 当前试玩版 `PLAYABLE_UNLOCK_ALL = true`（进游戏全 `100` 卡直接解锁自由组牌，首日可领红卡 `+45 碎片 + 12 天赋点`）。
  - 正式上线版改为 `false` 即自动切换为“开局 8 绿卡 + 首日选部落/联盟各送专属红卡、次日解锁巫妖王、三日解锁伊利丹 + 前两局保底 220 竞技点换金卡”；30 天满养成综合战力硬顶 **`2.55×`（`< 3.0×`）**。

---

## 三、 《重装机兵》原声母带（`BV1oaxv6tEQz`）完整时间戳表

后续 Codex CLI 如需扩充更多关卡/活动专属 BGM，一律从 https://www.bilibili.com/video/BV1oaxv6tEQz/ 按以下时间轴无损切分（`-16 LUFS` 响度标准化，禁止放进 WebAudio `files` 音效池叠加）：

| 时间戳 | 原曲名 | 当前游戏挂载状态 | 时间戳 | 原曲名 | 当前游戏挂载状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `00:00` | 标题 | 已挂载 `mm_title.mp3`（阵营择主大殿） | `26:57` | 青蛙赛跑 | 可扩充（趣味活动/小游戏） |
| `02:35` | 取名 | 可扩充（新手引导/自定义卡组） | `29:01` | 战车进行曲 | 已挂载 `mm_march.mp3`（皇家战棋） |
| `04:16` | 勇士之恋 | 可扩充（羁绊剧情殿堂） | `30:05` | 圆舞曲 | 可扩充 |
| `06:56` | 城镇 | 已挂载 `bg_normal.mp3`（主城营地默认） | `33:14` | 思乡曲 | 可扩充 |
| `08:35` | 未知的荒野 | 已挂载 `mm_wilderness.mp3`（战报殿堂） | `35:10` | 离别曲 | 可扩充 |
| `11:05` | 战斗 | 已挂载 `xiu3.mp3`（一支穿云箭冲锋！） | `37:01` | 废工厂 | 已挂载 `mm_fortress.mp3`（天赋圣殿） |
| `13:16` | 山洞 | 可扩充（地下城/深渊地图） | `39:34` | 再见明奇 | 可扩充（战败/复盘） |
| `15:11` | 战车恰恰 | 已挂载 `bg_war.mp3`（常规对战 BGM） | `42:25` | 无法抹去的过去 | 可扩充 |
| `17:31` | 赏金首之战 | 已挂载 `getReward.mp3`（BOSS 首领战） | `45:47` | 流浪者之歌 | 可扩充（天梯赛季巡礼） |
| `20:38` | 秘密商队 | 可扩充 | `48:47` | 诺亚之战 | 已挂载 `mm_noah.mp3`（终局决战/留声机） |
| `22:48` | 战车商店 | 已挂载 `gu.mp3`（军需荣誉商店） | `50:19` | 全灭 | 可提取战败短号角 |
| `24:57` | 酒吧 | 可扩充（酒馆炉石牌桌氛围） | `52:54` | 结局 | 可扩充（通关第 60 关冰冠王座庆典） |

---

## 四、 Codex CLI (`GPT-6.3-Astra MAX`) 接力开发路线图（P0 → P3）

### P0：皇室战争级局内操控细节与全 100 卡翻倍真步态序列图补完
1. **《皇室战争》标志性下牌微操质感**：
   - 拖拽卡牌悬停棋盘时，实时绘制 **1×1 落点高亮格 + 兵种攻击射程圈 + 将被仇恨吸引的敌军叹号 `!` 牵引虚线**。
   - 单位落地瞬间加入 **《皇室战争》经典 `0.8s` 立体读条钟表圆环（Deploy Clock）+ 阵营召唤法阵脚底涟漪**。
   - 飞行单位投影与受击高度分离（空军本体高悬、地面真实投影偏移，远程箭矢/奥术飞弹采用真 3D 抛物线弹道与命中爆点）。
2. **剩余 80 张金/紫/蓝/绿卡逐帧步态翻倍（`imagegen` 批量升级）**：
   - 目前四红神（[mythic-reds-motion.png](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/public/assets/sprites/mythic-reds-motion.png)）与部落/联盟 16 主力（[horde-vanguard-motion.png](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/public/assets/sprites/horde-vanguard-motion.png)、[alliance-vanguard-motion.png](file:///Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines/public/assets/sprites/alliance-vanguard-motion.png)）已完成 `6–8 帧` 真交替迈腿 + 攻击序列。
   - 按批次将 **10 张传说金卡**（萨尔、瓦里安、格罗玛什、弗丁、乌瑟尔、玛法里奥、安度因、索兰莉安、古尔丹、剑圣）及 **20 张史诗紫卡** 全部扩充为 `6–8 帧` 独立步态+专属大招帧，挂入 `MOTION_SHEETS`。

### P1：压榨 `Three.js` WebGL2 极限渲染表现（严守 `60 FPS` & `<= 28` Draw Calls）
1. **单 Draw-Call GPU Instanced 战斗特效池**：
   - 用单个 `THREE.InstancedMesh` + 自定义 Atlas Shader 实现：**暴风雪冰晶坠落与地面结霜、霜之哀伤冰刺破土、伊利丹邪能眼棱光束与绿火刀光、萨尔闪电链折线电弧、投石车/迫击炮火焰尾迹与焦黑弹坑、过桥水面/熔岩飞溅涟漪、重甲单位踏步尘土**。
2. **战场建筑物理生命感**：
   - 主副塔开火时弩臂/炮口真实后坐蓄力与火光照明脉冲；生命低于 `50% / 25%` 显示战损裂纹与袅袅黑烟粒子；破塔瞬间碎石飞散与屏幕微震（Camera Trauma Shake）。
   - 最后 60 秒 `2× 双倍圣水` 与 `01:00 加时绝杀` 时，战场河道流速加快、火把光强跃升、棋盘边缘浮现史诗紫金/赤红脉冲暗角。

### P2：《炉石传说》级卡牌质感与牌桌爽感升级
1. **3D 悬浮倾斜与传说/神话卡流光（Foil Card Shader / CSS 3D Perspective）**：
   - 手牌与牌组收藏中的卡牌支持指针跟随 3D 微倾、金色盘龙框与红色神话框动态金属扫光（Shimmer）、可出牌圣水满溢呼吸流光。
2. **王牌登场仪式感**：
   - 金卡/红卡下场瞬间触发阵营专属法阵纹章（部落血色图腾纹 / 联盟金色狮鹫圣光纹 / 巫妖王冰霜符文阵 / 伊利丹邪能法阵）与专属武器音效。

### P3：高阶皇室 AI 博弈与小游戏平台适配
1. **皇室战争式战术 AI**：记圣水差、沉底大坦过桥接后排法师/射手、用工程/肉盾中场拉扯冲锋骑兵、针对我方空军留对空牌。
2. **微信/抖音小游戏 IAA 真机包适配**（`src/platform/minigameAdapter.ts` & `rewarded.ts` 已预留桥接层）。

---

## 五、 直接发给 Codex CLI 的一键启动指令

在终端进入项目目录启动 Codex CLI（或直接在 Codex IDE 会话中）复制粘贴下方指令即可无缝接手：

```bash
cd /Users/lynn/.gemini/antigravity/scratch/azeroth-frontlines
/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex -m gpt-6.3-astra -c 'model_reasoning_effort="max"'
```

**首条接力 Prompt（可直接复制发给 GPT-6.3-Astra MAX）：**

```text
请先完整阅读仓库根目录的 AGENTS.md 和 CODEX_HANDOFF.md，并运行一次 `npm run build && NODE_PATH=/Users/lynn/.npm/_npx/41b79885fbdb2a18/node_modules node src/qa/chrome.cjs` 熟悉当前 100 卡、20 图集、6 张 Three.js Shader 战场（60 FPS）与 10 首《重装机兵》BGM 基线。

你现在正式接手《艾泽拉斯战线：部落与联盟》的主程与主美开发。我们的核心目标是：
1. 战场对抗与微操质感无限逼近《皇室战争》（拖拽出牌落点网格、射程圈、仇恨叹号牵引线、0.8s 落地部署读条钟表盘、真 3D 抛物线弹道与受击物理反馈）；
2. 卡牌交互质感无限逼近《炉石传说》（卡牌 3D 悬停微倾、金卡/红卡动态金属扫光、神话/传说英雄专属法阵登场仪式）；
3. 角色人设忠于《魔兽世界》（继续用内置 imagegen 把 10 张传说金卡统帅升级为 6-8 帧真交替迈腿+专属大招序列帧，严守 192x192 纯透明 RGBA、y=173..174 基线，女性角色保持纤细高颜值骨相）；
4. 音乐保持《重装机兵》（全局单音轨互斥零叠加）；
5. 极致压榨 Three.js WebGL2 性能（新增 GPU Instanced 暴风雪/闪电链/眼棱/攻城尾迹/建筑战损烟尘粒子，实测 6 地图严格保持 60.0 FPS 且 Draw Calls <= 28）。

每完成一个阶段，必须跑通 `src/qa/chrome.cjs` 真浏览器 WebGL2 60 FPS 门禁，推送至 origin/main，并同步热更新至 `tencent:/var/www/dl.merkyorlynn.com/azeroth-frontlines/`（严禁触碰 `/var/www/paper-war/`）。请先汇报你的第一阶段执行拆解并立即开工！
```
