import type { Placement } from '../state/PlayerStore';

declare global {
  interface Window {
    // The host resolves true only on the rewarded-video completion callback.
    azerothRewardedVideo?: (placement: Placement) => Promise<boolean>;
  }
}
export const placementNames = {
  arrow: '每日穿云箭激励补给',
  double: '战后三项奖励翻倍',
  training: '指定碎片 +9 · 天赋点 +4',
};
export function playRewarded(placement: Placement): Promise<boolean> {
  if (window.azerothRewardedVideo) return window.azerothRewardedVideo(placement).then((done) => done === true);
  // Standalone house spot. Only foreground playback counts. Cancellation never pays out.
  return new Promise((resolve) => {
    const panel = document.createElement('dialog');
    panel.className = 'ad';
    panel.innerHTML =
      '<article><small>游戏内推广 · 本地演示</small><h2>双桥争雄</h2><p>破敌一塔，沿该路跨河部署。</p></article><div class="split"><b>' +
      placementNames[placement] +
      '</b><button>取消播放</button></div><progress max="5" value="0"></progress><small>完整观看 5 秒后领取</small>';
    document.body.append(panel);
    const meter = panel.querySelector('progress')!;
    let last = performance.now(),
      frame = 0;
    function stop(success: boolean) {
      cancelAnimationFrame(frame);
      panel.close();
      panel.remove();
      resolve(success);
    }
    panel.querySelector('button')!.onclick = () => stop(false);
    panel.oncancel = (e) => {
      e.preventDefault();
      stop(false);
    };
    panel.showModal();
    function tick(now: number) {
      if (!document.hidden) meter.value += Math.max(0, Math.min(100, now - last)) / 1000;
      last = now;
      if (meter.value >= 5) stop(true);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  });
}
