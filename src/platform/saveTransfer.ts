import { honor } from '../data/veteran';
import { firstSteps, KEY, localDate, memoryStore, PlayerStore, PLAYABLE_UNLOCK_ALL } from '../state/PlayerStore';

type Save = PlayerStore['data'];
const MAX_BYTES = 131072;
export const MAX_CODE = 32768;

function checksum(bytes: Uint8Array) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function base64url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

// Read both transforms with backpressure. Never allocate the full inflated
// response before enforcing the byte limit, even for an invalid checksum.
async function transform(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const buffer = new Uint8Array(MAX_BYTES);
  let length = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return buffer.subarray(0,length);
      if (value.byteLength > buffer.length - length) {
        await reader.cancel();
        return null;
      }
      buffer.set(value,length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
}

export async function encodeSave(data: Save, compress = true): Promise<string | null> {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    if (bytes.length > MAX_BYTES) return null;
    let stream: CompressionStream | undefined;
    if (compress) {
      try { stream = new CompressionStream('deflate-raw'); }
      catch { /* Older browsers can still exchange uncompressed UTF-8. */ }
    }
    const payload = stream ? await transform(bytes,stream) : bytes;
    if (!payload || payload.length * 4 / 3 > MAX_CODE) return null;
    const code = (stream ? 'AF4Z.' : 'AF4U.') + base64url(payload) + '.' + checksum(bytes);
    return code.length <= MAX_CODE ? code : null;
  } catch { return null; }
}

function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
function army(x: unknown) {
  if (!record(x) || !count(x.stage) || !x.stage || !count(x.matches) || !count(x.wins) ||
      !record(x.cards) || !Array.isArray(x.deck) || x.deck.length !== 8 || new Set(x.deck).size !== 8) return false;
  const cards = x.cards;
  return x.deck.every(id => count(id) && record(cards[id])) &&
    Object.values(cards).every(c => record(c) && count(c.level) && count(c.mask) && count(c.shards) &&
      typeof c.owned === 'boolean');
}

function day(value: unknown) {
  if (!record(value) || typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return false;
  return ['ads','arrowsUsed','matches','wins','arenaPoints','talentPoints','heroShards']
    .every(key => value[key] === undefined || count(value[key])) &&
    ['arrow','gift'].every(key => value[key] === undefined || typeof value[key] === 'boolean');
}

function battleReport(value: unknown) {
  return record(value) && (value.playerFaction === 'horde' || value.playerFaction === 'alliance') &&
    (value.stageTitle === undefined || typeof value.stageTitle === 'string') &&
    (value.date === undefined || typeof value.date === 'string') &&
    (value.rewards == null || record(value.rewards));
}

// History and daily receipts can predate the current report schema. They are
// kept by PlayerStore and some labels go straight into the records template.
function safeReceipt(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (typeof value === 'string') return !value.includes('<');
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(v=>safeReceipt(v,depth+1));
  return !record(value) || Object.entries(value).every(([key,v]) =>
    !['__proto__','constructor','toString','valueOf'].includes(key) && safeReceipt(v,depth+1));
}

export async function decodeSave(code: string, unlockAll = PLAYABLE_UNLOCK_ALL, today = localDate): Promise<Save | null> {
  try {
    if (typeof code !== 'string' || code.length > MAX_CODE) return null;
    const parts = /^AF4([ZU])\.([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/.exec(code);
    if (!parts) return null;
    const raw = atob(parts[2].replace(/-/g,'+').replace(/_/g,'/'));
    const payload = Uint8Array.from(raw, c => c.charCodeAt(0));
    if (base64url(payload) !== parts[2]) return null;
    const bytes = parts[1] === 'Z' ? await transform(payload,new DecompressionStream('deflate-raw')) : payload;
    if (!bytes || checksum(bytes) !== parts[3]) return null;
    const json = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const data: unknown = JSON.parse(json);
    if (!record(data) || (data.faction !== 'horde' && data.faction !== 'alliance') ||
        typeof data.firstStep !== 'string' || !firstSteps.some(step => step === data.firstStep) ||
        typeof data.factionChosen !== 'boolean' || !army(data.horde) || !army(data.alliance) ||
        !Array.isArray(data.days) || !data.days.every(day) ||
        !Array.isArray(data.history) || !data.history.every(battleReport) || !safeReceipt(data)) return null;
    const memory = memoryStore();
    memory.set(KEY,json);
    return new PlayerStore(today,memory,unlockAll).data;
  } catch { return null; }
}

export function blankSave({factionChosen,horde,alliance}: Save) {
  return !factionChosen && horde.matches === 0 && alliance.matches === 0 && horde.stage <= 1 && alliance.stage <= 1;
}

export function canAdopt(current: Save, incoming: Save) {
  return blankSave(current) || JSON.stringify(current) === JSON.stringify(incoming);
}

export function progressSummary(data: Save) {
  const {horde,alliance} = data;
  const {wins,score} = honor({data});
  const owned = new Set<string>();
  for (const army of [horde,alliance]) {
    for (const [id,card] of Object.entries(army.cards)) if (card.owned) owned.add(id);
  }
  return `联盟第 ${alliance.stage} 关 · 部落第 ${horde.stage} 关 · 共 ${wins} 胜 · 已集 ${owned.size} 张 · 荣耀 ${score}`;
}

export function embedded(view: Pick<Window,'self'|'top'> | undefined = typeof window === 'undefined' ? undefined : window) {
  return !!view && view.self !== view.top;
}

export function takeCarry(view: Pick<Window,'location'|'history'> = window) {
  const {location,history} = view;
  if (!location.hash.startsWith('#carry=')) return null;
  const code = location.hash.slice(7);
  history.replaceState(history.state,'',location.pathname + location.search);
  return code;
}
