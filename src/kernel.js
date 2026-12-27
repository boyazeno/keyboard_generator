import Module from 'manifold-3d';
import wasm64 from 'virtual:manifold-wasm';
let bytes;
/** 每次生成用全新的 wasm 实例，内存随实例一起回收 */
export async function kernel() {
  bytes ??= Uint8Array.from(atob(wasm64), c => c.charCodeAt(0));
  const m = await Module({ wasmBinary: bytes.slice().buffer }); m.setup(); return m;
}
