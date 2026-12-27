//go:build linux && fake

// 仅供测试: 不碰系统，把"按键"写进文件，权限用标记文件表示
package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

const needRepeat = false

type fileOut struct{ f *os.File }

func (o fileOut) key(u uint16, m, d bool) { fmt.Fprintf(o.f, "%03x %t %t\n", u, m, d) }
func (o fileOut) close()                  { o.f.Close() }
func dir() string                         { return os.Getenv("KEEB_FAKE") }
func init() {
	ports = func() []port {
		if b, err := os.ReadFile(dir() + "/port"); err == nil {
			return []port{{"fake-port", string(b), "1a86", "7523", "FAKE CH340"}}
		}
		return nil
	}
}
func newInjector() (injector, error) {
	if _, err := os.Stat(dir() + "/perm"); err != nil {
		return nil, errors.New("没有权限")
	}
	f, err := os.OpenFile(dir()+"/keys", os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	return fileOut{f}, err
}
func granted() error {
	_, err := os.Stat(dir() + "/rule")
	return err
}
func setup() error {
	for _, p := range ports() {
		os.Chmod(p.dev, 0o600)
	}
	return errors.Join(os.WriteFile(dir()+"/perm", nil, 0o644), os.WriteFile(dir()+"/rule", nil, 0o644))
}
func setupSerial() error { return os.WriteFile(dir()+"/serial", nil, 0o644) }
func canOpen(dev string) bool {
	if unix.Access(dev, unix.R_OK|unix.W_OK) != nil {
		return false
	}
	_, a := os.Stat(dir() + "/perm")
	_, b := os.Stat(dir() + "/serial")
	return a == nil || b == nil
}
func unsetup() error        { return os.Remove(dir() + "/rule") } // 故意留下 perm，模拟残留权限
func autostartFile() string { return filepath.Join(dir(), "autostart") }
func autostartBody() string { return self() }
func pause()                {}
