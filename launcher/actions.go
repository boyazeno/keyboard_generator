package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
)

// 自定义动作的脚本。驱动在按键时读取同一个文件(driver/action.go)
type action struct{ Name, Script string }

const actCount = 32

func actionsPath() string {
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "keebkit", "actions.json")
}

func readActions() map[string]action {
	m := map[string]action{}
	if b, err := os.ReadFile(actionsPath()); err == nil {
		json.Unmarshal(b, &m)
	}
	return m
}

func writeActions(m map[string]action) error {
	for k, a := range m {
		if n, err := strconv.Atoi(k); err != nil || n < 0 || n >= actCount || len(a.Name) > 200 || len(a.Script) > 20000 {
			return errors.New("动作内容无效或太长")
		}
	}
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	p := actionsPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(p+".new", b, 0o600); err != nil {
		return err
	}
	return os.Rename(p+".new", p)
}

// updateDriver 正在运行的小驱动如果是旧版就换成新版
func updateDriver() (running bool, err error) {
	if _, up := driverStatus(); !up {
		return false, nil
	}
	if b, err := os.ReadFile(driverPath()); err == nil && bytes.Equal(b, driverBin) {
		return true, nil
	}
	return true, installDriver("")
}

func actionsAPI(post func(string, func(*http.Request) (any, error)), with func(func() (any, error)) (any, error)) {
	guard := func(f func(r *http.Request) (any, error)) func(*http.Request) (any, error) {
		return func(r *http.Request) (any, error) {
			if !samePeer(r.RemoteAddr, r.Context().Value(http.LocalAddrContextKey)) { // 能写脚本就等于能执行命令，不接受本机其它用户的请求
				return nil, errors.New("拒绝: 请求不是来自当前用户")
			}
			return f(r)
		}
	}
	post("/api/actions", guard(func(*http.Request) (any, error) { return readActions(), nil }))
	post("/api/actions/set", guard(func(r *http.Request) (any, error) {
		m := map[string]action{}
		if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20)).Decode(&m); err != nil {
			return nil, err
		}
		if err := writeActions(m); err != nil {
			return nil, err
		}
		up, err := updateDriver()
		return map[string]bool{"Running": up}, err
	}))
	post("/api/actions/run", guard(func(r *http.Request) (any, error) {
		var q struct{ Slot int }
		if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096)).Decode(&q); err != nil {
			return nil, err
		}
		return with(func() (any, error) {
			_, err := drv("run-action", strconv.Itoa(q.Slot))
			return true, err // 前端用 null 表示请求被拒绝
		})
	}))
}
