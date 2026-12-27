// KEEBKIT 启动器: 在本机提供网页并打开窗口；所有窗口关闭后自动退出。
package main

import (
	_ "embed"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

//go:embed app.html
var page []byte

const (
	addr      = "127.0.0.1:47613" // 固定端口: 浏览器按来源保存设计，端口变了存档就读不到
	ident     = "keebkit-launcher"
	firstWait = 2 * time.Minute // 等浏览器首次连上
	grace     = 3 * time.Second // 容忍刷新页面
)

type tracker struct {
	mu    sync.Mutex
	n     int
	timer *time.Timer
}

func (t *tracker) arm(d time.Duration) {
	t.timer = time.AfterFunc(d, func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		if t.n == 0 {
			os.Exit(0)
		}
	})
}
func (t *tracker) enter() { t.mu.Lock(); t.n++; t.timer.Stop(); t.mu.Unlock() }
func (t *tracker) leave() {
	t.mu.Lock()
	if t.n--; t.n == 0 {
		t.arm(grace)
	}
	t.mu.Unlock()
}

func main() {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		if running() { // 已经开着: 只再开一个窗口
			open("http://" + addr + "/")
			return
		}
		if ln, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
			fmt.Fprintln(os.Stderr, "无法启动本地服务:", err)
			os.Exit(1)
		}
	}
	host := ln.Addr().String()
	t := &tracker{}
	t.arm(firstWait)

	mux := http.NewServeMux()
	mux.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(page)
	})
	mux.HandleFunc("/ping", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, ident) })
	mux.HandleFunc("/alive", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, "retry: 500\n\n")
		w.(http.Flusher).Flush()
		t.enter()
		defer t.leave()
		<-r.Context().Done()
	})
	driverAPI(mux, "http://"+host)
	url := "http://" + host + "/"
	fmt.Println("KEEBKIT 已打开:", url)
	fmt.Println("关闭网页窗口后，本程序会自动退出。")
	go open(url)
	err = http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host { // 防止其它网站借 DNS 重绑定访问
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	}))
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func running() bool {
	c := http.Client{Timeout: time.Second}
	r, err := c.Get("http://" + addr + "/ping")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 64))
	return string(b) == ident
}

func start(name string, args ...string) bool {
	c := exec.Command(name, args...)
	detach(c)
	if c.Start() != nil {
		return false
	}
	go c.Wait()
	return true
}

// 优先用 Chrome / Edge 的独立窗口(网页烧录需要 Web Serial)，否则用默认浏览器
func open(url string) {
	app := "--app=" + url
	switch runtime.GOOS {
	case "windows":
		for _, rel := range []string{`Google\Chrome\Application\chrome.exe`, `Microsoft\Edge\Application\msedge.exe`} {
			for _, env := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
				p := filepath.Join(os.Getenv(env), rel)
				if _, err := os.Stat(p); err == nil && start(p, app) {
					return
				}
			}
		}
		start("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		for _, n := range []string{"Google Chrome", "Microsoft Edge"} {
			if exec.Command("open", "-na", n, "--args", app).Run() == nil {
				return
			}
		}
		start("open", url)
	default:
		for _, n := range []string{"google-chrome", "google-chrome-stable", "microsoft-edge", "microsoft-edge-stable", "chromium", "chromium-browser"} {
			if p, err := exec.LookPath(n); err == nil && start(p, app) {
				return
			}
		}
		if !start("xdg-open", url) {
			fmt.Println("请手动在浏览器打开:", url)
		}
	}
}
