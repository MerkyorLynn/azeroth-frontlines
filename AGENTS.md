# AGENTS.md — 《艾泽拉斯战线：部落与联盟》(Azeroth Frontlines) Codex CLI 最高接力规范

本文件由 Codex CLI 在进入仓库时自动加载。所有后续代码开发、Three.js 渲染压榨、数值调优、原画序列帧绘制与线上部署，**必须 100% 遵守本规范**。

---

## 1. 产品北极星与四大基因铁律

一句话定位：**超高品质、强对抗平衡、零氪金抽卡的 IAA 双阵营即时策略对战游戏**——**《皇室战争》的即时对抗质感 × 《炉石传说》的卡牌构筑与词条美感 × 《魔兽世界》的正统人设与护甲克制 × 《重装机兵》的热血配乐**，并在 WebGL2 下**把 `Three.js` 引擎性能与视觉表现力压榨到极致**。

1. **战场对抗质感无限逼近《皇室战争》(Clash Royale)**：
   - **严格双桥过河**：中央河道/熔岩裂谷对所有地面单位绝对禁行（`src/engine/geometry.ts`：`clampGroundPositionOutOfRiver`、`BRIDGE_X = ±4.2`、`BRIDGE_SPAN = 0.92` 全桥面安全并排走廊 + 同排微错位分流，严禁单点收敛导致双人小队桥头互顶卡死）；唯有 `🪽飞行` 单位可直线越河且免疫地面 `⚔近战` 攻击。
   - **三冠主副塔与视角铁律**：下方我方主堡与左右守卫塔**必须朝北背对镜头**（`royale-towers-north.png`），上方敌方主堡与守卫塔**朝南面向玩家**（`royale-strongholds-and-towers.png`）；国王主堡开局休眠，受击或任一守卫塔告破后激活火炮；攻破敌方左/右守卫塔后解锁河对岸 `Pocket` 前压部署区。
   - **圣水与绝杀节奏**：`10 格圣水`（常规 `2.4s/点`，最后 60s 进入 `2×` 双倍圣水，`02:00` 平冠进入 `01:00` 突然死亡加时绝杀——下一冠直接获胜）。
   - **皇室级物理微操反馈**：下牌抛物线空投落地挤压回弹（`age < 0.26s`）、严格按真实移动距离累积的防滑步态相位（`a.stride`）、移动朝向平滑翻转（`a.turn`）、近战蓄力后拉与前扑突刺（`lungeX/lungeZ`）、远程/施法后坐力与受击震颤闪白。
   - **战斗 HUD 铁律**：无论桌面宽屏还是手机竖屏，**4 张手牌 + 下一张预览 + 10 格圣水条 + 一支穿云箭按钮必须停靠在战场正下方**（严禁移回右侧边栏！）。

2. **卡牌视觉与机制无限逼近《炉石传说》(Hearthstone)**：
   - **5 阶 3D 浮雕炉石异形卡框**（`public/assets/royale/royale-card-frames.png`）：基础绿（风化石铜）、精英蓝（矮人霜钢）、史诗紫（达拉然紫金）、**传说金（3D 盘龙金框）**、**神话红（3D 赤金恶魔龙角框）**；左上圣水蓝水晶、左下黄剑攻击力、右下红血滴生命值、中央立体椭圆画框与弧形铭牌。
   - **炉石式深度词条交互**：战吼伴生召唤（萨尔幽灵狼、雷克萨米莎、吉安娜水元素、巫妖王冰霜死灵、玛法里奥树人、剑圣镜像、梅卡托克发条卫士、图拉扬禁卫）、亡语自爆、护盾、潜行、群体沉默、暴风雪冰封减速、闪电链/飞锤打断、骑士蓄力冲锋双倍伤害、刺客闪烁切后排、奥术魔像魔法免疫。

