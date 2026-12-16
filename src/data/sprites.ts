import type { FactionId } from '../types';
import { ARENAS, arenaKey, type ArenaId } from './arenas';
export interface Sheet {
  name: string;
  cols: number;
  walkCols?: number;
  facesRight: boolean;
  rows: string[];
  url: string;
}

const sheet = (name: string, cols: number, facesRight: boolean, kits: string, walkCols?: number): Sheet => ({
  name,
  cols,
  walkCols,
  facesRight,
  rows: kits.split(' '),
  url: `./assets/sprites/${name}.webp`,
});

export const SPRITE_SHEETS = [
  sheet(
    'horde-enemy',
    3,
    false,
    'horde_axe horde_rogue horde_tauren horde_shield horde_troll horde_ranger horde_shaman horde_gunner',
  ),
  sheet(
    'chibi-company',
    3,
    true,
    'horde_peon horde_wolfrider horde_witchdoc horde_ogre horde_spellbreaker horde_kodo horde_sapper horde_warlock',
  ),
  sheet(
    'chibi-reinforcements',
    3,
    true,
    'epic_korkron epic_totem epic_wyvern epic_shredder epic_zandalari epic_moknathal epic_apothecary epic_sunfury',
  ),
  sheet(
    'chibi-vanguard',
    3,
    true,
    'leg_durotan leg_voljin leg_cairne leg_kargath leg_zaela leg_aethas leg_gallywix leg_saurfang',
  ),
  sheet(
    'ink-company',
    3,
    true,
    'myth_samuro myth_thrall myth_grommash myth_sylvanas myth_garrosh myth_guldan myth_lorthemar myth_baine',
  ),
  sheet(
    'royal-enemy',
    3,
    true,
    'myth_nathanos myth_rastakhan myth_rexxar myth_zeppelin myth_pitlord ally_beastmaster ally_arcanemage ally_darkranger',
  ),
  sheet(
    'royal-company',
    3,
    false,
    'ally_footman ally_si7 ally_dwarf ally_paladin ally_pikeman ally_sentinel ally_kirintor ally_rifleman',
  ),
  sheet('chibi-bosses', 9, true, 'boss_varian boss_jaina boss_uther boss_muradin boss_tyrande boss_arthas'),
  sheet('horde-apex-mythics', 9, true, 'myth_illidan_boss myth_arthas_lichking'),
  sheet('horde-solarian', 9, true, 'myth_solarian'),
  sheet(
    'alliance-heroes-a',
    3,
    false,
    'ally_hero_maiev ally_hero_tirion ally_hero_malfurion ally_hero_alleria ally_hero_lothar ally_hero_khadgar ally_hero_magni ally_hero_mekkatorque',
  ),
  sheet(
    'alliance-heroes-b',
    3,
    false,
    'ally_hero_turalyon ally_hero_antonidas ally_hero_shandris ally_hero_falstad ally_hero_genn ally_hero_bolvar ally_hero_nesingwary ally_hero_velen',
  ),
  sheet(
    'alliance-legion-a',
    3,
    false,
    'myth_anduin myth_cenarius ally_vindicator ally_beardruid ally_steamtank ally_gryphon ally_lightforged ally_voidranger',
  ),
  sheet('alliance-legion-b', 3, false, 'ally_gyrocopter ally_dryad ally_priest ally_worgen ally_kultiran'),
  sheet(
    'royale-100-expansion',
    3,
    false,
    'horde_batrider horde_demolisher ally_mortar ally_hippogryph ally_arcanegolem ally_knight ally_glaivethrower',
  ),
];
export const RANGED_SHEETS = [
  sheet(
    'warcraft-ranged-left',
    6,
    false,
    'myth_sylvanas epic_wyvern horde_sapper leg_gallywix ally_darkranger boss_tyrande',
  ),
  sheet(
    'warcraft-ranged-right',
    6,
    true,
    'horde_ranger horde_troll horde_gunner ally_hero_alleria ally_hero_shandris ally_sentinel ally_rifleman',
  ),
];
export const MOTION_SHEETS = [
  sheet('mythic-reds-motion', 8, true, 'boss_jaina myth_illidan_boss myth_arthas_lichking myth_sylvanas', 4),
  sheet(
    'horde-vanguard-motion',
    6,
    true,
    'horde_axe horde_rogue horde_tauren horde_shield horde_troll horde_ranger horde_shaman horde_gunner',
    3,
  ),
  sheet(
    'alliance-vanguard-motion',
    6,
    true,
    'ally_footman ally_si7 ally_dwarf ally_paladin ally_pikeman ally_sentinel ally_kirintor ally_rifleman',
    3,
  ),
];
export const uiAsset = (name: string) => `./assets/ui/warcraft-${name}`;
export const FX = { crimson: 0, emerald: 1, burst: 2, victory: 3, shadow: 4, arrow: 5, siege: 6, magic: 7 };
export const PEDESTALS = { horde: 0, alliance: 1, boss: 2 };
const expansion = sheet('roster-v33', 3, true, 'v33_151 v33_152 v33_153 v33_154 v33_251 v33_252 v33_253 v33_254');
// Override only the repainted actors. Older deployments keep the original sheet.
const repainted = sheet('roster-v34', 3, true, 'v33_151 v33_253');
const sunfury = sheet('roster-v35', 3, true, 'epic_sunfury');
const loading = new Set<Sheet>();
export const ALL_SHEETS = [...SPRITE_SHEETS, ...RANGED_SHEETS, ...MOTION_SHEETS, expansion, repainted, sunfury];

