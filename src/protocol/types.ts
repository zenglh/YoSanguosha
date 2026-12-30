/**
 * 协议 v3 的纯 DTO 定义（phase48；由 phase46 v2 展示字段演进而来，规范见主 spec protocol/wire-v3）。
 * v3 在 v2 展示/结构化字段之上新增选将前权威投影帧 `identity`（ViewerState，只含观察者可见角色）；
 * 答案/控制帧/计时语义不变。v1/v2 仅作冻结历史合同，不解析、不协商。
 * 只依赖 TypeScript 自身；不 import engine/ai/web/server/shared/Node/DOM。
 */

export type GameMode = '1v1' | 'identity5';
export type TimerPreset = 30 | 60 | 120 | 'unlimited';

export type SuitKey = 'spade' | 'club' | 'heart' | 'diamond' | 'nosuit' | 'nosuitRed' | 'nosuitBlack';
export type CardTypeKey = 'basic' | 'trick' | 'equip';
export type PhaseKey =
  | 'roundStart'
  | 'start'
  | 'judge'
  | 'draw'
  | 'play'
  | 'discard'
  | 'finish'
  | 'notActive';
export type RoleKey = 'lord' | 'loyalist' | 'rebel' | 'renegade';
export type KingdomKey = 'wei' | 'shu' | 'wu' | 'qun';
export type EquipSlotKey = 'weapon' | 'armor' | 'offensiveHorse' | 'defensiveHorse';
export type LogKind =
  | 'system'
  | 'turn'
  | 'phase'
  | 'draw'
  | 'use'
  | 'respond'
  | 'skill'
  | 'discard'
  | 'obtain'
  | 'equip'
  | 'damage'
  | 'heal'
  | 'judge'
  | 'dying'
  | 'death'
  | 'result'
  | 'info'
  | 'private';

export interface SubcardView {
  readonly id: number;
  readonly objectName: string;
  readonly suit: SuitKey;
  readonly number: number;
  readonly type: CardTypeKey;
}

export interface CardView {
  readonly id: number;
  readonly objectName: string;
  readonly suit: SuitKey;
  readonly number: number;
  readonly type: CardTypeKey;
  readonly subcards?: readonly number[];
  readonly viewAsSkill?: string;
  readonly recast?: boolean;
  /** 虚拟牌有子牌时与 subcards 同长同序的展示用实体牌面（只读展示，不是可回包对象）。 */
  readonly subcardViews?: readonly SubcardView[];
}

export interface LogEntry {
  readonly kind: LogKind;
  readonly text: string;
}

export type HintValue =
  | string
  | number
  | boolean
  | null
  | { readonly kind: 'seat'; readonly seat: number }
  | { readonly kind: 'card'; readonly card: CardView }
  | readonly HintValue[]
  | { readonly [key: string]: HintValue };

export interface PromptHint {
  readonly [key: string]: HintValue;
}

export interface OfferedCard {
  readonly optionId: string;
  readonly card: CardView;
}

export interface ViewAsPlanView {
  readonly skill: string;
  readonly intent: 'use' | 'recast';
  readonly sourceCardIds: readonly number[];
}

export interface PlayCandidate {
  readonly optionId: string;
  readonly card: CardView;
  readonly requiresTargets: boolean;
  readonly minTargets: number;
  readonly viewAs?: ViewAsPlanView;
}

export interface SeatRef {
  readonly seat: number;
  readonly name: string;
  readonly controller: 'human' | 'ai';
}

// ── 客户端 → 服务端 ──────────────────────────────────────────────────────────

export interface StartSetup {
  readonly mode: GameMode;
  readonly timer: TimerPreset;
  readonly seed?: number;
  readonly debug?: {
    readonly players?: 2 | 5 | 6 | 7 | 8;
    readonly seat?: number;
  };
}

