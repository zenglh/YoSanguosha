import type { Plugin } from 'vite';

/**
 * phase46 C2：Vite 构建期客户端边界。
 * 在 generateBundle 检查每个输出 chunk 的 moduleIds：只要模块图里出现 engine/ai/server 源码
 * 或 Node 内置模块，立即抛错使构建非零失败（负例见 tests/server/vite-boundary.test.ts）。
 */
export interface ChunkLike {
  readonly type: string;
  readonly moduleIds?: readonly string[];
}

const FORBIDDEN_SOURCE = /(^|\/)src\/(engine|ai|server)(\/|$)/;
const NODE_BUILTIN = /^(\0)?node:/;

function normalize(id: string): string {
  return id.split('\\').join('/');
}

export function assertClientBoundary(bundle: Readonly<Record<string, ChunkLike>>): void {
  const violations: string[] = [];
  for (const [fileName, item] of Object.entries(bundle)) {
    if (item.type !== 'chunk') continue;
    for (const id of item.moduleIds ?? []) {
      const norm = normalize(id);
      if (FORBIDDEN_SOURCE.test(norm) || NODE_BUILTIN.test(norm)) violations.push(`${fileName}: ${norm}`);
    }
  }
  if (violations.length > 0) {
    throw new Error(`phase46 client boundary violation: browser bundle imports engine/ai/server/node modules:\n${violations.join('\n')}`);
  }
}

export function clientBoundaryPlugin(): Plugin {
  return {
    name: 'phase46-client-boundary',
    apply: 'build',
    generateBundle(_options, bundle) {
      assertClientBoundary(bundle as unknown as Record<string, ChunkLike>);
    },
  };
}
