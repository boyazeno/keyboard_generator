// KEEBKIT 小驱动: 读取 Nano 串口里的按键状态，变成系统键盘输入。
package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"go.bug.st/serial"
	"go.bug.st/serial/enumerator"
)

const ctlAddr = "127.0.0.1:47614" // 单实例锁 + 供网页烧录时暂停

type config struct{ Port, VID, PID string }

func self() string { p, _ := os.Executable(); return p }
func confPath() string {
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "keebkit", "driver.json")
}
func loadConf() (c config, ok bool) {
	b, err := os.ReadFile(confPath())
	return c, err == nil && json.Unmarshal(b, &c) == nil && c.Port != ""
}
func saveConf(c config) error {
	b, _ := json.Marshal(c)
	return errors.Join(os.MkdirAll(filepath.Dir(confPath()), 0o755), os.WriteFile(confPath(), b, 0o644))
}

type port struct{ stable, dev, vid, pid, desc string }

func (p port) label() string {
	if p.desc != "" {
		return p.desc
	}
	return known[p.vid]
}

var known = map[string]string{"1a86": "CH340", "0403": "FTDI", "2341": "Arduino", "2a03": "Arduino"}

var ports = usbPorts // 仿真测试会替换

func usbPorts() []port {
	l, _ := enumerator.GetDetailedPortsList()
	by := map[string]string{} // Linux 的 ttyUSB 编号会变，用物理插口路径记
	links, _ := filepath.Glob("/dev/serial/by-path/*")
	for _, s := range links {
		if t, err := filepath.EvalSymlinks(s); err == nil {
			by[t] = s
		}
	}
	var out []port
	for _, p := range l {
		if !p.IsUSB {
			continue
		}
		q := port{p.Name, p.Name, strings.ToLower(p.VID), strings.ToLower(p.PID), p.Product}
		if s := by[p.Name]; s != "" {
			q.stable = s
		}
		out = append(out, q)
	}
	return out
}

// 让用户指定串口。不自动逐个试探: 打开串口会让 3D 打印机等设备复位
func choose() (config, error) {
	fmt.Println("第一次使用，请选择键盘所在的串口。")
	fmt.Println("注意: 打开串口会让设备复位，不要选成正在工作的 3D 打印机。\n不确定时拔掉键盘按回车刷新，看少了哪一项。")
	in := bufio.NewScanner(os.Stdin)
	for {
		l := ports()
		fmt.Println()
		for i, p := range l {
			fmt.Printf("  %d) %s  %s  [%s:%s]\n", i+1, p.dev, p.label(), p.vid, p.pid)
		}
		if len(l) == 0 {
			fmt.Println("  没有找到 USB 串口，请插上 Nano")
		}
		fmt.Print("输入序号，直接回车刷新: ")
		if !in.Scan() {
			return config{}, errors.New("没有选择串口")
		}
		if i, err := strconv.Atoi(strings.TrimSpace(in.Text())); err == nil && i >= 1 && i <= len(l) {
			p := l[i-1]
			c := config{p.stable, p.vid, p.pid}
			return c, saveConf(c)
		}
	}
}

var pausedUntil atomic.Int64

// 供主程序界面显示
type status struct{ State, Detail string }

var current atomic.Value

func setState(s, detail string) { current.Store(status{s, detail}) }

func paused() bool { return time.Now().UnixNano() < pausedUntil.Load() }

