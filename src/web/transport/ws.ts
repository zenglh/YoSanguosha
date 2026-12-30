import { PROTOCOL_VERSION, parseClientMessage, parseServerMessage } from '../../protocol';
import type { ClientMessage, ServerMessage } from '../../protocol';

/**
 * phase46 B §4.1：浏览器 WebSocket 传输（唯一碰浏览器凭据/网络的 Web 模块）。
 *
 * 流程：普通 URL 直接同源 `POST /api/bootstrap {}`；若带旧 `#launch=<ticket>` 先去掉 fragment 再
 * 交票，401 时只回退一次 `{}`（phase47 起后端对本机同源 loopback 免票或凭 HttpOnly cookie 刷新，旧票自动恢复）→
 * 响应 `{v:3,token}` → token 只存本实例闭包/内存，发在 WebSocket 首帧 `hello`（kind:'web', version）→
 * 之后每个入站文本帧先 `parseServerMessage`。无自动重连 / resume / localStorage / sessionStorage；token 不进 URL。
 * fetch/location/history/WebSocket 全可注入，Node 单测不碰真实浏览器。
 */

export interface LocationLike {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly protocol: string;
  readonly host: string;
}

export interface HistoryLike {
  readonly state?: unknown;
  replaceState(data: unknown, unused: string, url?: string | null): void;
}

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface FetchInitLike {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly credentials: 'same-origin';
  readonly cache: 'no-store';
}

export type FetchLike = (input: string, init: FetchInitLike) => Promise<FetchResponseLike>;

export interface WebSocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: ((event: { readonly code?: number; readonly reason?: string; readonly wasClean?: boolean }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readonly readyState?: number;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export type TransportErrorKind =
  | 'unreachable'
  | 'ticket-rejected'
  | 'http-error'
  | 'invalid-response'
  | 'socket-error'
  | 'closed-before-open'
  | 'protocol-error';

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TransportError';
  }
}

export interface TransportErrorEvent {
  readonly epoch: number;
  readonly kind: TransportErrorKind;
  readonly message: string;
}

export interface TransportCloseEvent {
  readonly epoch: number;
  readonly code: number;
  readonly reason: string;
  readonly wasClean: boolean;
  readonly userInitiated: boolean;
}

export interface WsTransportOptions {
  /** 本次连接所属 store 连接代次；回调都带它，旧 epoch 帧由 store 丢弃 */
  readonly epoch?: number;
  readonly fetchImpl?: FetchLike;
  readonly location?: LocationLike;
  readonly history?: HistoryLike;
  readonly createWebSocket?: WebSocketFactory;
  readonly clientVersion?: string;
  readonly onMessage: (message: ServerMessage, epoch: number) => void;
  readonly onClose?: (event: TransportCloseEvent) => void;
  readonly onError?: (event: TransportErrorEvent) => void;
}

function defaultLocation(): LocationLike {
  return globalThis.location as unknown as LocationLike;
}

function defaultHistory(): HistoryLike {
  return globalThis.history as unknown as HistoryLike;
}

function defaultFetch(): FetchLike {
  return (input, init) => globalThis.fetch(input, init as unknown as RequestInit);
}

function defaultCreateWebSocket(): WebSocketFactory {
  return (url) => new globalThis.WebSocket(url) as unknown as WebSocketLike;
}

/**
 * 读 `location.hash` 里的 `launch` 参数并**立即**用 history.replaceState 从地址栏去掉该参数
 * （若 hash 只剩空则连 `#` 一并去掉）。返回 ticket（空/无可选旧票时 undefined，按普通无票请求）。
 * 不写任何存储/日志；ticket 只进函数返回值与随后 bootstrap 的请求体。
 */
export function takeLaunchTicket(
  location: Pick<LocationLike, 'pathname' | 'search' | 'hash'>,
  history: Pick<HistoryLike, 'replaceState'> & { readonly state?: unknown },
): string | undefined {
  const hash = location.hash ?? '';
  if (!hash.startsWith('#')) return undefined;
  const params = new URLSearchParams(hash.slice(1));
  if (!params.has('launch')) return undefined;
  const raw = params.get('launch');
  params.delete('launch');
  const rest = params.toString();
  const next = `${location.pathname}${location.search}${rest ? `#${rest}` : ''}`;
  try {
    history.replaceState((history as { readonly state?: unknown }).state ?? null, '', next);
  } catch {
    // 受限沙箱/不透明源：replaceState 不可用时仍不把 ticket 写入任何存储或日志
  }
  return raw !== null && raw !== '' ? raw : undefined;
}

