//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

// 让浏览器独立于启动器的终端，关终端不会连带关掉用户的其它浏览器窗口
func detach(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }

func hide(c *exec.Cmd) { detach(c) }
