//go:build linux

package main

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestActions(t *testing.T) {
	d := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", d)
	out := filepath.Join(d, "out")
	r := &rec{}
	w := withActions{r}
	w.key(actBase, true, true) // 没有文件时不出错
	os.MkdirAll(filepath.Join(d, "keebkit"), 0o755)
	os.WriteFile(actionsPath(), []byte(`{"0":{"Name":"a","Script":"echo 一 >> '`+out+`'\necho 二 >> '`+out+`'"},"1":{"Script":"echo 坏了 >&2; exit 3"},"2":{"Script":"sleep 5"}}`), 0o600)
	w.key(actBase, true, true)
	w.key(actBase, true, false) // 松开不重复执行
	w.key(0xE9, true, true)
	w.key(4, false, true)
	time.Sleep(700 * time.Millisecond)
	if b, _ := os.ReadFile(out); string(b) != "一\n二\n" {
		t.Fatalf("%q", b)
	}
	if want := []string{"e9 true true", "4 false true"}; !reflect.DeepEqual(r.ev, want) {
		t.Fatal(r.ev)
	}
	wait, err := startAction(1)
	if err != nil {
		t.Fatal(err)
	}
	if err = wait(3 * time.Second); err == nil || !strings.Contains(err.Error(), "坏了") {
		t.Fatal(err)
	}
	wait, _ = startAction(2)
	if t0 := time.Now(); wait(100*time.Millisecond) != nil || time.Since(t0) > time.Second {
		t.Fatal("长时间运行的脚本不应阻塞或报错")
	}
	if _, err := startAction(9); err == nil {
		t.Fatal("未启用的动作应报错")
	}
}
