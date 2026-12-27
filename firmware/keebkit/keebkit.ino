/* KEEBKIT — Arduino Nano (ATmega328P) 键盘固件
 *
 * 两种连接方式(配置块 link):
 *   0  V-USB: D2/D4 直接做 USB 键盘，免驱动，需要下面的外接元件
 *   1  串口:  走 Nano 自带 USB 口，不需要元件，电脑端运行 KEEBKIT-driver
 *
 * 许可：GPL-2.0-or-later（使用 V-USB, (c) OBJECTIVE DEVELOPMENT Software GmbH）
 *
 * USB:  D2 -68R- D+(绿)   D4 -68R- D-(白)   D+/D- 各接 3.6V 稳压管到 GND
 *       D-(白) -2.2k- 5V   5V=红  GND=黑
 *
 * 这里自带 main()，刻意不使用 Arduino 的 setup()/loop()：
 * V-USB 要求其它中断占用 < 25 个周期，而 Arduino 的 millis() 中断会超时。 */
#include <avr/io.h>
#include <avr/interrupt.h>
#include <avr/pgmspace.h>
#include <avr/wdt.h>
#include <util/delay.h>
#include <string.h>
extern "C" {
#include "src/usbdrv/usbdrv.h"
unsigned char keebProtocol = 1;     /* 1=report 协议  0=boot 协议(BIOS) */
}
#include "config.h"

#define MAXKEYS 64

/* 配置块。网页会在 hex 里按 magic 找到它并就地改写，字段顺序不可变。
 * 键码 u16: 0x0MUU  M=修饰(1C 2S 4A 8G) UU=HID usage
 *           0x1UUU  多媒体 usage
 *           0x2000  Fn（按住切到第二层） */
struct Config {
  char magic[8];
  uint8_t version, mode, nkeys, nrows, ncols, debounce;
  uint8_t rows[8];      /* 矩阵: 驱动脚 */
  uint8_t cols[16];     /* 矩阵: 读取脚(最多 8)   直连: 每键一脚 */
  uint16_t base[MAXKEYS];
  uint16_t fn[MAXKEYS];
  uint8_t link;         /* 0=V-USB 1=串口 */
};
extern const Config cfg;
const Config cfg PROGMEM __attribute__((used)) = {
  {'K','E','E','B','K','I','T','1'}, 1, KB_MODE, KB_NKEYS, KB_NROWS, KB_NCOLS, KB_DEBOUNCE,
  KB_ROWS, KB_COLS, KB_BASE, KB_FN, KB_LINK
};
#define CFG8(f)  pgm_read_byte(&cfg.f)
#define CFG16(f) pgm_read_word(&cfg.f)

extern "C" const PROGMEM char usbHidReportDescriptor[USB_CFG_HID_REPORT_DESCRIPTOR_LENGTH] = {
  0x05,0x01, 0x09,0x06, (char)0xA1,0x01, (char)0x85,0x01,     /* 键盘, report 1 */
  0x05,0x07, 0x19,(char)0xE0, 0x29,(char)0xE7, 0x15,0x00, 0x25,0x01,
  0x75,0x01, (char)0x95,0x08, (char)0x81,0x02,
  0x19,0x00, 0x29,0x73, 0x25,0x73,
  0x75,0x08, (char)0x95,0x06, (char)0x81,0x00, (char)0xC0,
  0x05,0x0C, 0x09,0x01, (char)0xA1,0x01, (char)0x85,0x02,     /* 多媒体, report 2 */
  0x19,0x00, 0x2A,(char)0xFF,0x03, 0x26,(char)0xFF,0x03,
  0x75,0x10, (char)0x95,0x01, (char)0x81,0x00, (char)0xC0,
};

static uint8_t kbReport[8] = {1};          /* id, mods, k0..k5 */
static uint8_t mmReport[3] = {2, 0, 0};
static uint8_t bootReport[8];
static uint8_t idleRate;

static uint8_t *currentKb(void) {
  if (keebProtocol) return kbReport;
  bootReport[0] = kbReport[1];
  memcpy(bootReport + 2, kbReport + 2, 6);
  return bootReport;
}

