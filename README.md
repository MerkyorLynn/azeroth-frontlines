# 艾泽拉斯战线 · Azeroth Frontlines

**72 小时双模型游戏迭代实验**　｜　100 张卡 · 6 张地图 · 8 组羁绊 · 30 位画廊英雄

一场对战里只有两座桥。你可以把整管圣水押在一侧，也可以留一张两费牌，看对手在哪座桥交出第一张主力。试试打掉一座守卫塔，再把近战放到新开放的桥头，让后排跟上。

[试玩手册](TRIAL.md) · [维护指南](CODEX_HANDOFF.md) · [统计与隐私](tools/insights/README.md) · [授权范围](LICENSE)

圣水还差 2.5 点以内时，可以先把牌放到合法落点。召唤阵只保留一个，换牌、点击取消或按 Esc 都能撤销。圣水攒够时会再次检查落点。选中羁绊成员，留意手牌上的金线提示。胜利后可从战报查看本局 MVP 和下一关建议。

破塔和双倍圣水会逐步加快战斗音乐，音调与模拟时钟保持不变。运行 `npm run qa:music`、`npm run qa:orders`、`npm run qa:result-bridge` 可分别验证节奏、落子与战报。

## 第一次运行

推荐 Node.js 22 和 npm 10。仓内已包含游戏所需的静态资源，无需数据库、账号或额外的美术制作环境。

```sh
npm install && npm run dev
```

打开终端打印的本地地址。用以下查询参数可以跳到指定场景。

| 查询参数 | 可以观察什么 |
| --- | --- |
| `?hall=1` | 选择阵营，领取统帅，跟随两次落子教学 |
| `?showcase=244` | 一次技能的准备、施放和收势，支持的桌面设备还可试用粒子层 |
| `?motion=136` | 慢放或逐帧查看现世动作 |
| `?motion=1136` | 对照起源造型和同一套时间线 |
| `?autostart=1&mode=practice&faction=alliance` | 直接进入练习战场 |

## 实验怎么进行

项目以 **Gemini 4 Carbon 4 High**（Antigravity GUI）与 **GPT Astra 6.3 Ultra**（Codex CLI）为两条实验工作流的名称。一侧从操作路径、画面和匿名事件提出问题，另一侧实现候选并以种子回放、浏览器几何测量和性能记录验证。比如，贴着河岸放牌失败可能来自坐标边界，也可能来自玩家误解规则。先分别测量两种行为，再用合法落点吸附和敌方禁区提示处理。

| 设计参考 | 在这套游戏里的落点 |
| --- | --- |
| 皇室战争 | 双桥分路、圣水取舍、仇恨拉扯和破塔后前压 |
| 炉石传说 | 卡牌构筑、收藏反馈、战吼和亡语联动 |
| 魔兽世界与魔兽争霸 III | 两阵营英雄、技能分工、攻击与护甲克制 |
| 重装机兵 | 用音乐区分集结、战斗升级和首领战 |

## 从输入到一帧画面

```mermaid
flowchart TD
  A[Launch / AppInput / DialogHost] --> B[main.ts 场景协调]
  B --> C[PlayerStore 存档与成长]
  B --> D[BattleController 输入与生命周期]
  C --> E[CombatSim 固定规则与种子]
  D --> E
  E --> H[BattleHud 显示值变化时更新 DOM]
  E --> F[Battlefield3D]
  F --> G[WebGL2 数组纹理 · 实例化 · 光流插值]
  G --> L[六图满编预算 10 Draw Calls @ 60.0 FPS]
  F -.支持的桌面设备手动开启.-> W[WebGPU Compute · 50000 粒子]
  W --> X[单独透明合成层]
  X -.掉帧或设备丢失时释放.-> F
  B -.首次打开.-> J[Gallery / ArtRenderer / Rehearsal / fieldGuide]
```

模拟决定命中与胜负。战场将行动相位映射到红卡 64 帧和其他卡 48 帧图集，按需解码对局需要的图层。GPU 粒子使用独立设备和预乘透明度画布，只读取场景碰撞数据。移动与触屏路径不请求 WebGPU 适配器。连续 10 帧超过 19 ms 或设备丢失时，撤下粒子层，原战场继续运行。

## 加载与性能预算

| 阶段 | 边界 | 如何检查 |
| --- | --- | --- |
| 首页背景 | 宽屏 484,790 B 或竖屏 355,042 B，按屏幕比例选取 | `index.html` 与 `public/assets/ui` |
| 图鉴和画廊 | 攻略、高清原画和动态渲染器按需载入 | `npm run qa:gallery` |
| 首局战斗动作 | 每阵营低于 3,500,000 B，含光流，独立于整页流量 | `npm run qa:transfer` |
| 桌面粒子模块 | 压缩后小于 8 KiB，50,000 个粒子一次实例绘制 | `npm run qa:webgpu` |
| WebGL2 满编 | 六图三组共 9,720 帧，目标 60.0 FPS、至多 10 次绘制且无帧超过 25 ms | `npm run qa:stress:ultimate` |

表中帧率为测试目标，受设备、刷新率和浏览器后端影响。WebGPU 合成层的绘制单独计数。测量时关闭录屏，避免同时运行其他压力测试。

## 验证一个修改

```sh
npm ci
npm test
npm run build
npm run preview
```

`npm test` 在 Node 中验证治疗与分路、技能相位、回费与穿云箭、首领和配卡轮换。更大规模的难度曲线用 `npm run qa:balance`。浏览器测试先执行 `npx playwright install chromium`，也可通过 `CHROME_PATH` 指定本机 Chromium 可执行文件。硬件测试需要支持 WebGL2 和 WebGPU 的桌面环境。

```sh
npm run qa:ui
npm run qa:lifecycle
npm run qa:chrome
```

`qa:ui` 覆盖六种尺寸，`AF_UI_OUT` 可指定截图目录。`qa:lifecycle` 在同一文档连续切换 20 轮，核对释放计数和回收后的堆、节点与监听器。浏览器不提供精确的驱动显存读数。

## 代码地图

| 路径 | 职责 |
| --- | --- |
| `src/data`、`src/state` | 卡牌、天赋、羁绊、对手与本地存档 |
| `src/engine` | 战斗模拟、过桥、光流、战场绘制与粒子 |
| `src/ui`、`src/styles` | 从选阵营到结算的交互与响应式界面 |
| `src/audio`、`src/platform` | 声场、激励接口和可选统计 |
| `public/assets`、`tools` | 运行资源及制作、校验工具 |
| `src/qa` | 仿真、交互回归和性能测试 |

## 部署与数据

构建结果位于 `dist/`。默认构建没有统计主机白名单，不发送分析事件。如自行部署，可仅在构建环境设置 `VITE_STATS_HOSTS` 为以逗号分隔的域名，例如 `stats.example.test`。该变量会进入客户端产物，请勿写入密钥。仅白名单内的 HTTPS 站点在 `/azeroth-frontlines/` 下使用同源采集接口。浏览器禁止跟踪、全局隐私控制和用户关闭选项均优先。测试使用保留域和本地文件，禁止将自动化流量送往真实采集服务。

[MIT 许可](LICENSE)仅覆盖本项目贡献者有权授权的原创代码。角色、商标、图像、音乐、字体和第三方依赖的权利分别归其权利人所有。