export interface Cell {
  sheet: Sheet;
  row: number;
}
function index(sheets: Sheet[]) {
  const lookup: Record<string, Cell> = {};
  for (const sheet of sheets) sheet.rows.forEach((kit, row) => (lookup[kit] = { sheet, row }));
  return lookup;
}
const motionLookup = index(MOTION_SHEETS);
export const portraits = { ...index(SPRITE_SHEETS), ...index([expansion, repainted, sunfury]), ...motionLookup };
const overrides = RANGED_SHEETS.map((s) => index([s]));
// A reserve can inspect an existing sheet, but must not request an off-deck atlas.
export function spriteCell(kit: string, wantRight: boolean) {
  return motionLookup[kit] ?? overrides[+wantRight][kit] ?? overrides[+!wantRight][kit] ?? portraits[kit];
}
export function spriteFor(kit: string, wantRight: boolean) {
  const atlas = portraits[kit]?.sheet;
  if ((atlas === expansion || atlas === repainted || atlas === sunfury) && typeof document !== 'undefined' &&
      !loaded.has(atlas.name) && !loading.has(atlas)) {
    loading.add(atlas);
    void readArt(atlas.name, atlas.url, atlas.cols * 192, atlas.rows.length * 192, false)
      .finally(() => loading.delete(atlas));
  }
  return spriteCell(kit, wantRight);
}

export const royaleArt = {
  frames: ['royale-card-frames.webp', 3840, 1152],
  towers: ['royale-strongholds-and-towers.webp', 1536, 1024],
  towersNorth: ['royale-towers-north.webp', 1024, 1024],
  relics: ['royale-ui-relics.webp', 1024, 512],
  sanctuary: ['royale-talent-sanctuary-bg.jpg', 1280, 720],
} as const;
export const loaded = new Map<string, HTMLImageElement>();
type Listener = (key: string, img: HTMLImageElement) => void;
const listeners = new Set<Listener>();
export function observeArt(fn: Listener) {
  listeners.add(fn);
  loaded.forEach((image, key) => fn(key, image));
  return () => listeners.delete(fn);
}
// Only the frontier has faction banners baked into its painted walls.
// Composite upright halves once per renderer. Neutral maps use their original image.
export class BoardArt {
  private mirrored?: HTMLCanvasElement;
  image(key: string, bottom: FactionId, top: FactionId) {
    const base = loaded.get(key);
    if (!base || bottom !== top || key !== arenaKey('durotar_elwynn', bottom)) return base;
    if (this.mirrored) return this.mirrored;
    const north = loaded.get(arenaKey('durotar_elwynn', bottom === 'horde' ? 'alliance' : 'horde'));
    if (!north) return base;
    const board = document.createElement('canvas');
    const ctx = board.getContext('2d');
    if (!ctx) return base;
    const w = board.width = base.naturalWidth, h = board.height = base.naturalHeight;
    ctx.drawImage(north, 0, 0, w, h);
    const river = ctx.createLinearGradient(0, h * .48, 0, h * .52);
    river.addColorStop(0, '#fff');
    river.addColorStop(1, '#fff0');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = river;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.drawImage(base, 0, 0, w, h);
    this.mirrored = board;
    return board;
  }
}

