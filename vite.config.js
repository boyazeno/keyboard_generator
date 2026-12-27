import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';
// 把几何内核 wasm 以 base64 打进单个 HTML，双击 file:// 也能用
const wasm = { name: 'wasm64', resolveId: id => id === 'virtual:manifold-wasm' ? '\0mwasm' : null, load: id => id === '\0mwasm' ? `export default "${readFileSync('node_modules/manifold-3d/manifold.wasm').toString('base64')}"` : null };
export default { base: './', plugins: [wasm, viteSingleFile()], build: { outDir: 'dist', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 1e5, target: 'es2022' } };
