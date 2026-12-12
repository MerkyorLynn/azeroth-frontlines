declare const tt: any;
declare const wx: any;

const memoryFallback = new Map<string, string>();

export function detectRuntimePlatform(): 'douyin' | 'wechat' | 'web' {
  if (typeof tt !== 'undefined' && tt && typeof tt.getSystemInfoSync === 'function') {
    return 'douyin';
  }
  if (typeof wx !== 'undefined' && wx && typeof wx.getSystemInfoSync === 'function') {
    return 'wechat';
  }
  return 'web';
}

export function storageGet(key: string): string | null {
  try {
    const platform = detectRuntimePlatform();
    if (platform === 'douyin' && typeof tt.getStorageSync === 'function') {
      const val = tt.getStorageSync(key);
      return val ? String(val) : null;
    }
    if (platform === 'wechat' && typeof wx.getStorageSync === 'function') {
      const val = wx.getStorageSync(key);
      return val ? String(val) : null;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // Fallback to in-memory map in restricted webviews
  }
  return memoryFallback.get(key) ?? null;
}

export function storageSet(key: string, value: string): void {
  memoryFallback.set(key, value);
  try {
    const platform = detectRuntimePlatform();
    if (platform === 'douyin' && typeof tt.setStorageSync === 'function') {
      tt.setStorageSync(key, value);
      return;
    }
    if (platform === 'wechat' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(key, value);
      return;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function triggerTactilePulse(light = true): void {
  try {
    const platform = detectRuntimePlatform();
    if (platform === 'douyin' && typeof tt.vibrateShort === 'function') {
      tt.vibrateShort({});
      return;
    }
    if (platform === 'wechat' && typeof wx.vibrateShort === 'function') {
      wx.vibrateShort({ type: light ? 'light' : 'medium' });
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(light ? 10 : 18);
    }
  } catch {
    // No-op on desktop browsers without vibration API
  }
}

export function withBoundedTimeout<T>(promise: Promise<T>, timeoutMs: number, fallbackValue: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallbackValue);
      }
    }, timeoutMs);

    promise
      .then((res) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(res);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallbackValue);
        }
      });
  });
}

export function reportBootProgress(pct: number, message: string): void {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const fill = document.getElementById('boot-bar-fill');
  const status = document.getElementById('boot-status');
  if (fill) fill.style.width = `${clamped}%`;
  if (status) status.textContent = `${message} (${clamped}%)`;
}

export function dismissBootSplash(): void {
  const splash = document.getElementById('boot-splash');
  if (!splash) return;
  splash.classList.add('boot-splash-hide');
  window.setTimeout(() => {
    splash.remove();
  }, 360);
}