export interface AnswerPass { readonly kind: 'pass'; }
export interface AnswerSkill { readonly kind: 'skill'; readonly skill: string; }
export interface AnswerUse { readonly kind: 'use'; readonly optionId: string; readonly targetSeats: readonly number[]; }
export interface AnswerCard { readonly kind: 'card'; readonly optionId: string; }
export interface AnswerCards { readonly kind: 'cards'; readonly optionIds: readonly string[]; }
export interface AnswerChoice { readonly kind: 'choice'; readonly value: string; }
export interface AnswerSeat { readonly kind: 'seat'; readonly seat: number; }
export interface AnswerSeats { readonly kind: 'seats'; readonly seats: readonly number[]; }
export interface AnswerInvoke { readonly kind: 'invoke'; readonly value: boolean; }
export interface AnswerHiddenHand { readonly kind: 'hidden-hand'; }
export interface AnswerGuanxing { readonly kind: 'guanxing'; readonly top: readonly string[]; readonly bottom: readonly string[]; }

export type Answer =
  | AnswerPass
  | AnswerSkill
  | AnswerUse
  | AnswerCard
  | AnswerCards
  | AnswerChoice
  | AnswerSeat
  | AnswerSeats
  | AnswerInvoke
  | AnswerHiddenHand
  | AnswerGuanxing;

export type ClientCommand =
  | 'hello'
  | 'start'
  | 'answer'
  | 'cancel'
  | 'ack'
  | 'queryTargets'
  | 'restart'
  | 'leave'
  | 'resume';

export interface ClientHello { readonly v: 3; readonly t: 'hello'; readonly client: { readonly kind: 'web' | 'godot' | 'test'; readonly version: string }; readonly token: string; }
export interface ClientStart { readonly v: 3; readonly t: 'start'; readonly setup: StartSetup; }
export interface ClientAnswer { readonly v: 3; readonly t: 'answer'; readonly requestId: string; readonly answer: Answer; }
export interface ClientCancel { readonly v: 3; readonly t: 'cancel'; readonly requestId: string; }
export interface ClientAck { readonly v: 3; readonly t: 'ack'; readonly seq: number; }
export interface ClientQueryTargets { readonly v: 3; readonly t: 'queryTargets'; readonly queryId: string; readonly requestId: string; readonly optionId: string; readonly selectedSeats: readonly number[]; }
export interface ClientRestart { readonly v: 3; readonly t: 'restart'; }
export interface ClientLeave { readonly v: 3; readonly t: 'leave'; }
export interface ClientResume { readonly v: 3; readonly t: 'resume'; readonly resumeToken: string; }

export type ClientMessage =
  | ClientHello
  | ClientStart
  | ClientAnswer
  | ClientCancel
  | ClientAck
  | ClientQueryTargets
  | ClientRestart
  | ClientLeave
  | ClientResume;

// ── 服务端 → 客户端 ──────────────────────────────────────────────────────────

export type PromptTimer =
  | { readonly mode: 'finite'; readonly timeoutMs: 30000 | 60000 | 120000 }
  | { readonly mode: 'unlimited' };

export type ErrorCode =
  | 'UNSUPPORTED_VERSION'
  | 'UNAUTHENTICATED'
  | 'INVALID_MESSAGE'
  | 'INVALID_SETUP'
  | 'ALREADY_STARTED'
  | 'NOT_STARTED'
  | 'NOT_FINISHED'
  | 'INVALID_ANSWER'
  | 'STALE_REQUEST'
  | 'INVALID_QUERY'
  | 'INVALID_ACK'
  | 'RESUME_UNSUPPORTED'
  | 'SESSION_LIMIT'
  | 'PAYLOAD_TOO_LARGE'
  | 'SLOW_CONSUMER'
  | 'INTERNAL';

export type ByeReason =
  | 'left'
  | 'finished-expired'
  | 'idle-expired'
  | 'slow-consumer'
  | 'server-shutdown'
  | 'protocol-error';

export interface ErrorRef {
  readonly command?: ClientCommand;
  readonly requestId?: string;
  readonly queryId?: string;
}

export interface PlayerView {
  readonly seat: number;
  readonly name: string;
  readonly controller: 'human' | 'ai';
  readonly generalId: string | null;
  readonly kingdom: KingdomKey | null;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly dying: boolean;
  readonly faceDown: boolean;
  readonly chained: boolean;
  readonly phase: PhaseKey;
  readonly handCount: number;
  readonly equips: readonly { readonly slot: EquipSlotKey; readonly card: CardView }[];
  readonly judgeZone: readonly CardView[];
  readonly buqu: readonly CardView[];
  readonly role: RoleKey | null;
  readonly isLord: boolean;
  /** 仅观察者以外且存活的座位给出；本人/阵亡者不出现。 */
  readonly distanceFromViewer?: number;
}