func control(ln net.Listener, quit func()) {
	set := func(d time.Duration) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			o := r.Header.Get("Origin")
			if r.Method != "POST" || r.Host != ctlAddr || !strings.HasPrefix(o, "http://127.0.0.1:") {
				http.Error(w, "forbidden", 403)
				return
			}
			pausedUntil.Store(time.Now().Add(d).UnixNano())
			if d > 0 {
				time.Sleep(400 * time.Millisecond) // 等主循环放开串口
			}
			w.Header().Set("Access-Control-Allow-Origin", o)
			fmt.Fprint(w, "ok")
		}
	}
	http.HandleFunc("/pause", set(90*time.Second))
	http.HandleFunc("/resume", set(0))
	http.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != ctlAddr {
			http.Error(w, "forbidden", 403)
			return
		}
		json.NewEncoder(w).Encode(current.Load())
	})
	http.HandleFunc("/test", func(w http.ResponseWriter, r *http.Request) { // 按键测试面板
		if r.Method != "POST" || r.Host != ctlAddr || !strings.HasPrefix(r.Header.Get("Origin"), "http://127.0.0.1:") {
			http.Error(w, "forbidden", 403)
			return
		}
		json.NewEncoder(w).Encode(struct {
			State string
			Log   []snap
		}{current.Load().(status).State, mon.poll()})
	})
	stop := set(0)
	http.HandleFunc("/quit", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "POST" && r.Host == ctlAddr && strings.HasPrefix(r.Header.Get("Origin"), "http://127.0.0.1:") {
			defer quit()
		}
		stop(w, r)
	})
	http.Serve(ln, nil)
}

var errNotKeeb = errors.New("这个串口上的设备不是 KEEBKIT 键盘（或还没用串口模式烧录）")

// session 处理一次连接，直到掉线、暂停或发现不是键盘
func session(dev string, out injector) error {
	p, err := serial.Open(dev, &serial.Mode{BaudRate: 115200})
	if err != nil {
		return err
	}
	defer p.Close()
	p.SetReadTimeout(10 * time.Millisecond)
	var ps parser
	var st state
	defer func() { st.releaseAll(out); mon.record(&st) }()
	ok, seen := false, time.Now()
	var repeatAt time.Time
	var repeating uint16
	buf := make([]byte, 256)
	for !paused() {
		n, err := p.Read(buf)
		if err != nil {
			return err
		}
		ps.feed(buf[:n], func(t byte, d []byte) {
			seen = time.Now()
			if t == frHello && string(d[:6]) == "KBKIT1" {
				if !ok {
					fmt.Println("键盘已连接")
				}
				ok = true
				setState("connected", "")
			} else if ok {
				st.apply(t, d, out)
				mon.record(&st)
			}
		})
		if wait := time.Since(seen); !ok && wait > 5*time.Second {
			return errNotKeeb
		} else if ok && wait > 1500*time.Millisecond {
			return errors.New("键盘没有响应")
		}
		if needRepeat {
			if st.last != repeating {
				repeating, repeatAt = st.last, time.Now().Add(450*time.Millisecond)
			} else if repeating != 0 && time.Now().After(repeatAt) {
				out.key(repeating, false, true)
				repeatAt = time.Now().Add(33 * time.Millisecond)
			}
		}
	}
	return nil
}

func find(c config) string {
	for _, p := range ports() {
		if p.stable == c.Port && p.vid == c.VID && p.pid == c.PID {
			return p.dev
		}
	}
	return ""
}

func run(c config, out injector) {
	last := ""
	say := func(s string) {
		if s != last {
			fmt.Println(s)
			last = s
		}
	}
	for {
		dev := find(c)
		if dev == "" {
			setState("waiting", "")
			say("等待键盘插入…")
		} else if paused() {
			setState("paused", "")
		} else {
			setState("connecting", "")
			err := session(dev, out)
			switch {
			case errors.Is(err, errNotKeeb):
				setState("wrong", "")
				say(err.Error() + "。\n重新插拔，或运行 choose 另选串口。")
				for find(c) != "" && !paused() { // 不反复打开别人的设备
					time.Sleep(time.Second)
				}
			case err != nil:
				setState("error", err.Error())
				say("连接断开: " + err.Error())
			default:
				setState("paused", "")
				say("已暂停，让出串口给烧录")
			}
		}
		time.Sleep(700 * time.Millisecond)
	}
}

type printer struct{}

func (printer) key(u uint16, media, down bool) {
	fmt.Printf("KEY %03x media=%t down=%t\n", u, media, down)
}
func (printer) close() {}

