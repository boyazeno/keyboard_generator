package main

import (
	"bufio"
	"encoding/binary"
	"fmt"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
)

// samePeer 在内核的连接表里查对方是不是当前用户
func samePeer(remote string, local any) bool {
	r, err := netip.ParseAddrPort(remote)
	la, ok := local.(*net.TCPAddr)
	if err != nil || !ok || !r.Addr().Is4() || la.IP.To4() == nil {
		return false
	}
	hex := func(ip [4]byte, port uint16) string {
		return fmt.Sprintf("%08X:%04X", binary.NativeEndian.Uint32(ip[:]), port)
	}
	from, to := hex(r.Addr().As4(), r.Port()), hex([4]byte(la.IP.To4()), uint16(la.Port))
	f, err := os.Open("/proc/net/tcp")
	if err != nil {
		return false
	}
	defer f.Close()
	for s := bufio.NewScanner(f); s.Scan(); {
		if c := strings.Fields(s.Text()); len(c) > 7 && c[1] == from && c[2] == to {
			return c[7] == strconv.Itoa(os.Getuid())
		}
	}
	return false
}
