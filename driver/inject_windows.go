package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

const needRepeat = true // SendInput 注入的按键系统不会自动连发

var sendInput = syscall.NewLazyDLL("user32.dll").NewProc("SendInput")

type vkey struct {
	vk, scan uint16
	ext      bool
}

// 扫描码与普通键不同、或带 E0 前缀的键
var special = map[uint16]vkey{
	0x46: {vk: 0x2C, ext: true}, 0x48: {vk: 0x13}, 0x53: {vk: 0x90, ext: true},
	0x49: {scan: 0x52, ext: true}, 0x4A: {scan: 0x47, ext: true}, 0x4B: {scan: 0x49, ext: true}, 0x4C: {scan: 0x53, ext: true},
	0x4D: {scan: 0x4F, ext: true}, 0x4E: {scan: 0x51, ext: true}, 0x4F: {scan: 0x4D, ext: true}, 0x50: {scan: 0x4B, ext: true},
	0x51: {scan: 0x50, ext: true}, 0x52: {scan: 0x48, ext: true}, 0x54: {scan: 0x35, ext: true}, 0x58: {scan: 0x1C, ext: true},
	0x65: {scan: 0x5D, ext: true}, 0xE3: {scan: 0x5B, ext: true}, 0xE4: {scan: 0x1D, ext: true}, 0xE6: {scan: 0x38, ext: true}, 0xE7: {scan: 0x5C, ext: true},
}
var mediaVK = map[uint16]uint16{0xE9: 0xAF, 0xEA: 0xAE, 0xE2: 0xAD, 0xCD: 0xB3, 0xB5: 0xB0, 0xB6: 0xB1, 0x192: 0xB7}

func lookup(usage uint16, media bool) (vkey, bool) {
	if media {
		v, ok := mediaVK[usage]
		return vkey{vk: v, ext: true}, ok
	}
	if k, ok := special[usage]; ok {
		return k, true
	}
	if usage >= 0x68 && usage <= 0x73 { // F13-F24
		return vkey{vk: 0x7C + usage - 0x68}, true
	}
	c := evdev[usage&255]
	return vkey{scan: c}, c > 0 && c <= 88
}

type winput struct{}

func newInjector() (injector, error) { return winput{}, sendInput.Find() }

func (winput) key(usage uint16, media, down bool) {
	k, ok := lookup(usage, media)
	if !ok {
		return
	}
	// INPUT{type; KEYBDINPUT}，64 位下共 40 字节
	in := struct {
		typ      uint32
		_        uint32
		vk, scan uint16
		flags    uint32
		time     uint32
		_        uint32
		extra    uintptr
		_        [8]byte
	}{typ: 1, vk: k.vk, scan: k.scan}
	if k.vk == 0 {
		in.flags |= 8 // KEYEVENTF_SCANCODE
	}
	if k.ext {
		in.flags |= 1
	}
	if !down {
		in.flags |= 2
	}
	sendInput.Call(1, uintptr(unsafe.Pointer(&in)), unsafe.Sizeof(in))
}
func (winput) close() {}

func granted() error      { return nil }
func setup() error        { return errors.New("Windows 不需要 setup") }
func setupSerial() error  { return nil }
func canOpen(string) bool { return true }
func unsetup() error      { return nil }
func autostartFile() string {
	return filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs\Startup\keebkit-driver.vbs`)
}

// 隐藏窗口启动。VBS 按 ANSI 读取，路径里的非 ASCII 字符写成 ChrW
func autostartBody() string {
	expr := `Chr(34)`
	for _, u := range syscall.StringToUTF16(self()) {
		if u != 0 {
			expr += fmt.Sprintf("&ChrW(%d)", int16(u))
		}
	}
	return "CreateObject(\"WScript.Shell\").Run " + expr + "&Chr(34)&\" run\", 0\r\n"
}
func pause() { fmt.Print("按回车关闭…"); bufio.NewReader(os.Stdin).ReadString('\n') }
