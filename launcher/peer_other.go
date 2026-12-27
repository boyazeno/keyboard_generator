//go:build !linux

package main

func samePeer(string, any) bool { return true }