3. **正统《魔兽世界 / 魔兽争霸 III》100 卡池人设与克制矩阵**：
   - **总卡池严格锁定 `100` 张独立原画卡牌** = `49 部落专属 + 49 联盟专属 + 2 中立无阵营红卡 = 100`（零重复图素 `unique === 100`）。
   - **稀有度金字塔**：全池 `4 红 + 10 金 + 20 紫 + 34 蓝 + 32 绿 = 100`；单阵营可用卡池均为 `49 + 2 = 51` 张（`3 红 + 5 金 + 10 紫 + 17 蓝 + 16 绿`）。
   - **4 张神话红卡定案（严禁擅自更改阵营归属或兵种定位）**：
     - `144` **巫妖王·阿尔萨斯**（**中立双神**，部落/联盟通用，等级/碎片/天赋跨阵营实时同步）：7 费地面重甲坦克，霜之哀伤顺劈减速 + 召唤冰霜死灵。
     - `145` **恶魔猎手·伊利丹**（**中立双神**，部落/联盟通用，跨阵营同步）：6 费**地面近战恶魔猎手**（`archetype: 'melee'`，`isFlying: false`，**严禁改回浮空飞行！** 双蹄踏地疾奔过桥，具备 `assassinDash` 邪能突进切后排 + `canTargetAir: true` 邪能眼棱横扫陆空）。
     - `136` **希尔瓦娜斯**（**部落唯一专属红卡**）：6 费轻甲远程游侠，女妖黑暗齐射与群体沉默。
     - `244` **海潮统帅·吉安娜**（**联盟唯一专属红卡**）：6 费轻甲冰霜法师，暴风雪群体冰封打断 + 召唤水元素（**美术铁律：必须保持经典魔兽纤细高颜值女性法师体态——柔美瓜子脸、修长露肩颈线、收腰开衩法裙与纤细长靴，绝对禁止大垫肩宽腰男性化体型！**）。
   - **魔兽四攻四防克制矩阵**（`src/data/counterMatrix.ts`）：`普通 / 穿刺 / 魔法 / 攻城` × `轻甲 / 中甲 / 重甲 / 城防`（攻城克城防 `165%`、魔法克重甲 `150%`、穿刺克轻甲 `150%`、普通克中甲 `135%`，主副塔均为 `城防 fort` 护甲防偷家）+ 五大兵种（`⚔近战 / 🏹远程 / 🔮魔法 / ⚙工程 / 🪽飞行`）。

4. **《重装机兵》(Metal Max) 原声音乐与零叠加音频铁律**：
   - **唯一标准音源**：B站《重装机兵》OST 合集 `https://www.bilibili.com/video/BV1oaxv6tEQz/`（置顶 24 曲时间戳见 `CODEX_HANDOFF.md`），统一 `-16 LUFS` 响度标准化与首尾淡入淡出切轨。
   - **场景配乐映射**（`src/audio/SymphonicAudioEngine.ts`）：常规战斗《战车恰恰》（`bg_war`）、穿云箭冲锋《战斗！》（`xiu3`）、BOSS 战《赏金首之战》（`getReward`）、主城营地《城镇》（`bg_normal`）、阵营择主大殿《标题》（`mm_title`）、荣誉商店《战车商店》（`gu`）、天赋圣殿《废工厂》（`mm_fortress`）、皇家战棋《战车进行曲》（`mm_march`）、战报殿堂《未知的荒野》（`mm_wilderness`）、终局决战《诺亚之战》（`mm_noah`）。
   - **零叠加死律**：全局只允许唯一 `HTMLAudioElement` 互斥播放 BGM（切换前强制 `pause()` + `playSeq` 令牌校验），**严禁把任何长曲目放进 WebAudio `files` 音效池叠加播放**！真人配音暂不启用。

---

## 2. IAA 商业化与数值天花板约束

- **零氪金抽卡 / 零转盘 / 零付费卖数值卡**。
- **试玩全开模式 vs 正式商业化进度开关**（`src/state/PlayerStore.ts` -> `PLAYABLE_UNLOCK_ALL`）：
  - `PLAYABLE_UNLOCK_ALL = true`（当前试玩默认）：进游戏全 `100` 卡（每阵营 `51` 卡含三红）直接解锁可选，首日即可领红卡 `+45 碎片 + 12 天赋点`。
  - `PLAYABLE_UNLOCK_ALL = false`（正式版进度）：开局 8 张 2–3 费高效绿卡 + **第 1 天选部落送希尔瓦娜斯 / 选联盟送吉安娜、第 2 天解锁巫妖王、第 3 天解锁伊利丹**；每局无论胜败产出竞技点/天赋点/碎片（前两局新兵保底补足 `220` 竞技点首日必兑金卡）。**两种模式都必须在 `src/qa/regression.ts` 中保持 100% 测试通过！**
- **每日激励广告硬上限 `10/10` 次**；**`🏹 一支穿云箭`** 每日免费送 1 支 + 看广告领 1 支（每天上限 2 支，每局限用 1 支）。
- **数值膨胀红线**：30 天满养成（`Lv.30` + 单卡 12 节点三分支天赋树 + 18 节点统帅星图 + 局内临时增益）综合战力倍率硬顶 **`2.55×`（严格 `< 3.0×`）**，由 `verifyPowerCeiling()` 强制门禁校验。

---

## 3. Three.js 极限性能红线与美术规格

- **性能门禁（6 张自定义 Shader 战场全程实测）**：
  - 帧率：锁定 **`60.0 FPS`**（`p99 <= 18ms`，`over25 === 0`）。
  - Draw Calls：常规战斗同屏 `15–30` 单位时控制在 **`<= 28` Draw Calls**（严禁为每个单位/血条/阴影/粒子单独 `new THREE.ShaderMaterial` 或每帧分配新 `Geometry`/`Texture`；新增粒子、弹道、脚印、冰晶、受击特效一律走 `THREE.InstancedMesh` 或单 `THREE.Points` GPU 顶点着色器！）。