export interface ViewerState {
  readonly turnSeat: number | null;
  readonly players: readonly PlayerView[];
  readonly hand: readonly CardView[];
  /** 观察者自己的攻击范围（有观察者 Players 的已开局状态给出）。 */
  readonly viewerAttackRange?: number;
}

export interface OutcomeView {
  readonly winnerSeats: readonly number[];
  readonly revealedRoles: readonly { readonly seat: number; readonly role: RoleKey }[];
  readonly turn?: number;
}

export type StateChangeMotion =
  | 'cards-drawn'
  | 'cards-discarded'
  | 'cards-obtained'
  | 'grace-distribution'
  | 'equip-changed'
  | 'delayed-trick-placed'
  | 'delayed-trick-moved'
  | 'delayed-trick-cleared'
  | 'nullified'
  | 'choice-made'
  | 'card-declined'
  | 'use-card-declined'
  | 'skill-declined';

export const STATE_CHANGE_MOTIONS: readonly StateChangeMotion[] = [
  'cards-drawn',
  'cards-discarded',
  'cards-obtained',
  'grace-distribution',
  'equip-changed',
  'delayed-trick-placed',
  'delayed-trick-moved',
  'delayed-trick-cleared',
  'nullified',
  'choice-made',
  'card-declined',
  'use-card-declined',
  'skill-declined',
];

export type GameEvent =
  | { readonly kind: 'game-started'; readonly state: ViewerState }
  | { readonly kind: 'turn-started'; readonly seat: number; readonly extra: boolean; readonly turn?: number; readonly state: ViewerState }
  | { readonly kind: 'turn-ended'; readonly seat: number; readonly extra: boolean; readonly state: ViewerState }
  | { readonly kind: 'phase-changed'; readonly seat: number; readonly phase: PhaseKey; readonly skipped: boolean; readonly state: ViewerState }
  | { readonly kind: 'cards-revealed'; readonly cards: readonly CardView[]; readonly bySeat?: number; readonly reason?: string; readonly state: ViewerState }
  | { readonly kind: 'grace-picked'; readonly seat: number; readonly card: CardView; readonly state: ViewerState }
  | { readonly kind: 'grace-finished'; readonly state: ViewerState }
  | { readonly kind: 'card-used'; readonly seat: number; readonly card: CardView; readonly targetSeats: readonly number[]; readonly state: ViewerState }
  | { readonly kind: 'card-responded'; readonly seat: number; readonly card: CardView; readonly fromSeat?: number; readonly state: ViewerState }
  | { readonly kind: 'damage'; readonly seat: number; readonly amount: number; readonly fromSeat?: number; readonly card?: CardView; readonly state: ViewerState }
  | { readonly kind: 'damage-prevented'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'hp-recovered'; readonly seat: number; readonly amount: number; readonly state: ViewerState }
  | { readonly kind: 'hp-lost'; readonly seat: number; readonly amount: number; readonly state: ViewerState }
  | { readonly kind: 'dying-entered'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'dying-resolved'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'judge-finished'; readonly seat: number; readonly card: CardView; readonly good: boolean; readonly reason?: string; readonly pattern?: string; readonly effectiveSuit?: SuitKey; readonly verdict: string; readonly state: ViewerState }
  | { readonly kind: 'died'; readonly seat: number; readonly state: ViewerState }
  | { readonly kind: 'turned-over'; readonly seat: number; readonly faceDown: boolean; readonly state: ViewerState }
  | { readonly kind: 'chained'; readonly seat: number; readonly chained: boolean; readonly reason?: string; readonly state: ViewerState }
  | { readonly kind: 'skill-used'; readonly seat: number; readonly skill: string; readonly state: ViewerState }
  | { readonly kind: 'pindian'; readonly skill: string; readonly initiatorSeat: number; readonly targetSeat: number; readonly initiatorCard: CardView; readonly targetCard: CardView; readonly winnerSeat: number | null; readonly state: ViewerState }
  | { readonly kind: 'state-changed'; readonly motion: StateChangeMotion; readonly state: ViewerState };

