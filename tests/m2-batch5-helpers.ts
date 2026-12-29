import { AiAgent } from '../src/ai/ai-agent';
import {
  CardType, EquipSlot, Notify, Place, Player, Room, Suit, isSkillAnswer,
} from '../src/engine';
import type {
  Agent, Card, CardChoiceRequest, CardRequest, ChoiceRequest, DiscardRequest, PlayAnswer,
  PlayRequest, Presenter, SelectCardsRequest, UseCardAnswer,
} from '../src/engine';

export interface Note { readonly type: Notify; readonly payload: unknown }

export function table(count = 2, seed = 9) {
  const notes: Note[] = [];
  const presenter: Presenter = { onNotify: (type, payload) => void notes.push({ type, payload }) };
  const room = new Room({ seed, presenter, turnLimit: 600 });
  const players: Player[] = [];
  for (let s = 0; s < count; s += 1) {
    players.push(room.addPlayer(new Player(s, s, s === 0 ? '你' : `电脑${s}`, 4, new AiAgent())));
  }
  return { room, players, notes };
}
export const at = (ps: readonly Player[], i: number): Player => {
  const p = ps[i];
  if (!p) throw new Error(`no player ${i}`);
  return p;
};
export const give = (
  room: Room, p: Player, name: string, suit: Suit = Suit.Heart, n = 7,
  type: CardType = CardType.Basic, place: Place = Place.Hand,
): Card => {
  const c = room.createCard(name, suit, n, type);
  p.addCard(c, place);
  room.setCardMapping(c.id, p, place);
  return c;
};
export const wear = (room: Room, p: Player, name: string, slot: EquipSlot, suit: Suit = Suit.Club, n = 1): Card => {
  const c = room.createCard(name, suit, n, CardType.Equip);
  p.equip(c, slot);
  room.setCardMapping(c.id, p, Place.Equip);
  return c;
};
export const stack = (room: Room, specs: Array<[string, Suit, number, CardType?]>) => {
  const cards = specs.map(([name, suit, n, type]) => room.createCard(name, suit, n, type ?? CardType.Basic));
  room.setDrawPile(cards);
  return [...cards];
};


export interface Opts {
  play?: (req: PlayRequest, index: number) => PlayAnswer | null;
  cards?: (req: SelectCardsRequest) => Card[] | null;
  pick?: (candidates: Player[], reason: string) => Player | null;
  choice?: (req: ChoiceRequest) => string;
  invoke?: (skill: string, data?: unknown) => boolean;
  discard?: (req: DiscardRequest) => Card[];
  card?: (req: CardRequest) => Card | null;
  chosen?: (req: CardChoiceRequest) => Card | null;
}
export function scripted(opts: Opts = {}) {
  const plays: PlayRequest[] = [];
  const cardReqs: SelectCardsRequest[] = [];
  const choices: ChoiceRequest[] = [];
  const picks: Array<{ candidates: Player[]; reason: string }> = [];
  const invoked: string[] = [];
  let playIndex = 0;
  const agent: Agent = {
    askForCard: async (_p, req) => (opts.card ? opts.card(req) : null),
    askForUseCard: async (_p, req): Promise<UseCardAnswer | null> => {
      const a = opts.play ? opts.play({ ...req, activeSkills: [] }, playIndex) : null;
      return a && !isSkillAnswer(a) ? a : null;
    },
    askForPlayAction: async (_p, req) => {
      const a = opts.play ? opts.play(req, playIndex) : null;
      playIndex += 1;
      plays.push(req);
      return a;
    },
    askForCards: async (_p, req) => {
      cardReqs.push(req);
      return opts.cards ? opts.cards(req) : req.candidates.slice(0, req.min);
    },
    askForChoice: async (_p, req) => {
      choices.push(req);
      return opts.choice ? opts.choice(req) : (req.choices[0] ?? '');
    },
    askForPlayerChosen: async (_p, candidates, reason) => {
      picks.push({ candidates, reason });
      return opts.pick ? opts.pick(candidates, reason) : null;
    },
    askForSkillInvoke: async (_p, skill, data) => {
      invoked.push(skill);
      return opts.invoke ? opts.invoke(skill, data) : false;
    },
    askForDiscard: async (_p, req) => (opts.discard ? opts.discard(req) : req.candidates.slice(0, req.count)),
    askForCardChosen: async (_p, req) => (opts.chosen ? opts.chosen(req) : (req.visible[0] ?? null)),
  };
  return { agent, plays, cardReqs, choices, picks, invoked };
}
export const used = (notes: readonly Note[], skill: string) =>
  notes.filter((n) => n.type === Notify.SkillUsed).map((n) => n.payload as { player: Player; skill: string; detail: Record<string, unknown> }).filter((p) => p.skill === skill);
export const ofType = <T = Record<string, unknown>>(notes: readonly Note[], type: Notify) =>
  notes.filter((n) => n.type === type).map((n) => n.payload as T);
export const activeNames = (plays: readonly PlayRequest[], index: number) => (plays[index]?.activeSkills ?? []).map((o) => o.skill);
export const skillOnce = (skill: string, rest: (req: PlayRequest, i: number) => PlayAnswer | null = () => null) => {
  let done = false;
  return (req: PlayRequest, i: number): PlayAnswer | null => {
    if (!done && req.activeSkills.some((o) => o.skill === skill)) {
      done = true;
      return { skill };
    }
    return rest(req, i);
  };
};
/** 其他玩家默认应答（不出牌、不响应、不发动） */
export function silent(): Agent {
  return {
    askForCard: async () => null,
    askForUseCard: async () => null,
    askForChoice: async (_p, req) => req.choices[0] ?? '',
    askForPlayerChosen: async () => null,
    askForSkillInvoke: async () => false,
    askForDiscard: async (_p, req) => req.candidates.slice(0, req.count),
    askForCardChosen: async (_p, req) => req.visible[0] ?? null,
  };
}
