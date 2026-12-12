import { matchRewards } from '../data/economy';
import type { BattleSettlementReport } from '../types';
import type { PlayerStore } from '../state/PlayerStore';
import { GOLDEN_DECK, opposite } from '../data/units';

export const pieces = ['', '♙', '♘', '♗', '♖', '♕', '♔'];
const value = [0, 100, 320, 330, 510, 920, 25000];
export type Move = { from: number; to: number; ep?: number; rook?: number };
type Position = { board: number[]; ep: number; castles: number; half: number };
const home = [4, 2, 3, 5, 6, 3, 2, 4];
const kingSteps = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];
const jumps = [
  [2, 1],
  [1, 2],
  [-1, 2],
  [-2, 1],
  [-2, -1],
  [-1, -2],
  [1, -2],
  [2, -1],
];
const inside = (x: number, y: number) => x >= 0 && x < 8 && y >= 0 && y < 8;
const rank = (i: number) => Math.floor(i / 8);
const rookBit = (i: number) => (i === 0 ? 1 : i === 7 ? 2 : i === 56 ? 4 : i === 63 ? 8 : 0);
function attacked(b: number[], at: number, side: number) {
  const x = at % 8,
    y = rank(at);
  for (const [dx, dy] of jumps) if (inside(x + dx, y + dy) && b[at + dx + 8 * dy] === -side * 2) return true;
  for (let i = 0; i < 8; i++) {
    const [dx, dy] = kingSteps[i];
    for (let n = 1; inside(x + dx * n, y + dy * n); n++) {
      const p = b[at + (dx + 8 * dy) * n];
      if (!p) continue;
      const t = -p * side;
      if (t === 5 || t === (i < 4 ? 4 : 3) || (n === 1 && (t === 6 || (i >= 4 && t === 1 && dy === -side))))
        return true;
      break;
    }
  }
  return false;
}
function apply(pos: Position, m: Move, promotion = 5): Position {
  const { from, to, ep, rook } = m;
  const board = pos.board.slice(),
    p = board[from],
    pawn = Math.abs(p) === 1;
  const half = pawn || board[to] ? 0 : pos.half + 1;
  board[to] = pawn && [0, 7].includes(rank(to)) ? Math.sign(p) * promotion : p;
  board[from] = 0;
  if (ep != null) board[ep] = 0;
  if (rook != null) {
    board[(from + to) / 2] = board[rook];
    board[rook] = 0;
  }
  const castles = pos.castles & ~(rookBit(from) | rookBit(to) | (p === 6 ? 12 : p === -6 ? 3 : 0));
  return { board, ep: pawn && Math.abs(from - to) === 16 ? (from + to) / 2 : -1, castles, half };
}
export function legalMoves(pos: Position, side: number) {
  const b = pos.board,
    moves: Move[] = [];
  const king = b.indexOf(6 * side);
  const add = (m: Move) => {
    if (!attacked(apply(pos, m).board, m.from === king ? m.to : king, side)) moves.push(m);
  };
  for (let from = 0; from < 64; from++) {
    const type = b[from] * side,
      x = from % 8,
      y = rank(from);
    if (type <= 0) continue;
    if (type === 1) {
      const next = from - 8 * side;
      if (!b[next]) {
        add({ from, to: next });
        if (y === (side === 1 ? 6 : 1) && !b[next - 8 * side]) add({ from, to: next - 8 * side });
      }
      for (const dx of [-1, 1])
        if (inside(x + dx, y - side)) {
          const to = next + dx;
          if (b[to] * side < 0) add({ from, to });
          else if (pos.ep === to) add({ from, to, ep: to + 8 * side });
        }
      continue;
    }
    if (type === 6 && !attacked(b, from, side)) {
      for (const d of [-1, 1]) {
        const rook = from + (d === 1 ? 3 : -4);
        if (
          pos.castles & rookBit(rook) &&
          b[rook] === side * 4 &&
          !b[from + d] &&
          !b[from + 2 * d] &&
          (d > 0 || !b[from - 3]) &&
          !attacked(b, from + d, side)
        )
          add({ from, to: from + 2 * d, rook });
      }
    }
    const dirs = type === 2 ? jumps : type === 3 ? kingSteps.slice(4) : type === 4 ? kingSteps.slice(0, 4) : kingSteps;
    for (const [dx, dy] of dirs) {
      for (let n = 1; inside(x + n * dx, y + n * dy); n++) {
        const to = from + n * (dx + dy * 8);
        if (b[to] * side >= 0 && !b[to]) add({ from, to });
        if (b[to] * side < 0) add({ from, to });
        if (b[to] || type === 2 || type === 6) break;
      }
    }
  }
  return moves;
}
const key = (p: Position, side: number) => [...p.board, p.castles, p.ep, side].join(',');
export function initial(): Position {
  return {
    board: [...home.map((n) => -n), ...Array(8).fill(-1), ...Array(32).fill(0), ...Array(8).fill(1), ...home],
    castles: 15,
    ep: -1,
    half: 0,
  };
}
export function perft(pos: Position, side: number, depth: number): number {
  if (!depth) return 1;
  return legalMoves(pos, side).reduce((n, m) => n + perft(apply(pos, m), -side, depth - 1), 0);
}
function evaluate(p: Position) {
  return p.board.reduce((total, n, i) => {
    const centre = 7 - Math.abs((i % 8) - 3.5) - Math.abs(rank(i) - 3.5);
    return total - Math.sign(n) * (value[Math.abs(n)] + (Math.abs(n) === 6 ? -2 : 4) * centre);
  }, 0);
}
export class Chess {
  pos = initial();
  side = 1;
  selected = -1;
  last?: Move;
  promotion?: Move;
  moves = legalMoves(this.pos, 1);
  private counts = new Map([[key(this.pos, 1), 1]]);
  private start = Date.now();
  ply = 0;
  readonly decks: number[][];
  result?: BattleSettlementReport;
  constructor(private store: PlayerStore) {
    this.decks = [store.deck.slice(), GOLDEN_DECK[opposite(store.faction)]];
  }
  get check() {
    return attacked(this.pos.board, this.pos.board.indexOf(6 * this.side), this.side);
  }
  pick(i: number) {
    if (this.result || this.side < 0 || this.promotion) return;
    const move = this.moves.find((m) => m.from === this.selected && m.to === i);
    if (!move) {
      this.selected = this.pos.board[i] > 0 && this.selected !== i ? i : -1;
      return;
    }
    if (this.pos.board[move.from] === 1 && i < 8) {
      this.promotion = move;
      return;
    }
    this.play(move);
  }
  promote(type: number) {
    if (this.promotion && [2, 3, 4, 5].includes(type)) this.play(this.promotion, type);
  }
  respond() {
    if (this.result || this.side !== -1) return;
    let best = -Infinity,
      choice = this.moves[0];
    for (const move of this.moves) {
      const p = apply(this.pos, move),
        replies = legalMoves(p, 1);
      const score =
        (replies.length
          ? Math.min(...replies.map((m) => evaluate(apply(p, m))))
          : attacked(p.board, p.board.indexOf(6), 1)
            ? 1e6
            : 0) +
        Math.random() * 4;
      if (score > best) {
        best = score;
        choice = move;
      }
    }
    this.play(choice);
  }
  private play(move: Move, promotion = 5) {
    this.pos = apply(this.pos, move, promotion);
    this.promotion = undefined;
    this.selected = -1;
    this.last = move;
    this.side *= -1;
    this.ply++;
    this.moves = legalMoves(this.pos, this.side);
    const k = key(this.pos, this.side),
      count = (this.counts.get(k) ?? 0) + 1;
    this.counts.set(k, count);
    const remaining = this.pos.board.map(Math.abs).filter((n) => n && n !== 6);
    if (!this.moves.length) this.settle(this.check && this.side < 0, this.check ? '将死' : '平局');
    else if (
      count >= 3 ||
      this.pos.half >= 100 ||
      !remaining.length ||
      (remaining.length === 1 && [2, 3].includes(remaining[0]))
    )
      this.settle(false, '平局');
  }
  settle(victory: boolean, reason = '认输') {
    if (this.result) return this.result;
    this.result = {
      matchId: 'chess-' + this.start,
      mode: 'chess',
      victory,
      reason,
      playerFaction: this.store.faction,
      deck: this.decks[0],
      stageNumber: 1,
      stageTitle: '皇家战棋 · ' + this.ply + ' 手',
      durationSec: Math.round((Date.now() - this.start) / 1000),
      crowns: victory ? [3, 0] : reason === '平局' ? [0, 0] : [0, 3],
      damageStats: [],
      mvpKey: null,
      topTankKey: null,
      rewards: matchRewards(this.store.faction, this.decks[0], victory, victory ? 3 : 0, 0),
    };
    this.store.credit(this.result);
    return this.result;
  }
}