export type PromptKind =
  | 'play'
  | 'use-card'
  | 'respond-card'
  | 'select-cards'
  | 'discard'
  | 'choice'
  | 'choose-player'
  | 'choose-players'
  | 'invoke-skill'
  | 'choose-card'
  | 'guanxing';

export type PromptTone = 'act' | 'danger';

export interface PromptBanner {
  readonly text: string;
  readonly tone: PromptTone;
}

export interface PromptChoiceLabel {
  readonly value: string;
  readonly label: string;
}

/** 服务端生成的提示展示与交互政策（只依主 prompt 字段，不是规则判据）。 */
export interface PromptView {
  readonly banner: PromptBanner;
  readonly cancelAllowed: boolean;
  readonly singleClick: boolean;
  readonly panelTitle?: string;
  readonly choiceLabels?: readonly PromptChoiceLabel[];
}

export const PROMPT_TONES: readonly PromptTone[] = ['act', 'danger'];

export interface PromptBodyBase {
  readonly kind: PromptKind;
  readonly seat: number;
  readonly view: PromptView;
}

export interface PlayPrompt extends PromptBodyBase {
  readonly kind: 'play';
  readonly candidates: readonly PlayCandidate[];
  readonly activeSkills: readonly { readonly skill: string; readonly label: string }[];
  readonly purpose?: 'collateral' | 'blade' | 'luanwu';
  readonly subjectSeat?: number;
  readonly allowedTargetSeats?: readonly number[];
}

export interface UseCardPrompt extends PromptBodyBase {
  readonly kind: 'use-card';
  readonly candidates: readonly PlayCandidate[];
  readonly purpose?: 'collateral' | 'blade' | 'luanwu';
  readonly subjectSeat?: number;
  readonly allowedTargetSeats?: readonly number[];
}

export interface RespondContextView {
  readonly kind: 'rescue' | 'nullify' | 'liege' | 'tribute' | 'retrial';
  readonly targetSeat?: number;
  readonly card?: CardView;
  readonly fromSeat?: number;
  readonly skill?: string;
  readonly judgePattern?: string;
  readonly judgeGood?: boolean;
  readonly judgeReason?: string;
  readonly judgeRelatedSeat?: number;
}

export interface RespondCardPrompt extends PromptBodyBase {
  readonly kind: 'respond-card';
  readonly options: readonly OfferedCard[];
  readonly method: 'use' | 'response';
  readonly pattern: string;
  readonly promptKey: string;
  readonly fromSeat?: number;
  readonly againstCard?: CardView;
  readonly context?: RespondContextView;
}

export interface SelectCardsPrompt extends PromptBodyBase {
  readonly kind: 'select-cards';
  readonly reason: string;
  readonly options: readonly OfferedCard[];
  readonly min: number;
  readonly max: number;
  readonly purpose?: 'cost' | 'pick' | 'give';
  readonly forced: boolean;
  readonly hint: PromptHint;
}

export interface DiscardPrompt extends PromptBodyBase {
  readonly kind: 'discard';
  readonly options: readonly OfferedCard[];
  readonly count: number;
  readonly reason?: string;
  readonly purpose?: 'viewAs';
  readonly asCard?: string;
  readonly allowCancel: boolean;
}

export interface ChoicePrompt extends PromptBodyBase {
  readonly kind: 'choice';
  readonly skill: string;
  readonly choices: readonly string[];
  readonly hint: PromptHint;
}

export interface ChoosePlayerPrompt extends PromptBodyBase {
  readonly kind: 'choose-player';
  readonly candidateSeats: readonly number[];
  readonly reason: string;
}

export interface ChoosePlayersPrompt extends PromptBodyBase {
  readonly kind: 'choose-players';
  readonly candidateSeats: readonly number[];
  readonly min: number;
  readonly max: number;
  readonly reason: string;
}

export interface InvokeSkillPrompt extends PromptBodyBase {
  readonly kind: 'invoke-skill';
  readonly skill: string;
  readonly hint: PromptHint;
}

export interface ChooseCardPrompt extends PromptBodyBase {
  readonly kind: 'choose-card';
  readonly targetSeat: number;
  readonly options: readonly OfferedCard[];
  readonly handCount: number;
  readonly reason: string;
}

