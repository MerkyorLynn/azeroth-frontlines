import { MAX_CODE } from '../platform/saveTransfer';
import { honor } from '../data/veteran';
import { scout } from './Veteran';
import { tracks } from '../audio/SymphonicAudioEngine';
import { bondMilestones } from '../config/brand';
import type { PlayerStore } from '../state/PlayerStore';
import type { BattleSettlementReport, MatchRewards } from '../types';
import { UNITS } from '../data/units';
import { bar, button, heading, popoutButton, relic } from './common';

export function income(r: MatchRewards) {
  if (!r?.drops) return '旧版战报';
  return `<div class="income"><span>竞技点 +${r.arenaPoints}</span><span>天赋点 +${r.talentPoints}</span><span>英雄碎片 +${r.heroShards}</span></div>
    ${r.skyArrow ? '<small class="arrow-credit">完赛补给 · 穿云箭 +1</small>' : ''}
    ${r.welcomeBonus ? '<small>新兵补贴 +' + r.welcomeBonus + ' 竞技点</small>' : ''}
    ${r.trophyDelta ? ' <small>奖杯 ' + (r.trophyDelta > 0 ? '+' : '') + r.trophyDelta + '</small>' : ''}${r.doubled ? ' <small>已双倍</small>' : ''}`;
}

export function milestoneBadge(m: BattleSettlementReport['milestone']) {
  if (!m || !UNITS[m.redId]) return '';
  const title = m.stage === 100 ? '👑 百关诸神大考首通礼袋' :
    m.grand ? '👑 第 '+m.stage+' 关诸神试炼首通' : '✦ 第 '+m.stage+' 关巅峰统领首通';
  return `<div class="milestone"><strong>${title}</strong><i> · </i><span>【${UNITS[m.redId].name}】碎片 +${m.red}</span> · <span>天赋 +${m.talents} · 竞技点 +${m.arena}</span></div>`;
}

export function reflectPlayback(root: HTMLElement, playing: number) {
  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-action=track]')) {
    const current = Number(btn.dataset.value) === playing;
    btn.classList.toggle('selected', current);
    btn.setAttribute('aria-pressed', String(current));
  }
}

export function records(s: PlayerStore) {
  const a = s.army,
    d = s.data;
  const {rank,stages,wins,collected,nextRank}=honor(s);
  const history = d.history.filter((h) => h.playerFaction === s.faction);
  const unlocked = s.theme.bonds.filter((_, i) => a.wins >= bondMilestones[i]).length;
  return `<section class="records-layout"><div class="panel">
    <section class="veteran-honor"><strong>远征总军阶 · ${rank}</strong>
      ${nextRank ? '<small>再积 '+nextRank.remaining+' 荣耀晋升【'+nextRank.name+'】</small>' : ''}
      <span>双阵营远征 ${stages} 关 · ${wins} 胜</span><span>神话专精 ${collected}/6 · 已破擂 ${s.clearedCount}/6</span>
      ${button('reroll-preview','天梯宿敌 · '+scout(s)+'<br>↻ 免费换图换对手')}
    </section>
    ${heading(s.theme.name + '战报', '<small>' + a.matches + ' 场 · ' + a.wins + ' 胜 · ' + a.rating + ' 杯</small>')}
    ${
      history
        .map(
          (
            r,
          ) => `<article class="record"><div class="split"><b class="${r.victory ? 'win' : ''}">${r.reason === '平局' ? '平局' : r.victory ? '胜利' : '落败'}　${r.stageTitle || (r.mode === 'chess' ? '皇家战棋' : '历史对局')}</b>
      <small>${r.date ?? ''} · ${r.durationSec ?? '—'} 秒</small></div>${income(r.rewards)}${milestoneBadge(r.milestone)}</article>`,
        )
        .join('') || '<p>完成对战后，可在这里查看每局的资源收入。</p>'
    }</div>
    <aside><div class="panel">${heading(s.theme.pact, '<small>' + unlocked + ' / ' + s.theme.bonds.length + '</small>')}
    ${bar(unlocked / s.theme.bonds.length)}
    <div class="bonds">${s.theme.bonds.map((p, i) => `<span class="${i < unlocked ? 'win' : ''}">${i < unlocked ? '✦' : '◇'} ${p} · ${bondMilestones[i]} 胜</span>`).join('')}</div></div>
    <div class="panel">${heading('交响留声机', relic(5))}
      <div class="tracks">${tracks
        .map((t, i) => {
          const [title, scene] = t[1].split(' · ');
          return button(
            'track',
            `<i aria-hidden="true"><i></i><i></i><i></i></i><span><b>${title}</b><small>${scene}</small></span>`,
            '',
            i,
          );
        })
        .join('')}</div></div>
    <div class="panel save-panel">${heading('存档备份与跨端续玩')}
      <p>复制迁移码，在另一台设备的战报页粘贴导入。迁移码包含完整进度，请妥善保管。</p>
      <textarea id="save-code" rows="2" aria-label="存档迁移码" placeholder="在此粘贴存档迁移码" spellcheck="false" autocapitalize="off" autocomplete="off" maxlength="${MAX_CODE}"></textarea>
      <div>${button('export-save','复制存档迁移码')}${button('import-save','导入存档码')}</div>
      ${popoutButton()}
    </div>
    <div class="panel guide-panel">${heading('玩法百科与图鉴', relic(6))}
      <a class="guide-link" href="./guide/" target="_blank" rel="noopener">
        <span><b>新手指南与十大羁绊图鉴</b><small>护甲克制 · 统帅演示 · 联机规则</small></span>
        <i aria-hidden="true">›</i>
      </a></div></aside></section>`;
}