const usage = `KEEBKIT 小驱动
  run         运行(默认)
  choose      重新选择串口
  install     登录时自动启动
  uninstall   取消自动启动
  setup       Linux 首次授权(需要 sudo)
  unsetup     撤销 setup 的授权(需要 sudo)
  test [串口]  只显示按键，不输入到系统`

func fail(err error) {
	fmt.Fprintln(os.Stderr, "错误:", err)
	if len(os.Args) < 2 {
		pause()
	}
	os.Exit(1)
}

func main() {
	cmd := "run"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	switch cmd {
	case "setup":
		if err := setup(); err != nil {
			fail(err)
		}
		return
	case "setup-serial": // 只授权串口，不授权虚拟键盘
		if err := setupSerial(); err != nil {
			fail(err)
		}
		return
	case "unsetup":
		if err := unsetup(); err != nil {
			fail(err)
		}
		return
	case "check": // 以下三个供主程序调用
		if err := granted(); err != nil {
			fail(err)
		}
		out, err := newInjector()
		if err != nil {
			fail(err)
		}
		out.close()
		return
	case "ports":
		type item struct {
			ID, Dev, Label string
			Access, Known  bool
		}
		l := []item{}
		for _, p := range ports() {
			l = append(l, item{p.stable, p.dev, p.label(), canOpen(p.dev), known[p.vid] != ""})
		}
		json.NewEncoder(os.Stdout).Encode(l)
		return
	case "run-action": // 界面上的“试运行”
		n := -1
		if len(os.Args) > 2 {
			n, _ = strconv.Atoi(os.Args[2])
		}
		wait, err := startAction(n)
		if err == nil {
			err = wait(1500 * time.Millisecond)
		}
		if err != nil {
			fail(err)
		}
		return
	case "set-port":
		for _, p := range ports() {
			if len(os.Args) > 2 && p.stable == os.Args[2] {
				if err := saveConf(config{p.stable, p.vid, p.pid}); err != nil {
					fail(err)
				}
				return
			}
		}
		fail(errors.New("这个串口已经不在了，请重新选择"))
	case "install":
		if _, ok := loadConf(); !ok {
			if _, err := choose(); err != nil {
				fail(err)
			}
		}
		f := autostartFile()
		if err := errors.Join(os.MkdirAll(filepath.Dir(f), 0o755), os.WriteFile(f, []byte(autostartBody()), 0o644)); err != nil {
			fail(err)
		}
		fmt.Println("已设为登录时自动启动:", f, "\n移动驱动文件后需要重新 install。")
		return
	case "uninstall":
		if err := os.Remove(autostartFile()); err != nil && !os.IsNotExist(err) {
			fail(err)
		}
		fmt.Println("已取消自动启动")
		return
	case "run", "choose", "test":
	default:
		fmt.Println(usage)
		return
	}
	if cmd == "test" && len(os.Args) > 2 {
		if err := session(os.Args[2], printer{}); err != nil {
			fail(err)
		}
		return
	}
	ln, err := net.Listen("tcp", ctlAddr)
	if err != nil {
		fail(errors.New("驱动已经在运行了"))
	}
	var out injector = printer{}
	if cmd != "test" {
		if out, err = newInjector(); err != nil {
			fail(err)
		}
		out = withActions{out}
	}
	c, ok := loadConf()
	if !ok || cmd == "choose" {
		if c, err = choose(); err != nil {
			fail(err)
		}
	}
	sig := make(chan os.Signal, 1)
	setState("waiting", "")
	go control(ln, func() {
		go func() { time.Sleep(100 * time.Millisecond); sig <- os.Interrupt }()
	})
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	go run(c, out)
	fmt.Println("KEEBKIT 驱动运行中 (" + runtime.GOOS + ")，按 Ctrl+C 退出")
	<-sig
	pausedUntil.Store(math.MaxInt64) // 让主循环松开所有键并关闭串口
	time.Sleep(250 * time.Millisecond)
	out.close() // Linux 销毁虚拟键盘时会自动松开所有键
}
