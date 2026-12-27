//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

// 用登录 shell，才有用户自己的 PATH
func shell(script string) *exec.Cmd {
	sh, err := exec.LookPath("bash")
	if err != nil {
		sh = "/bin/sh"
	}
	c := exec.Command(sh, "-lc", script)
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c
}