extern "C" usbMsgLen_t usbFunctionSetup(uchar data[8]) {
  usbRequest_t *rq = (usbRequest_t *)data;
  if ((rq->bmRequestType & USBRQ_TYPE_MASK) != USBRQ_TYPE_CLASS) return 0;
  switch (rq->bRequest) {
    case USBRQ_HID_GET_REPORT:
      if (keebProtocol && rq->wValue.bytes[0] == 2) { usbMsgPtr = (usbMsgPtr_t)mmReport; return 3; }
      usbMsgPtr = (usbMsgPtr_t)currentKb();
      return 8;
    case USBRQ_HID_GET_IDLE:     usbMsgPtr = (usbMsgPtr_t)&idleRate; return 1;
    case USBRQ_HID_SET_IDLE:     idleRate = rq->wValue.bytes[1]; return 0;
    case USBRQ_HID_GET_PROTOCOL: usbMsgPtr = (usbMsgPtr_t)&keebProtocol; return 1;
    case USBRQ_HID_SET_PROTOCOL: keebProtocol = rq->wValue.bytes[0]; return 0;
  }
  return 0;
}

/* ---- 引脚: 0-13 = D0-D13, 14-19 = A0-A5 ---- */
static uint8_t pinMask(uint8_t p) { return _BV(p < 8 ? p : p < 14 ? p - 8 : p - 14); }
static volatile uint8_t *pinReg(uint8_t p) { return p < 8 ? &PIND : p < 14 ? &PINB : &PINC; }
/* AVR: PINx, DDRx, PORTx 地址连续 */
static bool usbPin(uint8_t p) { return p == 2 || p == 4 || p > 19; }
static void pinOut(uint8_t p, bool hi) {
  if (usbPin(p)) return;
  volatile uint8_t *r = pinReg(p); uint8_t m = pinMask(p);
  if (hi) r[2] |= m; else r[2] &= ~m;
  r[1] |= m;
}
static void pinPullup(uint8_t p) {
  if (usbPin(p)) return;
  volatile uint8_t *r = pinReg(p); uint8_t m = pinMask(p);
  r[1] &= ~m; r[2] |= m;
}
static bool pinLow(uint8_t p) { return !usbPin(p) && !(*pinReg(p) & pinMask(p)); }

static uint8_t mode, nkeys, nrows, ncols, debounce;
static uint8_t cnt[MAXKEYS];
static bool down[MAXKEYS];
static uint16_t held[MAXKEYS];     /* 按下瞬间解析出的键码，松开 Fn 也不会卡键 */
static uint8_t fnDepth;
static bool kbDirty, mmDirty;

static void keyEvent(uint8_t i, bool press) {
  uint16_t code;
  if (press) {
    code = fnDepth ? CFG16(fn[i]) : 0;
    if (!code) code = CFG16(base[i]);
    held[i] = code;
  } else {
    code = held[i];
    held[i] = 0;
  }
  if ((code >> 12) == 2) { if (press) fnDepth++; else if (fnDepth) fnDepth--; }
  else if ((code >> 12) == 1) mmDirty = true;
  else kbDirty = true;
}

static void sample(uint8_t i, bool on) {
  if (on == down[i]) { cnt[i] = 0; return; }
  if (++cnt[i] >= debounce) { cnt[i] = 0; down[i] = on; keyEvent(i, on); }
}

static void scan(void) {
  if (mode == 0) {
    for (uint8_t i = 0; i < nkeys; i++) sample(i, pinLow(CFG8(cols[i])));
    return;
  }
  for (uint8_t r = 0; r < nrows; r++) {
    uint8_t rp = CFG8(rows[r]);
    pinOut(rp, false);
    _delay_us(8);
    for (uint8_t c = 0; c < ncols; c++) sample(r * 8 + c, pinLow(CFG8(cols[c])));
    pinOut(rp, true);
    _delay_us(4);
  }
}

