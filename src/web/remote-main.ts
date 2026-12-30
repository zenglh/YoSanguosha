import './style.css';
import { startRemoteApp, type RemoteAppHandle } from './app';

/**
 * phase46 C2：远程客户端唯一产品入口（index.html → remote-main.ts → app.ts）。
 * 只做样式加载与启动；全部接线在 app.ts，模块加载本身不复制规则/不读权威状态。
 * __sgsHandle.getState() 返回 structuredClone 的不可变客户端 store 快照（C2 真浏览器探针/排障用；不含 token/ticket/密钥）。
 */
export function main(): RemoteAppHandle {
  return startRemoteApp();
}

const handle = main();
Object.assign(window, { __sgsHandle: handle });
export default handle;
