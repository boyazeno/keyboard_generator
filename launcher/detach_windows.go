package main

import (
	"os/exec"
	"syscall"
)

func detach(*exec.Cmd) {}

// 小驱动是控制台程序，由主程序启动时不弹黑窗口
func hide(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000} }