static void buildReports(void) {
  uint8_t n = 2;
  uint16_t mm = 0;
  memset(kbReport + 1, 0, 7);
  for (uint8_t i = 0; i < MAXKEYS; i++) {
    uint16_t c = held[i];
    if (!c) continue;
    uint8_t t = c >> 12, u = c;
    if (t == 1) mm = c & 0x3FF;
    else if (t == 0) {
      kbReport[1] |= (c >> 8) & 0x0F;
      if (u >= 0xE0) kbReport[1] |= _BV(u & 7);
      else if (u && n < 8) kbReport[n++] = u;
    }
  }
  mmReport[1] = mm; mmReport[2] = mm >> 8;
}

/* ---- 串口帧(10 字节): A5 类型 载荷×7 校验 ----
 * 类型 0 = 标识 "KBKIT1"  1 = 键盘(修饰, 6 键)  2 = 多媒体(低, 高)
 * 每 200ms 重发完整状态，丢字节也能自愈；驱动据此识别设备与掉线 */
static uint8_t tx[10], txPos = 10;
static void frame(uint8_t type, const uint8_t *d, uint8_t n) {
  uint8_t sum = 0;
  memset(tx, 0, sizeof tx);
  tx[0] = 0xA5; tx[1] = type; memcpy(tx + 2, d, n);
  for (uint8_t i = 0; i < 9; i++) sum += tx[i];
  tx[9] = ~sum;
  txPos = 0;
}
static void serialLoop(void) {
  uint16_t last = TCNT1;
  uint8_t beat = 0, resend = 0;
  UBRR0 = 16; UCSR0A = _BV(U2X0); UCSR0C = _BV(UCSZ01) | _BV(UCSZ00); UCSR0B = _BV(TXEN0);   /* 115200 8N1 */
  for (;;) {
    if ((uint16_t)(TCNT1 - last) >= 250) {
      last += 250;
      scan();
      if (kbDirty || mmDirty) buildReports();
      if (++beat >= 200) { beat = 0; resend = 7; }
    }
    if (txPos < 10) { if (UCSR0A & _BV(UDRE0)) UDR0 = tx[txPos++]; }
    else if (kbDirty) { kbDirty = false; frame(1, kbReport + 1, 7); }
    else if (mmDirty) { mmDirty = false; frame(2, mmReport + 1, 2); }
    else if (resend & 1) { resend &= ~1; frame(0, (const uint8_t *)"KBKIT1", 6); }
    else if (resend & 2) { resend &= ~2; frame(1, kbReport + 1, 7); }
    else if (resend & 4) { resend &= ~4; frame(2, mmReport + 1, 2); }
  }
}

int main(void) {
  MCUSR = 0;
  wdt_disable();
  mode = CFG8(mode); nkeys = CFG8(nkeys); nrows = CFG8(nrows); ncols = CFG8(ncols);
  debounce = CFG8(debounce);
  if (nkeys > 16) nkeys = 16;            /* 仅直连模式使用 */
  if (nrows > 8) nrows = 8;
  if (ncols > 8) ncols = 8;
  if (mode == 0) for (uint8_t i = 0; i < nkeys; i++) pinPullup(CFG8(cols[i]));
  else {
    for (uint8_t r = 0; r < nrows; r++) pinOut(CFG8(rows[r]), true);
    for (uint8_t c = 0; c < ncols; c++) pinPullup(CFG8(cols[c]));
  }

  TCCR1A = 0; TCCR1B = _BV(CS11) | _BV(CS10);   /* 4us/tick, 轮询, 无中断 */
  if (CFG8(link)) serialLoop();                 /* 不返回 */
  usbInit();
  usbDeviceDisconnect();
  _delay_ms(300);
  usbDeviceConnect();
  sei();

  uint16_t last = TCNT1, idleMs = 0;
  for (;;) {
    usbPoll();
    if ((uint16_t)(TCNT1 - last) >= 250) {      /* 1 ms */
      last += 250;
      scan();
      if (kbDirty || mmDirty) buildReports();
      if (idleRate && ++idleMs >= (uint16_t)idleRate * 4) { idleMs = 0; kbDirty = true; }
    }
    if (usbInterruptIsReady()) {
      if (kbDirty) { kbDirty = false; idleMs = 0; usbSetInterrupt(currentKb(), 8); }
      else if (mmDirty) { mmDirty = false; if (keebProtocol) usbSetInterrupt(mmReport, 3); }
    }
  }
}
