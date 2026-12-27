// STK500v1 烧录 (Nano 的新旧两种 bootloader)。transport: { open(baud), reset(), write(u8), read(n, ms), close() }
const OK = [0x14, 0x10], PAGE = 128;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

async function cmd(t, bytes, extra = 0, ms = 1000) {
  await t.write(Uint8Array.from([...bytes, 0x20]));
  const r = [...await t.read(2 + extra, ms)];
  if (r[0] !== OK[0] || r[r.length - 1] !== OK[1]) throw new Error('bootloader 应答异常');
  return r.slice(1, -1);
}
export async function flash(t, bin, log = () => {}) {
  let synced = false;
  for (const baud of [115200, 57600, 115200, 57600]) {
    log(`尝试 ${baud} 波特…`, 0);
    await t.open(baud); await t.reset();
    for (let i = 0; i < 6 && !synced; i++) {
      try { await t.write(Uint8Array.of(0x30, 0x20)); synced = same([...await t.read(2, 250)], OK); } catch { /* 重试 */ }
    }
    if (synced) break;
    await t.close();
  }
  if (!synced) throw new Error('连不上 bootloader。检查: 线是否带数据、是否选对串口、是否有其它程序占用；也可在开始时按一下 Nano 的复位键');
  try {
    await t.drain?.();
    const sig = await cmd(t, [0x75], 3);
    if (sig[0] !== 0x1e || sig[1] !== 0x95 || ![0x0f, 0x14, 0x16].includes(sig[2])) throw new Error('芯片不是 ATmega328: ' + sig.map(v => v.toString(16)).join(' '));
    await cmd(t, [0x50]);
    const n = Math.ceil(bin.length / PAGE), page = i => { const p = new Uint8Array(PAGE).fill(0xff); p.set(bin.subarray(i * PAGE, (i + 1) * PAGE)); return p; };
    const addr = i => cmd(t, [0x55, (i * PAGE / 2) & 255, (i * PAGE / 2) >> 8]);
    for (let i = 0; i < n; i++) { await addr(i); await cmd(t, [0x64, 0, PAGE, 0x46, ...page(i)], 0, 2000); log('写入', (i + 1) / n / 2); }
    for (let i = 0; i < n; i++) { await addr(i); if (!same(await cmd(t, [0x74, 0, PAGE, 0x46], PAGE, 2000), [...page(i)])) throw new Error(`第 ${i} 页校验失败`); log('校验', 0.5 + (i + 1) / n / 2); }
    await cmd(t, [0x51]).catch(() => {});
  } finally { await t.close(); }
  log('完成', 1);
}

export function webSerial(port) {
  let reader, writer, buf = [], wake = null, pump, open = false;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  return {
    async open(baudRate) {
      await port.open({ baudRate }).catch(() => { throw new Error('串口打不开。Linux 上多半是没有串口权限：请用 KEEBKIT 程序打开本页，烧录时会自动授权。否则可能是被串口监视器等程序占用'); }); open = true; buf = [];
      reader = port.readable.getReader(); writer = port.writable.getWriter();
      pump = (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf.push(...value); wake?.(); } } catch { /* 关闭或拔线 */ } })();
    },
    async reset() {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false }); await sleep(100);
      await port.setSignals({ dataTerminalReady: true, requestToSend: true }); await sleep(80); buf = [];
    },
    async drain() { await sleep(120); buf = []; },
    write: d => writer.write(d),
    async read(n, ms) {
      const end = Date.now() + ms;
      while (buf.length < n) {
        const left = end - Date.now(); if (left <= 0) throw new Error('bootloader 超时');
        await new Promise(r => { const id = setTimeout(r, left); wake = () => { clearTimeout(id); r(); }; }); wake = null;
      }
      return buf.splice(0, n);
    },
    async close() { if (!open) return; open = false; try { await reader.cancel(); await pump; reader.releaseLock(); writer.releaseLock(); await port.close(); } catch { /* 已断开 */ } },
  };
}
