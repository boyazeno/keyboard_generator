// Intel HEX 解析/生成 + 固件配置块就地改写 (布局见 firmware/keebkit/keebkit.ino 的 struct Config)
export function parseHex(text) {
  const mem = new Uint8Array(32768); let end = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line[0] !== ':') continue;
    const b = line.slice(1).match(/../g).map(h => parseInt(h, 16));
    if (b.reduce((a, c) => a + c, 0) & 255) throw new Error('hex 校验失败');
    if (b[3] === 0) { const a = b[1] << 8 | b[2]; mem.set(b.slice(4, 4 + b[0]), a); end = Math.max(end, a + b[0]); }
  }
  return mem.slice(0, end);
}
export function toHex(bin) {
  let out = '';
  for (let a = 0; a < bin.length; a += 16) {
    const d = [...bin.slice(a, a + 16)], r = [d.length, a >> 8, a & 255, 0, ...d];
    r.push(-r.reduce((x, y) => x + y, 0) & 255);
    out += ':' + r.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase() + '\n';
  }
  return out + ':00000001FF\n';
}
export function patchFirmware(bin, cfg) {
  const magic = [...'KEEBKIT1'].map(c => c.charCodeAt(0)), hits = [];
  for (let i = 0; i + 295 <= bin.length; i++) if (magic.every((m, j) => bin[i + j] === m)) hits.push(i);
  if (hits.length !== 1) throw new Error('固件里找不到唯一的配置块');
  const out = bin.slice(), o = hits[0] + 8;
  out.set([1, cfg.mode, cfg.nkeys, cfg.rows.length, cfg.cols.length, cfg.debounce], o);
  out.fill(0, o + 6, o + 286);
  out.set(cfg.rows, o + 6); out.set(cfg.cols, o + 14);
  const dv = new DataView(out.buffer);
  cfg.base.forEach((v, i) => dv.setUint16(o + 30 + i * 2, v, true));
  cfg.fn.forEach((v, i) => dv.setUint16(o + 158 + i * 2, v, true));
  out[o + 286] = cfg.link;
  return out;
}
export function configHeader(cfg) {
  const h = a => '{' + (a.length ? a : [0]).map(v => '0x' + v.toString(16).padStart(4, '0')).join(',') + '}', n = a => '{' + (a.length ? a : [0]).join(',') + '}';
  return `/* 由 KEEBKIT 生成 */
#define KB_MODE ${cfg.mode}       /* 0=直连 1=矩阵 */
#define KB_NKEYS ${cfg.nkeys}
#define KB_NROWS ${cfg.rows.length}
#define KB_NCOLS ${cfg.cols.length}
#define KB_DEBOUNCE ${cfg.debounce}   /* ms */
#define KB_ROWS ${n(cfg.rows)}
#define KB_COLS ${n(cfg.cols)}
#define KB_BASE ${h(cfg.base)}
#define KB_FN ${h(cfg.fn)}
#define KB_LINK ${cfg.link}       /* 0=V-USB 1=串口+驱动 */
`;
}
