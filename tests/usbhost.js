// 周期级低速 USB 主机 + ATmega328P 仿真，用来在没有硬件时验证固件
import { CPU, AVRIOPort, AVRTimer, AVRUSART, avrInstruction, portBConfig, portCConfig, portDConfig, timer1Config, usart0Config } from 'avr8js';
const BIT = 16e6 / 1.5e6, J = 1, K = 2, SE0 = 0;      // bit0=D-  bit1=D+
const PID = { SETUP: 0x2d, IN: 0x69, OUT: 0xe1, DATA0: 0xc3, DATA1: 0x4b, ACK: 0xd2, NAK: 0x5a, STALL: 0x1e };
const bitsOf = (v, n) => Array.from({ length: n }, (_, i) => (v >> i) & 1);
const crc5 = v => { let c = 31; for (const b of bitsOf(v, 11)) { const x = (c & 1) ^ b; c >>= 1; if (x) c ^= 0x14; } return c ^ 31; };
const crc16 = d => { let c = 0xffff; for (const v of d) for (const b of bitsOf(v, 8)) { const x = (c & 1) ^ b; c >>= 1; if (x) c ^= 0xa001; } return c ^ 0xffff; };

export class Bench {
  constructor(bin) {
    const mem = new Uint8Array(32768).fill(0xff); mem.set(bin);
    this.cpu = new CPU(new Uint16Array(mem.buffer));
    this.B = new AVRIOPort(this.cpu, portBConfig); this.C = new AVRIOPort(this.cpu, portCConfig); this.D = new AVRIOPort(this.cpu, portDConfig);
    new AVRTimer(this.cpu, timer1Config);
    this.serial = []; this.usart = new AVRUSART(this.cpu, usart0Config, 16e6); this.usart.onByteTransmit = v => this.serial.push(v);
    this.line = -1; this.sw = new Set(); this.wires = []; this.addr = 0; this.toggle = 0; this.drive(J); this.applyKeys();
  }
  port(p) { return p < 8 ? [this.D, p] : p < 14 ? [this.B, p - 8] : [this.C, p - 14]; }
  drive(s) { if (s === this.line) return; this.line = s; this.D.setPin(4, !!(s & 1)); this.D.setPin(2, !!(s & 2)); }
  /** 接线模型: matrix 读取脚经二极管/开关接到驱动脚，驱动脚为输出低时才拉低 */
  applyKeys() {
    if (!this.cfg) return;
    const { mode, rows, cols, keys } = this.cfg;
    const low = new Set();
    for (const k of keys) if (this.sw.has(k.idx)) {
      if (mode === 'direct') low.add(cols[k.col]);
      else { const [P, b] = this.port(rows[k.row]); if (P.pinState(b) === 0) low.add(cols[k.col]); }
    }
    for (const c of cols) { const [P, b] = this.port(c); P.setPin(b, !low.has(c)); }
  }
  step() {
    avrInstruction(this.cpu); this.cpu.tick();
    if (this.cfg?.mode === 'matrix') { const r = this.cpu.data[0x25] | this.cpu.data[0x2b] << 8; if (r !== this.lastR) { this.lastR = r; this.applyKeys(); } }
  }
  run(cycles) { const e = this.cpu.cycles + cycles; while (this.cpu.cycles < e) this.step(); }
  ms(n) { for (let i = 0; i < n; i++) this.run(16000); }
  send(bytes) {
    let bits = [0, 0, 0, 0, 0, 0, 0, 1], ones = 1;
    for (const b of bytes.flatMap(v => bitsOf(v, 8))) { bits.push(b); if (b) { if (++ones === 6) { bits.push(0); ones = 0; } } else ones = 0; }
    let s = J; const wave = bits.map(b => (s = b ? s : 3 - s)); wave.push(SE0, SE0, J);
    const t0 = this.cpu.cycles;
    for (;;) { const i = Math.floor((this.cpu.cycles - t0) / BIT); if (i >= wave.length) break; this.drive(wave[i]); this.step(); }
    this.drive(J);
  }
  recv(timeoutBits = 20) {
    const t0 = this.cpu.cycles, ev = []; let last = J, start = 0;
    const devState = () => { const d = this.cpu.data; if ((d[0x2a] & 0x14) !== 0x14) return -1; const p = d[0x2b]; return (p >> 4 & 1) | (p >> 2 & 1) << 1; };
    for (;;) {
      this.step(); const s = devState(), t = this.cpu.cycles;
      if (!start) { if (s === K) { start = t; last = K; ev.push([t, K]); } else if (t - t0 > timeoutBits * BIT) return null; continue; }
      if (s === -1) break;
      if (s !== last) { ev.push([t, s]); last = s; }
      if (t - start > 200 * BIT) throw new Error('设备一直占线');
    }
    // 与真实接收端一样，在每个跳变沿重新同步
    const bits = []; let ones = 0; this.maxJitter ??= 0;
    const push = b => { if (ones === 6) { if (b) throw new Error('位填充错误'); ones = 0; return; } ones = b ? ones + 1 : 0; bits.push(b); };
    for (let i = 0; i + 1 < ev.length && ev[i][1] !== SE0; i++) {
      const w = (ev[i + 1][0] - ev[i][0]) / BIT, n = Math.round(w); this.maxJitter = Math.max(this.maxJitter, Math.abs(w - n));
      push(0); for (let j = 1; j < n; j++) push(1);
    }
    if (bits.slice(0, 8).join('') !== '00000001') throw new Error('SYNC 错误 ' + bits.slice(0, 8));
    const by = []; for (let i = 8; i + 8 <= bits.length; i += 8) by.push(bits.slice(i, i + 8).reduce((a, b, j) => a | b << j, 0));
    const d = by.slice(1, -2);
    if ((by[0] === PID.DATA0 || by[0] === PID.DATA1)) { const c = crc16(d); if (by.at(-2) !== (c & 255) || by.at(-1) !== c >> 8) throw new Error('CRC16 错误'); }
    return { pid: by[0], data: d };
  }
  token(pid, ep) { const v = this.addr | ep << 7, w = v | crc5(v) << 11; this.send([pid, w & 255, w >> 8]); }
  data(pid, d) { const c = crc16(d); this.send([pid, ...d, c & 255, c >> 8]); }
  gap(b = 3) { this.run(b * BIT); }
  out(kind, ep, dpid, d) { for (let i = 0; i < 20; i++) { this.token(kind, ep); this.gap(); this.data(dpid, d); const r = this.recv(); if (r?.pid === PID.ACK) return; this.run(4000); } throw new Error('无 ACK'); }
  in(ep, tries = 40) { for (let i = 0; i < tries; i++) { this.token(PID.IN, ep); const r = this.recv(); if (r && r.pid !== PID.NAK) { if (r.pid === PID.STALL) throw new Error('STALL'); this.gap(); this.send([PID.ACK]); this.run(300); return r; } this.run(4000); } return null; }
  control(type, req, val, idx, len) {
    this.out(PID.SETUP, 0, PID.DATA0, [type, req, val & 255, val >> 8, idx & 255, idx >> 8, len & 255, len >> 8]);
    if (!(type & 128) || !len) { const r = this.in(0); if (!r || r.data.length) throw new Error('状态阶段失败'); return []; }
    const got = []; let exp = PID.DATA1;
    for (;;) { const r = this.in(0); if (!r) throw new Error('IN 超时'); if (r.pid !== exp) throw new Error('DATA 翻转错误'); exp ^= PID.DATA0 ^ PID.DATA1; got.push(...r.data); if (r.data.length < 8 || got.length >= len) break; }
    this.out(PID.OUT, 0, PID.DATA1, []); return got;
  }
  busReset() { this.drive(SE0); this.ms(12); this.drive(J); this.ms(2); this.addr = 0; }
  enumerate() {
    this.ms(320); this.busReset();
    const dev = this.control(0x80, 6, 0x100, 0, 18);
    this.control(0, 5, 7, 0, 0); this.addr = 7; this.ms(2);
    const head = this.control(0x80, 6, 0x200, 0, 9), cfg = this.control(0x80, 6, 0x200, 0, head[2] | head[3] << 8);
    this.control(0, 9, 1, 0, 0);
    const str = i => String.fromCharCode(...this.control(0x80, 6, 0x300 | i, 0x409, 255).slice(2).filter((_, j) => !(j & 1)));
    const rep = this.control(0x81, 6, 0x2200, 0, cfg[25] | cfg[26] << 8);
    this.control(0x21, 0x0a, 0, 0, 0);
    return { dev, cfg, rep, vendor: str(1), product: str(2) };
  }
  /** 轮询中断端点，收集 ms 毫秒内的报告 */
  poll(ms) { const out = []; const e = this.cpu.cycles + ms * 16000; while (this.cpu.cycles < e) { this.token(PID.IN, 1); const r = this.recv(); if (r && r.pid !== PID.NAK) { this.gap(); this.send([PID.ACK]); out.push(r.data); } this.run(30000); } return out; }
  press(...i) { i.forEach(k => this.sw.add(k)); this.applyKeys(); }
  release(...i) { i.forEach(k => this.sw.delete(k)); this.applyKeys(); }
}
