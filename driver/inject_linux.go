//go:build !fake

package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"golang.org/x/sys/unix"
)

const needRepeat = false // 内核 EV_REP 负责连发

var mediaCodes = map[uint16]uint16{0xE9: 115, 0xEA: 114, 0xE2: 113, 0xCD: 164, 0xB5: 163, 0xB6: 165, 0x6F: 225, 0x70: 224, 0x192: 140}

const (
	uiSetEvBit, uiSetKeyBit = 0x40045564, 0x40045565
	uiDevCreate, uiDevDestr = 0x5501, 0x5502
)

type uinput struct{ f *os.File }

func newInjector() (injector, error) {
	f, err := os.OpenFile("/dev/uinput", os.O_WRONLY|unix.O_NONBLOCK, 0)
	if err != nil {
		return nil, fmt.Errorf("没有权限创建虚拟键盘 (%w)\n请先运行一次:  sudo %s setup\n然后重新插拔键盘；仍不行就注销再登录", err, self())
	}
	fd := int(f.Fd())
	set := func(req uint, v int) {
		if e := unix.IoctlSetInt(fd, req, v); e != nil && err == nil {
			err = e
		}
	}
	set(uiSetEvBit, 1)
	set(uiSetEvBit, 0x14)
	for _, c := range evdev {
		if c != 0 {
			set(uiSetKeyBit, int(c))
		}
	}
	for _, c := range mediaCodes {
		set(uiSetKeyBit, int(c))
	}
	var b bytes.Buffer // struct uinput_user_dev
	name := make([]byte, 80)
	copy(name, "KEEBKIT")
	b.Write(name)
	binary.Write(&b, binary.LittleEndian, []uint16{3, 0x16C0, 0x27DB, 1})
	b.Write(make([]byte, 4+4*64*4))
	if err == nil {
		_, err = f.Write(b.Bytes())
	}
	set(uiDevCreate, 0)
	if err != nil {
		f.Close()
		return nil, fmt.Errorf("创建虚拟键盘失败: %w", err)
	}
	time.Sleep(300 * time.Millisecond) // 等桌面识别新设备
	return &uinput{f}, nil
}

func (u *uinput) key(usage uint16, media, down bool) {
	c := mediaCodes[usage]
	if !media {
		c = evdev[usage&255]
	}
	if c == 0 {
		return
	}
	v := int32(0)
	if down {
		v = 1
	}
	var b bytes.Buffer
	for _, e := range []struct {
		T, C uint16
		V    int32
	}{{1, c, v}, {0, 0, 0}} {
		b.Write(make([]byte, 16)) // 64 位 timeval，由内核填写
		binary.Write(&b, binary.LittleEndian, e)
	}
	u.f.Write(b.Bytes())
}
func (u *uinput) close() { unix.IoctlSetInt(int(u.f.Fd()), uiDevDestr, 0); u.f.Close() }

const rulePath = "/etc/udev/rules.d/70-keebkit.rules"
const uinputRule = `KERNEL=="uinput", SUBSYSTEM=="misc", TAG+="uaccess", OPTIONS+="static_node=uinput"
`
const serialRule = `# KEEBKIT: 允许当前登录用户访问 Nano 串口(以及创建虚拟键盘)
SUBSYSTEM=="tty", ATTRS{idVendor}=="1a86|0403|2341|2a03", TAG+="uaccess", ENV{ID_MM_DEVICE_IGNORE}="1"
`

// canOpen 只查权限，不真的打开(打开会让设备复位)
func canOpen(dev string) bool { return unix.Access(dev, unix.R_OK|unix.W_OK) == nil }

// granted 确认授权规则真的写入了。只看设备能否打开不够: 卸载后残留的临时权限会让人误判
func granted() error {
	b, _ := os.ReadFile(rulePath)
	if !bytes.Contains(b, []byte(serialRule)) || !bytes.Contains(b, []byte(uinputRule)) {
		return errors.New("还没有系统授权，请运行:  sudo " + self() + " setup")
	}
	return nil
}

func setup() error { return writeRules(serialRule + uinputRule) }
func setupSerial() error {
	if b, err := os.ReadFile(rulePath); err == nil && bytes.Contains(b, []byte(uinputRule)) {
		return setup() // 已有完整授权，不降级
	}
	return writeRules(serialRule)
}

func writeRules(rules string) error {
	if os.Geteuid() != 0 {
		return fmt.Errorf("需要管理员权限，请运行:  sudo %s setup", self())
	}
	if err := os.WriteFile(rulePath, []byte(rules), 0o644); err != nil {
		return err
	}
	exec.Command("modprobe", "uinput").Run()
	if err := errors.Join(exec.Command("udevadm", "control", "--reload").Run(), exec.Command("udevadm", "trigger", "--name-match=uinput").Run(), exec.Command("udevadm", "trigger", "--subsystem-match=tty").Run(), exec.Command("udevadm", "settle", "--timeout=5").Run()); err != nil {
		return err
	}
	fmt.Println("已写入", rulePath, "\n想撤销时删除这个文件即可。现在重新插拔键盘，再以普通用户运行驱动。")
	return nil
}

func unsetup() error {
	if os.Geteuid() != 0 {
		return fmt.Errorf("需要管理员权限，请运行:  sudo %s unsetup", self())
	}
	if err := os.Remove(rulePath); err != nil && !os.IsNotExist(err) {
		return err
	}
	exec.Command("udevadm", "control", "--reload").Run()
	// 删规则不会收回已经发出的权限，这里主动清掉；其它规则给的权限由下面的 trigger 恢复
	unix.Removexattr("/dev/uinput", "system.posix_acl_access")
	for _, p := range ports() {
		if known[p.vid] != "" {
			unix.Removexattr(p.dev, "system.posix_acl_access")
		}
	}
	exec.Command("udevadm", "trigger", "--name-match=uinput").Run()
	return exec.Command("udevadm", "trigger", "--subsystem-match=tty").Run()
}

func autostartFile() string {
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "autostart", "keebkit-driver.desktop")
}
func autostartBody() string {
	return "[Desktop Entry]\nType=Application\nName=KEEBKIT Driver\nExec=\"" + self() + "\" run\nX-GNOME-Autostart-enabled=true\n"
}
func pause() {}
