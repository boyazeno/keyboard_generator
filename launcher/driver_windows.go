package main

import (
	_ "embed"
	"os"
	"path/filepath"
)

//go:embed KEEBKIT-driver-windows.exe
var driverBin []byte

func driverPath() string {
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "KEEBKIT", "KEEBKIT-driver.exe")
}
func elevate(string) error { return nil } // 不需要管理员权限