export interface GuanxingPrompt extends PromptBodyBase {
  readonly kind: 'guanxing';
  readonly cards: readonly OfferedCard[];
  readonly reason: 'guanxing';
}

export type PromptBody =
  | PlayPrompt
  | UseCardPrompt
  | RespondCardPrompt
  | SelectCardsPrompt
  | DiscardPrompt
  | ChoicePrompt
  | ChoosePlayerPrompt
  | ChoosePlayersPrompt
  | InvokeSkillPrompt
  | ChooseCardPrompt
  | GuanxingPrompt;

export type DisplayMessage =
  | { readonly v: 3; readonly t: 'identity'; readonly seq: number; readonly state: ViewerState }
  | { readonly v: 3; readonly t: 'started'; readonly seq: number; readonly gameId: string; readonly viewerSeat: number; readonly setup: { readonly mode: GameMode; readonly timer: TimerPreset; readonly seatCount: number; readonly seed: number; readonly explicitSeed: boolean }; readonly players: readonly SeatRef[] }
  | { readonly v: 3; readonly t: 'event'; readonly seq: number; readonly event: GameEvent }
  | { readonly v: 3; readonly t: 'log'; readonly seq: number; readonly entries: readonly LogEntry[] }
  | { readonly v: 3; readonly t: 'prompt'; readonly seq: number; readonly requestId: string; readonly prompt: PromptBody; readonly timer: PromptTimer }
  | { readonly v: 3; readonly t: 'promptClosed'; readonly seq: number; readonly requestId: string; readonly reason: 'answered' | 'timeout' | 'cancelled' }
  | { readonly v: 3; readonly t: 'gameOver'; readonly seq: number; readonly outcome: OutcomeView };

/** 需要分配展示 seq 的帧：`seq` 由 ConnectionChannel 入队时写入。 */
export type DisplayPayload =
  | Omit<Extract<DisplayMessage, { t: 'identity' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'started' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'event' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'log' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'prompt' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'promptClosed' }>, 'seq'>
  | Omit<Extract<DisplayMessage, { t: 'gameOver' }>, 'seq'>;

export type ServerMessage =
  | DisplayMessage
  | { readonly v: 3; readonly t: 'hello'; readonly protocol: 3; readonly serverVersion: string; readonly connectionId: string; readonly resumable: false }
  | { readonly v: 3; readonly t: 'targets'; readonly queryId: string; readonly requestId: string; readonly optionId: string; readonly legalSeats: readonly number[] }
  | { readonly v: 3; readonly t: 'error'; readonly code: ErrorCode; readonly message: string; readonly ref?: ErrorRef }
  | { readonly v: 3; readonly t: 'bye'; readonly reason: ByeReason; readonly message?: string };

export const PROTOCOL_VERSION = 3 as const;

export const ERROR_CODES: readonly ErrorCode[] = [
  'UNSUPPORTED_VERSION',
  'UNAUTHENTICATED',
  'INVALID_MESSAGE',
  'INVALID_SETUP',
  'ALREADY_STARTED',
  'NOT_STARTED',
  'NOT_FINISHED',
  'INVALID_ANSWER',
  'STALE_REQUEST',
  'INVALID_QUERY',
  'INVALID_ACK',
  'RESUME_UNSUPPORTED',
  'SESSION_LIMIT',
  'PAYLOAD_TOO_LARGE',
  'SLOW_CONSUMER',
  'INTERNAL',
];

export const BYE_REASONS: readonly ByeReason[] = [
  'left',
  'finished-expired',
  'idle-expired',
  'slow-consumer',
  'server-shutdown',
  'protocol-error',
];

export const PROMPT_KINDS: readonly PromptKind[] = [
  'play',
  'use-card',
  'respond-card',
  'select-cards',
  'discard',
  'choice',
  'choose-player',
  'choose-players',
  'invoke-skill',
  'choose-card',
  'guanxing',
];

export const GAME_MODES: readonly GameMode[] = ['1v1', 'identity5'];
export const TIMER_PRESETS: readonly TimerPreset[] = [30, 60, 120, 'unlimited'];
export const FINITE_TIMER_MS: readonly (30000 | 60000 | 120000)[] = [30000, 60000, 120000];
