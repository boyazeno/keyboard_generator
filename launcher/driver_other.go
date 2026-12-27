//go:build !linux && !windows

package main

var driverBin []byte

func driverPath() string   { return "" }
func elevate(string) error { return nil }