export interface BootstrapDeps {
  readonly fetchImpl?: FetchLike;
  readonly location?: LocationLike;
  readonly history?: HistoryLike;
}

/**
 * 同源 bootstrap：先去掉 `#launch`，再 POST /api/bootstrap；只回内存 token。
 * 普通无票发 `{}`（后端本机同源免票/ cookie 刷新）；旧票被拒只做一次有界回退。
 * 失败抛 TransportError（文案给 UI 显示）：授权被拒 / 服务不可达 / HTTP 错误 / 响应异常。不自动重试。
 */
export async function bootstrapCredential(deps: BootstrapDeps = {}): Promise<string> {
  const location = deps.location ?? defaultLocation();
  const history = deps.history ?? defaultHistory();
  const fetchImpl = deps.fetchImpl ?? defaultFetch();
  const ticket = takeLaunchTicket(location, history);
  const post = (body: Record<string, string>): Promise<FetchResponseLike> =>
    fetchImpl('/api/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  let response: FetchResponseLike;
  try {
    response = await post(ticket !== undefined ? { ticket } : {});
    // 旧启动链接（ticket 已被消费/过期/后端重启换票）时：不在循环里重试 ticket；改以无票请求再取一次。
    // phase47 起同源 loopback 第二次由后端免票新签或凭 HttpOnly cookie 刷新成功；非本机页第二次仍 401/403。
    // 仅 401 做这一条有界回退；403（跨源/错 Host）直接拒绝，绝不无限重试。
    if (ticket !== undefined && response.status === 401) response = await post({});
  } catch {
    throw new TransportError('unreachable', '无法连接本机服务，请确认服务已启动后重试');
  }
  if (response.status === 401 || response.status === 403) {
    // kind 沿用 ticket-rejected 兼容既有 UI/测试名；文案不再要求“启动链接”
    throw new TransportError('ticket-rejected', '无法完成本机连接授权，请从本机启动的页面访问并重试', response.status);
  }
  if (!response.ok) {
    throw new TransportError('http-error', `服务返回错误（HTTP ${response.status}）`, response.status);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TransportError('invalid-response', '服务响应异常，无法取得连接凭据');
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new TransportError('invalid-response', '服务响应异常，无法取得连接凭据');
  }
  const record = payload as Record<string, unknown>;
  if (record.v !== PROTOCOL_VERSION || typeof record.token !== 'string' || record.token.length === 0) {
    throw new TransportError('invalid-response', '服务响应异常，无法取得连接凭据');
  }
  return record.token;
}

export class WsTransport {
  private readonly epoch: number;
  private socket: WebSocketLike | undefined;
  private token: string | undefined;
  private opened = false;
  private started = false;
  private closedByUser = false;
  private finished = false;
  private protocolFailed = false;
  private socketErrored = false;

  constructor(private readonly options: WsTransportOptions) {
    this.epoch = options.epoch ?? 1;
  }

  get currentEpoch(): number {
    return this.epoch;
  }

  get isOpen(): boolean {
    return this.opened && !this.closedByUser && !this.finished && !this.protocolFailed && !this.socketErrored;
  }

  /**
   * 换取 token → 建同源 `/ws` → open 后发送 hello。Promise 在 hello 发出后 resolve；
   * bootstrap 失败/开连前关闭/开连前错误则 reject（TransportError）。不重连。
   */
  start(): Promise<void> {
    if (this.started) return Promise.reject(new TransportError('socket-error', '连接实例只能启动一次'));
    this.started = true;
    if (this.closedByUser) return Promise.reject(new TransportError('closed-before-open', '连接已关闭'));
    const location = this.options.location ?? defaultLocation();
    const history = this.options.history ?? defaultHistory();
    return bootstrapCredential({
      ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {}),
      location,
      history,
    }).then((token) => {
      if (this.closedByUser) throw new TransportError('closed-before-open', '连接已关闭');
      this.token = token;
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${scheme}//${location.host}/ws`;
      let socket: WebSocketLike;
      try {
        socket = (this.options.createWebSocket ?? defaultCreateWebSocket())(url);
      } catch {
        this.token = undefined;
        throw new TransportError('unreachable', '无法连接本机服务，请确认服务已启动后重试');
      }
      this.socket = socket;
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const settleOk = (): void => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const settleErr = (error: TransportError): void => {
          if (settled) return;
          settled = true;
          reject(error);
        };

        socket.onopen = () => {
          if (this.closedByUser || this.finished || this.protocolFailed || this.socketErrored) return;
          this.opened = true;
          const hello: ClientMessage = {
            v: 3,
            t: 'hello',
            client: { kind: 'web', version: this.options.clientVersion ?? '0.1.0' },
            token: this.token ?? '',
          };
          try {
            socket.send(JSON.stringify(hello));
          } catch {
            this.token = undefined;
            this.opened = false;
            this.failProtocol(socket, '无法发送连接握手');
            settleErr(new TransportError('socket-error', '无法发送连接握手'));
            return;
          }
          // hello 已发，连接 token 不再需要留在客户端内存
          this.token = undefined;
          settleOk();
        };

        socket.onmessage = (event) => {
          if (this.closedByUser || this.finished || this.protocolFailed || this.socketErrored) return;
          const raw = event.data;
          if (typeof raw !== 'string') {
            this.failProtocol(socket, '收到非文本服务端消息');
            settleErr(new TransportError('protocol-error', '收到非文本服务端消息'));
            return;
          }
          let json: unknown;
          try {
            json = JSON.parse(raw);
          } catch {
            this.failProtocol(socket, '收到无法解析的服务端消息');
            settleErr(new TransportError('protocol-error', '收到无法解析的服务端消息'));
            return;
          }
          const parsed = parseServerMessage(json);
          if (!parsed.ok) {
            this.failProtocol(socket, '收到不符合协议 v3 的服务端消息');
            settleErr(new TransportError('protocol-error', '收到不符合协议 v3 的服务端消息'));
            return;
          }
          this.options.onMessage(parsed.value, this.epoch);
        };

        socket.onerror = () => {
          if (this.closedByUser || this.finished || this.protocolFailed || this.socketErrored) return;
          this.socketErrored = true;
          this.opened = false;
          this.token = undefined;
          this.options.onError?.({ epoch: this.epoch, kind: 'socket-error', message: '连接发生错误' });
          settleErr(new TransportError('socket-error', '连接发生错误'));
        };

        socket.onclose = (event) => {
          if (this.finished) return;
          this.finished = true;
          this.opened = false;
          this.token = undefined;
          const userInitiated = this.closedByUser;
          if (!settled) settleErr(new TransportError('closed-before-open', '连接在就绪前被关闭'));
          this.options.onClose?.({
            epoch: this.epoch,
            code: typeof event.code === 'number' ? event.code : 0,
            reason: typeof event.reason === 'string' ? event.reason : '',
            wasClean: event.wasClean === true,
            userInitiated,
          });
        };
      });
    });
  }

  /** 发送一帧客户端消息：仅在 open 且经 parseClientMessage 校验后发送；未连/已关/非法返回 false */
  send(message: ClientMessage): boolean {
    if (!this.isOpen || !this.socket) return false;
    const parsed = parseClientMessage(message);
    if (!parsed.ok) return false;
    try {
      this.socket.send(JSON.stringify(parsed.value));
      return true;
    } catch {
      return false;
    }
  }

  /** 用户主动关闭（leave/返回设置/切新局）：不再回调业务消息，不重连、不复用 token */
  close(): void {
    if (this.closedByUser) return;
    this.closedByUser = true;
    this.opened = false;
    this.token = undefined;
    const socket = this.socket;
    if (!socket) return;
    try {
      socket.close(1000, 'client-close');
    } catch {
      // 已断开
    }
  }

  private failProtocol(socket: WebSocketLike, message: string): void {
    if (this.protocolFailed) return;
    this.protocolFailed = true;
    this.opened = false;
    this.token = undefined;
    this.options.onError?.({ epoch: this.epoch, kind: 'protocol-error', message });
    try {
      socket.close(1008, 'protocol-error');
    } catch {
      // 已断开
    }
  }
}
