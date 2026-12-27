package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// 自定义动作: 键盘只发送编号(多媒体页的保留区)，脚本保存在电脑上，由主程序界面写入。
// 每次按下时重新读文件，改脚本不用重启驱动
const actBase, actCount = 0x3A0, 32

type action struct{ Name, Script string }

func actionsPath() string { return filepath.Join(filepath.Dir(confPath()), "actions.json") }

func loadAction(n int) (a action, err error) {
	b, err := os.ReadFile(actionsPath())
	m := map[string]action{}
	if err == nil {
		err = json.Unmarshal(b, &m)
	}
	a = m[strconv.Itoa(n)]
	if err != nil || strings.TrimSpace(a.Script) == "" {
		return a, errors.New("这个动作还没有启用")
	}
	return a, nil
}

// startAction 启动脚本，不等它结束。返回的函数等待最多 d: 很快失败的话给出错误信息
func startAction(n int) (func(d time.Duration) error, error) {
	a, err := loadAction(n)
	if err != nil {
		return nil, err
	}
	c := shell(a.Script)
	c.Dir, _ = os.UserHomeDir()
	log, err := os.CreateTemp("", "keebkit-action-*") // 不用管道: 驱动退出后脚本打开的程序还要继续运行
	if err != nil {
		return nil, err
	}
	c.Stdout, c.Stderr = log, log
	if err := c.Start(); err != nil {
		log.Close()
		os.Remove(log.Name())
		return nil, err
	}
	done := make(chan error, 1)
	go func() {
		err := c.Wait()
		if err != nil {
			b := make([]byte, 400)
			k, _ := log.ReadAt(b, 0)
			err = fmt.Errorf("%s (%w)", strings.TrimSpace(strings.ToValidUTF8(string(b[:k]), "?")), err)
		}
		log.Close()
		os.Remove(log.Name())
		done <- err
	}()
	return func(d time.Duration) error {
		select {
		case err := <-done:
			return err
		case <-time.After(d):
			return nil
		}
	}, nil
}

// withActions 截下自定义动作的编号，其余按键照常输入
type withActions struct{ injector }

func (w withActions) key(usage uint16, media, down bool) {
	if !media || usage < actBase || usage >= actBase+actCount {
		w.injector.key(usage, media, down)
	} else if down {
		if _, err := startAction(int(usage - actBase)); err != nil {
			fmt.Println("自定义动作没有运行:", err)
		}
	}
}
