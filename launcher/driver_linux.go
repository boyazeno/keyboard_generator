package main

import (
	_ "embed"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
)

//go:embed KEEBKIT-driver-linux
var driverBin []byte

func driverPath() string {
	d := os.Getenv("XDG_DATA_HOME")
	if d == "" {
		h, _ := os.UserHomeDir()
		d = filepath.Join(h, ".local", "share")
	}
	return filepath.Join(d, "keebkit", "KEEBKIT-driver")
}

// 通过系统的图形密码框以管理员身份运行驱动的 setup / unsetup
func elevate(arg string) error {
	manual := "也可以在终端运行: sudo \"" + driverPath() + "\" " + arg
	if arg == "setup-serial" { // 此时驱动只是临时释放的，不能让用户去运行它
		manual = "也可以在终端运行 sudo usermod -aG dialout $USER，然后注销再登录"
	}
	p, err := exec.LookPath("pkexec")
	if err != nil {
		return errors.New("系统没有图形授权工具 pkexec。" + manual)
	}
	err = exec.Command(p, driverPath(), arg).Run()
	var e *exec.ExitError
	if errors.As(err, &e) && (e.ExitCode() == 126 || e.ExitCode() == 127) {
		return errors.New("没有完成授权。" + manual)
	} else if err != nil {
		return errors.New("授权步骤失败。" + manual)
	}
	return nil
}