export function boardKey(id: ArenaId, faction: FactionId) {
  const key = arenaKey(id, faction);
  return loaded.has(key) ? key : arenaKey(ARENAS[0].id, faction);
}
async function readArt(name: string, url: string, width = 0, height = 0, optional = false) {
  for (let attempt = 0; ; attempt++) {
    const img = new Image();
    img.decoding = 'async';
    const path = attempt ? url + (url.includes('?') ? '&' : '?') + 'retry=' + Date.now() : url;
    try {
      if (optional) {
        const res = await fetch(path, { headers: { Accept: 'image/*, text/html' } });
        if (!res.ok || !res.headers.get('Content-Type')?.startsWith('image/')) throw Error('Pending');
        const bytes = new Uint8Array(await res.arrayBuffer());
        // Some browsers decode truncated JPEGs. Wait for the actual end marker.
        if (
          url.endsWith('.jpg')
            ? bytes.at(-2) !== 255 || bytes.at(-1) !== 217
            : bytes.length < 12 ||
              String.fromCharCode(...bytes.subarray(8, 12)) !== 'WEBP' ||
              new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) + 8 !== bytes.length
        )
          throw Error('Writing');
        img.src = URL.createObjectURL(new Blob([bytes], { type: res.headers.get('Content-Type')! }));
      } else img.src = path;
      await img.decode();
      if (width && (img.naturalWidth !== width || img.naturalHeight !== height)) throw Error('Incomplete atlas');
    } catch {
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
      if (!optional && attempt >= 2) return;
      await new Promise((resolve) => setTimeout(resolve, Math.min(30000, 2000 * 2 ** Math.min(attempt, 4))));
      continue;
    }
    // Canvas consumers keep the decoded image. CSS may need the asset later,
    // so reference its cacheable URL, never a revoked Blob URL.
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    loaded.set(name, img);
    document.documentElement.style.setProperty('--art-' + name, 'url("' + new URL(path, document.baseURI).href + '")');
    document.documentElement.classList.add('has-' + name);
    for (const fn of listeners) fn(name, img);
    return;
  }
}
export function loadArt() {
  const loadBoard = (key: string, file: string) =>
    readArt(key, './assets/royale/royale-battlefield-' + file + '.jpg', 1024, 1536, true);
  for (const map of ARENAS) void loadBoard(arenaKey(map.id), map.file);
  void loadBoard(arenaKey('durotar_elwynn', 'alliance'), 'elwynn-durotar');
  // The card atlas ships with the UI. Load its URL directly and check the cell grid before use.
  // HUD images are also CSS backgrounds. Decode their original URLs once so CSS can reuse them.
  for (const [key, [file, w, h]] of Object.entries(royaleArt))
    void readArt(key, (key === 'frames' ? './assets/ui/retina/' : './assets/royale/') + file + (key === 'frames' ? '?v=24' : ''), w, h, key !== 'frames' && key !== 'relics');
  for (const sheet of ALL_SHEETS) {
    if (sheet === expansion || sheet === repainted || sheet === sunfury) continue;
    void readArt(
      sheet.name,
      sheet.url,
      sheet.cols * 192,
      sheet.rows.length * 192,
      sheet.name === 'royale-100-expansion',
    );
  }
  void readArt('hall', uiAsset('dual-faction-hall.jpg') + '?v=26');
}
