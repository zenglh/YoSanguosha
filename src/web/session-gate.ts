/**
 * 对局代号闸门（phase41，纯逻辑、不碰 DOM）。
 *
 * 每开一局 `startNext()` 得到新代号；旧局的 presenter 停留、剪贴板回调、超时托管与
 * `startSession` 收尾都带着自己那一局的代号来问 `isCurrent(gen)`。重开一次代号就变，
 * 旧局迟到的任何东西都过不了闸门，不能写进新局状态或界面。
 */
export class SessionGate {
  private gen = 0;

  /** 当前这一局的代号（0 = 尚未开局） */
  get current(): number {
    return this.gen;
  }

  /** 开新一局：代号 +1 并返回新代号 */
  startNext(): number {
    this.gen += 1;
    return this.gen;
  }

  /** 这个代号是否仍是当前这一局 */
  isCurrent(gen: number): boolean {
    return gen === this.gen;
  }
}
