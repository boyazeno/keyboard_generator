package main

import (
	"sync"
	"time"
)

// 按键测试: 只有测试面板在几秒内查询过时才保留按键变化，平时不记录任何按键。只在内存里，不写文件
type snap struct {
	Seq   int
	Mods  int
	Keys  []int
	Media int
}

type monitor struct {
	mu    sync.Mutex
	until time.Time
	seq   int
	log   []snap
}

const monLease, monMax = 3 * time.Second, 200

var mon monitor

func (m *monitor) record(s *state) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if time.Now().After(m.until) {
		m.log = nil
		return
	}
	n := snap{Mods: int(s.mods), Media: int(s.media), Keys: []int{}}
	for _, k := range s.keys {
		n.Keys = append(n.Keys, int(k))
	}
	if l := len(m.log); l > 0 && same(m.log[l-1], n) {
		return // 固件每 200ms 重发一次状态
	} else if l >= monMax {
		m.log = m.log[1:]
	}
	m.seq++
	n.Seq = m.seq
	m.log = append(m.log, n)
}

func same(a, b snap) bool {
	if a.Mods != b.Mods || a.Media != b.Media || len(a.Keys) != len(b.Keys) {
		return false
	}
	for i := range a.Keys {
		if a.Keys[i] != b.Keys[i] {
			return false
		}
	}
	return true
}

// poll 续期并返回最近的变化
func (m *monitor) poll() []snap {
	m.mu.Lock()
	defer m.mu.Unlock()
	if time.Now().After(m.until) {
		m.log = nil
	}
	m.until = time.Now().Add(monLease)
	return append([]snap{}, m.log...)
}
