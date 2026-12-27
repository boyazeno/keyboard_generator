package main

// 串口帧: A5 类型 载荷×7 校验(取反和)。见 firmware/keebkit/keebkit.ino
const (
	frHello, frKeys, frMedia = 0, 1, 2
	frameLen                 = 10
)

type parser struct{ buf []byte }

func (p *parser) feed(b []byte, emit func(typ byte, d []byte)) {
	p.buf = append(p.buf, b...)
	for len(p.buf) >= frameLen {
		sum := byte(0)
		for _, v := range p.buf[:frameLen-1] {
			sum += v
		}
		if p.buf[0] != 0xA5 || p.buf[1] > 2 || ^sum != p.buf[frameLen-1] {
			p.buf = p.buf[1:] // 重新对齐
			continue
		}
		emit(p.buf[1], append([]byte(nil), p.buf[2:9]...))
		p.buf = p.buf[frameLen:]
	}
}

// injector 把 HID 键码变成系统按键。media=true 时 usage 属于多媒体页
type injector interface {
	key(usage uint16, media, down bool)
	close()
}

// state 比较前后两次完整状态，只输出变化
type state struct {
	mods  byte
	keys  []byte
	media uint16
	last  uint16 // 最近按下且仍按住的普通键，用于连发
}

func has(l []byte, v byte) bool {
	for _, x := range l {
		if x == v {
			return true
		}
	}
	return false
}

func (s *state) apply(typ byte, d []byte, out injector) {
	switch typ {
	case frKeys:
		var now []byte
		for _, k := range d[1:7] {
			if k != 0 && !has(now, k) {
				now = append(now, k)
			}
		}
		for _, k := range s.keys {
			if !has(now, k) {
				out.key(uint16(k), false, false)
				if s.last == uint16(k) {
					s.last = 0
				}
			}
		}
		for i := 0; i < 8; i++ { // 先处理修饰键，Ctrl+C 才会以正确顺序到达
			if m := byte(1) << i; (d[0]^s.mods)&m != 0 {
				out.key(uint16(0xE0+i), false, d[0]&m != 0)
			}
		}
		for _, k := range now {
			if !has(s.keys, k) {
				out.key(uint16(k), false, true)
				s.last = uint16(k)
			}
		}
		s.mods, s.keys = d[0], now
	case frMedia:
		m := uint16(d[0]) | uint16(d[1])<<8
		if m == s.media {
			return
		}
		if s.media != 0 {
			out.key(s.media, true, false)
		}
		if m != 0 {
			out.key(m, true, true)
		}
		s.media = m
	}
}

func (s *state) releaseAll(out injector) {
	s.apply(frKeys, make([]byte, 7), out)
	s.apply(frMedia, make([]byte, 7), out)
}
