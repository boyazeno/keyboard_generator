package main

import (
	"fmt"
	"reflect"
	"testing"
)

type rec struct{ ev []string }

func (r *rec) key(u uint16, m, d bool) { r.ev = append(r.ev, fmt.Sprintf("%x %t %t", u, m, d)) }
func (r *rec) close()                  {}

func mk(t byte, d ...byte) []byte {
	b := make([]byte, 10)
	b[0], b[1] = 0xA5, t
	copy(b[2:], d)
	var s byte
	for _, v := range b[:9] {
		s += v
	}
	b[9] = ^s
	return b
}

func TestStream(t *testing.T) {
	var s []byte
	s = append(s, 0xA5, 1, 7) // 半截帧
	s = append(s, mk(1, 1, 6)...)
	bad := mk(1, 0, 9)
	bad[4] ^= 1
	s = append(s, bad...)         // 坏帧应丢弃
	s = append(s, mk(1, 1, 6)...) // 重发不产生事件
	s = append(s, mk(1, 0, 6, 7)...)
	s = append(s, mk(2, 0x92, 1)...)
	s = append(s, mk(2)...)
	for _, chunk := range []int{1, 3, 64} {
		var p parser
		var st state
		r := &rec{}
		for i := 0; i < len(s); i += chunk {
			p.feed(s[i:min(i+chunk, len(s))], func(ty byte, d []byte) { st.apply(ty, d, r) })
		}
		st.releaseAll(r)
		want := []string{"e0 false true", "6 false true", "e0 false false", "7 false true", "192 true true", "192 true false", "6 false false", "7 false false"}
		if !reflect.DeepEqual(r.ev, want) {
			t.Fatalf("chunk %d: %v", chunk, r.ev)
		}
	}
}

func TestMonitor(t *testing.T) {
	var m monitor
	a, up := &state{mods: 1, keys: []byte{6}}, &state{}
	m.record(a)
	if l := m.poll(); len(l) != 0 {
		t.Fatal("没人测试时不应记录", l)
	}
	m.record(a)
	m.record(a) // 重发
	m.record(up)
	m.record(a)
	l := m.poll()
	if len(l) != 3 || l[0].Mods != 1 || l[0].Keys[0] != 6 || len(l[1].Keys) != 0 || l[2].Seq != 3 {
		t.Fatal(l)
	}
	m.until = m.until.Add(-2 * monLease)
	m.record(a)
	if m.log != nil {
		t.Fatal("停止测试后应清空")
	}
}
