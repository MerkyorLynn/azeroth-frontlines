// Shared by the static writer and the build-time URL index.
export const lastmod = '2026-12-26';
export const topics = [
  {
    slug: 'free-browser-card-game', label: '免费开战',
    lines: ['不用下载、能和朋友', '实时对战的免费浏览器', '策略卡牌游戏（2026）'],
    summary: '设备要求、好友邀请与本地存档',
  },
  {
    slug: 'starter-decks', label: '新手卡组',
    lines: ['部落与联盟新手卡组推荐', '与 3 分钟上手攻略'],
    summary: '对照两套起手牌，练习控费与过桥',
  },
  {
    slug: 'bonds', label: '三英雄羁绊',
    lines: ['十大三英雄羁绊阵容', '全图鉴与觉醒搭配'],
    summary: '按关卡找双核、第三人和候补',
  },
  {
    slug: 'campaign', label: '战役与首领',
    lines: ['双阵营战役关卡、', '六大 3D 战场', '与 Boss 机制克制攻略'],
    summary: '查敌方阵型、战场门槛与每日军令',
  },
  {
    slug: 'pvp', label: '好友联机',
    lines: ['好友实时联机、', '4 位房号对战', '与 60Hz 锁步指南'],
    summary: '开房约战、陪练、观战与战报回放',
  },
  {
    slug: 'heroes', label: '传奇统帅',
    lines: ['六神传奇统帅技能图鉴、', '冬幕典藏与 ', '4×4 护甲克制表'],
    summary: '对比经典与冬幕卡面，查技能和倍率',
  },
].map(t => ({ ...t, title: t.lines.join('') }));
