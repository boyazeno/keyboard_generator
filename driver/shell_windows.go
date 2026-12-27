package main

import (
	"encoding/base64"
	"os/exec"
	"syscall"
)

func shell(script string) *exec.Cmd {
	var b []byte
	for _, u := range syscall.StringToUTF16(script) {
		if u != 0 {
			b = append(b, byte(u), byte(u>>8))
		}
	}
	c := exec.Command("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", base64.StdEncoding.EncodeToString(b))
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000} // 不闪黑窗口
	return c
}
