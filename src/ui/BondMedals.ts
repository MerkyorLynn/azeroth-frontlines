import { UNITS } from '../data/units';
import { bondPortrait } from './BondArt';

// Short, unambiguous labels, with the full card name exposed to readers.
const short: Record<number, string> = {
  151: '凯尔', 152: '祖尔', 153: '兰娜', 251: '阿莱克丝', 252: '麦迪', 253: '怀特',
  245: '瓦里安', 240: '安度因', 226: '格雷迈恩', 238: '玛法里奥', 242: '泰兰德',
  227: '珊蒂斯', 236: '玛维', 243: '乌瑟尔', 237: '弗丁', 229: '图拉扬',
  235: '奥蕾莉亚', 234: '卡德加', 233: '洛萨',
  134: '萨尔', 135: '格罗玛什', 143: '雷克萨', 125: '杜隆坦', 133: '萨穆罗',
  142: '索兰莉安', 139: '洛瑟玛', 127: '凯恩', 140: '贝恩', 126: '沃金',
  138: '古尔丹', 148: '玛诺洛斯', 128: '卡加斯',
};
export const shortBondName = (id: number) => short[id] ?? UNITS[id].name;

export function bondMedals(ids: readonly number[]) {
  const faces = ids.map(id => '<img width="32" height="32" decoding="async" loading="lazy" alt="" data-medal="' +
    id + '" src="' + bondPortrait(id) + '">').join('');
  const names = ids.map(id => '<span title="' + UNITS[id].name + '">' + shortBondName(id) + '</span>').join('');
  return '<span class="bond-medals"><span class="bond-faces" aria-hidden="true">' + faces +
    '</span><span class="bond-names">' + names + '</span></span>';
}
