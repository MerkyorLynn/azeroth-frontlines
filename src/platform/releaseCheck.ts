export function extractEntryAsset(htmlOrUrl: string) {
  return htmlOrUrl.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0] ?? '';
}

export function hasNewerRelease(bootAsset: string, liveHtml: string) {
  const current = extractEntryAsset(bootAsset);
  const latest = extractEntryAsset(liveHtml);
  return current !== '' && latest !== '' && current !== latest;
}

interface WatchOptions {
  bootAsset: string;
  bootDay?: string;
  minIntervalMs?: number;
  fetcher?: (url: string) => Promise<string>;
  now?: () => number;
  isIdle: () => boolean;
  onUpdateReady: () => void;
}

export function createReleaseWatcher({
  bootAsset, bootDay, minIntervalMs = 30 * 60 * 1000, now = Date.now,
  fetcher = async url => (await fetch(url, {cache: 'no-store', credentials: 'omit'})).text(),
  isIdle, onUpdateReady,
}: WatchOptions) {
  let lastDay = bootDay, lastCheckedAt = now(), checking = false, updateReady = false;
  return {
    async maybeCheck(currentDay: string, forceCrossDay = false) {
      const time = now();
      if (!extractEntryAsset(bootAsset) || updateReady || checking || !isIdle() ||
          globalThis.navigator?.onLine === false ||
          (!(forceCrossDay && currentDay !== lastDay) && time - lastCheckedAt < minIntervalMs)) return false;
      lastCheckedAt = time;
      lastDay = currentDay;
      checking = true;
      try {
        const html = await fetcher('./');
        if (hasNewerRelease(bootAsset, html) && isIdle()) {
          updateReady = true;
          onUpdateReady();
        }
      } catch { /* No retry until the next eligible wake. */ }
      finally { checking = false; }
      return true;
    },
  };
}
