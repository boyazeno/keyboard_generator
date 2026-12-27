package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const driverCtl = "http://127.0.0.1:47614"

// drv 运行驱动的一个子命令
func drv(args ...string) ([]byte, error) {
	c := exec.Command(driverPath(), args...)
	hide(c)
	var out, errb bytes.Buffer
	c.Stdout, c.Stderr = &out, &errb
	if err := c.Run(); err != nil {
		if m := strings.TrimSpace(strings.TrimPrefix(errb.String(), "错误: ")); m != "" {
			return nil, errors.New(m)
		}
		return nil, err
	}
	return out.Bytes(), nil
}

// extract 把内嵌的驱动写到用户目录(内容相同则跳过)
func extract() error {
	p := driverPath()
	if old, err := os.ReadFile(p); err == nil && bytes.Equal(old, driverBin) {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	tmp := p + ".new"
	if err := os.WriteFile(tmp, driverBin, 0o755); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

type drvStatus struct{ State, Detail string }

func driverStatus() (s drvStatus, ok bool) {
	c := http.Client{Timeout: time.Second}
	r, err := c.Get(driverCtl + "/status")
	if err != nil {
		return s, false
	}
	defer r.Body.Close()
	return s, json.NewDecoder(r.Body).Decode(&s) == nil
}

func quitDriver() error {
	if _, up := driverStatus(); !up {
		return nil
	}
	q, _ := http.NewRequest("POST", driverCtl+"/quit", nil)
	q.Header.Set("Origin", "http://"+addr)
	c := http.Client{Timeout: 3 * time.Second}
	if r, err := c.Do(q); err == nil {
		r.Body.Close()
	}
	for i := 0; i < 30; i++ {
		if _, up := driverStatus(); !up {
			time.Sleep(200 * time.Millisecond) // Windows 要等进程结束才能替换文件
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("旧的小驱动没有退出，请手动关闭后重试")
}

type testReply struct {
	State    string
	Outdated bool // 正在运行的是没有测试功能的旧版
	Log      json.RawMessage
}

func testKeys() (t testReply, err error) {
	q, _ := http.NewRequest("POST", driverCtl+"/test", nil)
	q.Header.Set("Origin", "http://"+addr)
	c := http.Client{Timeout: 2 * time.Second}
	r, err := c.Do(q)
	if err != nil {
		return testReply{State: "off"}, nil
	}
	defer r.Body.Close()
	if r.StatusCode == http.StatusNotFound {
		return testReply{Outdated: true}, nil
	}
	return t, json.NewDecoder(r.Body).Decode(&t)
}

// installDriver 安装或更新。port 为空表示沿用已保存的串口
func installDriver(port string) error {
	if err := quitDriver(); err != nil {
		return err
	}
	if err := extract(); err != nil {
		return err
	}
	if port != "" {
		if _, err := drv("set-port", port); err != nil {
			return err
		}
	}
	if _, err := drv("check"); err != nil {
		if err := elevate("setup"); err != nil {
			return err
		}
		ok := false
		for i := 0; i < 15 && !ok; i++ { // udev 应用权限需要一点时间
			_, e := drv("check")
			if ok = e == nil; !ok {
				time.Sleep(200 * time.Millisecond)
			}
		}
		if !ok {
			return errors.New("已经授权，但还没生效。请注销再登录一次，然后重新点安装")
		}
	}
	if _, err := drv("install"); err != nil {
		return err
	}
	c := exec.Command(driverPath(), "run")
	hide(c)
	if err := c.Start(); err != nil {
		return err
	}
	go c.Wait()
	for i := 0; i < 30; i++ {
		if _, up := driverStatus(); up {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("小驱动启动失败")
}

func uninstallDriver() error {
	if err := quitDriver(); err != nil {
		return err
	}
	if _, err := os.Stat(driverPath()); err != nil {
		return nil
	}
	if _, err := drv("uninstall"); err != nil {
		return err
	}
	if err := elevate("unsetup"); err != nil {
		return errors.New("小驱动已停止，但没有撤销系统授权。" + err.Error())
	}
	return os.Remove(driverPath())
}

type drvPort struct {
	ID, Dev, Label string
	Access, Known  bool
}

func allAccess(l []drvPort) bool {
	for _, p := range l {
		// 只看 Nano 常用的转换芯片，授权规则也只覆盖它们
		if !p.Access && p.Known {
			return false
		}
	}
	return true
}

func driverAPI(mux *http.ServeMux, origin string) {
	var mu sync.Mutex // 安装/卸载一次只做一个
	reply := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("GET /api/driver", func(w http.ResponseWriter, r *http.Request) {
		_, err := os.Stat(driverPath())
		s, up := driverStatus()
		reply(w, map[string]any{"supported": len(driverBin) > 0, "installed": err == nil, "running": up, "state": s.State, "detail": s.Detail})
	})
	post := func(path string, f func(r *http.Request) (any, error)) {
		mux.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Origin") != origin || len(driverBin) == 0 {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			v, err := f(r)
			if err != nil {
				reply(w, map[string]string{"error": err.Error()})
				return
			}
			reply(w, map[string]any{"ok": true, "data": v})
		})
	}
	// 临时释放驱动来执行一步操作；没安装的话用完就删
	with := func(f func() (any, error)) (any, error) {
		if _, up := driverStatus(); !up {
			if _, err := os.Stat(driverPath()); err != nil {
				defer os.Remove(driverPath())
			}
			if err := extract(); err != nil {
				return nil, err
			}
		}
		return f()
	}
	list := func() (l []drvPort, err error) {
		b, err := drv("ports")
		if err == nil {
			err = json.Unmarshal(b, &l)
		}
		return
	}
	post("/api/driver/ports", func(*http.Request) (any, error) {
		return with(func() (any, error) { return list() })
	})
	// 烧录前确保当前用户能访问串口，缺权限就弹系统授权窗口
	post("/api/driver/grant", func(*http.Request) (any, error) {
		arg := "setup-serial"
		if _, err := os.Stat(driverPath()); err == nil { // 装了小驱动就补全全部授权
			arg = "setup"
		}
		return with(func() (any, error) {
			if l, err := list(); err != nil || allAccess(l) {
				return nil, err
			}
			if err := elevate(arg); err != nil {
				return nil, err
			}
			for i := 0; i < 15; i++ {
				if l, err := list(); err == nil && allAccess(l) {
					return nil, nil
				}
				time.Sleep(200 * time.Millisecond)
			}
			return nil, errors.New("已经授权，但还没生效。请重新插拔 Nano 再试；仍不行就注销再登录一次")
		})
	})
	post("/api/driver/install", func(r *http.Request) (any, error) {
		var q struct{ Port string }
		if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096)).Decode(&q); err != nil {
			return nil, err
		}
		if q.Port == "" {
			return nil, errors.New("请先选择串口")
		}
		return nil, installDriver(q.Port)
	})
	post("/api/driver/test", func(*http.Request) (any, error) { return testKeys() })
	actionsAPI(post, with)
	post("/api/driver/update", func(*http.Request) (any, error) {
		if _, up := driverStatus(); !up {
			return nil, errors.New("小驱动没有运行")
		}
		return nil, installDriver("")
	})
	post("/api/driver/uninstall", func(*http.Request) (any, error) { return nil, uninstallDriver() })
}