- **原画与序列帧硬规格（内置 `imagegen` 生图准则）**：
  - 角色序列帧单格严格 **`192 × 192` RGBA 8-bit 纯透明 PNG**（`alpha = 0` 处 RGB 清零，严禁残留棋盘格、底色光晕、地面圆盘底座或跨格溢边 `bleed === 0`）。
  - 统一 `3/4 前右等距俯视` 朝右构图（`facesRight: true`），脚底基线严格锁定在格内 **`y = 173..174`**（顶部留白 `>= 14px`，左右安全边距 `>= 5px`）。
  - 翻倍动作帧布局：`6 列`（`walkCols = 3`：前 3 帧左右腿大幅度真实交替迈步 + 后 3 帧蓄力/出招/收势）或 `8 列`（`walkCols = 4`：前 4 帧完整四拍交替步态 + 后 4 帧蓄力/施法或挥砍峰值/爆发/收势）。
  - 战场底图严格 **`1024 × 1536`** 竖版俯视（联盟在下时使用正向独立绘制的 `royale-battlefield-elwynn-durotar.jpg`，严禁 `scaleY(-1)` 上下翻转地图导致火焰旗帜倒悬！）。

---

## 4. 目录结构、部署隔离禁区与必跑门禁

### 关键代码地图
- `src/data/units.ts`：100 卡完整定义、费用/稀有度/攻防属性、中立双神与三日红卡常量。
- `src/data/skills.ts` & `src/data/talents.ts` & `src/data/counterMatrix.ts`：100 专属技能、12 节点卡牌天赋 + 18 节点统帅星图（`< 3.0×` 战力封顶校验）、魔兽四攻四防克制表。
- `src/data/arenas.ts` & `src/data/sprites.ts`：6 大魔兽竞技场与 20 张角色精灵图集（含 `MOTION_SHEETS` 翻倍步态图集）。
- `src/engine/geometry.ts` & `src/engine/CombatSim.ts`：双桥防落水几何寻路、皇室战争即时战斗模拟、词条结算、AI 与伤害统计账本。
- `src/engine/Architecture.ts` & `src/engine/arenaShaders.ts` & `src/engine/Battlefield3D.ts` & `src/engine/Atlas.ts`：Three.js WebGL2 地形流体/熔岩/极光 GLSL 着色器、GPU 粒子、UV 图集与皇室级单位运动物理渲染。
- `src/audio/SymphonicAudioEngine.ts`：《重装机兵》10 曲单音轨互斥 BGM 引擎与 WebAudio 武器/结算混音池。
- `src/state/PlayerStore.ts`：双阵营独立存档、中立红卡跨阵营同步、IAA 每日 10 次广告封顶与荣誉商店兑换。
- `src/ui/`：`Expedition.ts`（阵营择主大殿 & 竞技场主厅）、`Lineup.ts`（炉石 3D 卡框牌组 & 荣誉商店 & 克制军略图）、`Stronghold.ts`（天赋圣殿）、`BattleController.ts` & `BattleView.ts`（底部手牌对战 HUD & 伤害统计结算 & 皇家战棋）。
- `src/qa/regression.ts` & `src/qa/chrome.cjs`：全自动数值/河道/双人小队过桥/双模式进度断言 + 真 Chrome WebGL2 6 地图 `60 FPS` 基准测试。

### 必跑构建与真机级 WebGL2 门禁
```bash
npm run build
NODE_PATH=/Users/lynn/.npm/_npx/41b79885fbdb2a18/node_modules node src/qa/chrome.cjs
```

### 仓库与服务器部署（严守隔离禁区！）
- **当前仓库**：`https://github.com/MerkyorLynn/azeroth-frontlines`（分支 `main`）
- **本地预览**：`npx vite preview --host 127.0.0.1 --port 4173 --strictPort` -> `http://127.0.0.1:4173/`
- 腾讯云只更新两台主机的 `/var/www/dl.merkyorlynn.com/azeroth-frontlines/`。先备后主，先校验静态资源再原子替换入口，保留已上线的哈希文件，禁止对站点执行删除式同步。每台机器在 `/var/backups/azeroth-frontlines/` 保留最近三份已验证的版本包。
- 线上预览 [艾泽拉斯战线](https://dl.merkyorlynn.com/azeroth-frontlines/)。本地回归使用隔离页面 `frontlines.invalid` 或 `af.stats.choice=off`，禁止 QA 事件写入生产统计库。
- 每个新版本依次同步 `MerkyorLynn/azeroth-frontlines` 的 `main`、`cokelei/CokeHub` 的 `main:azeroth-frontlines/` 和 `lzq123007-rgb/wordWar2-merkyor` 的 `merkyor:azeroth-frontlines/`。逐仓回读，两个子目录的 Git 树必须与主仓发布树完全一致。禁止改动镜像子目录之外的路径、强推、覆盖旧工程或变更可见性。
- 禁止触碰 `/opt`、`/var/www/paper-war/` 及任何无关服务。
