#!/bin/sh
# 编译三个平台的可执行文件到 release/。需要 Go ≥1.26；先运行 npm run build
set -e
cd "$(dirname "$0")/.."
cp KEEBKIT.html launcher/app.html
mkdir -p release; rm -f release/KEEBKIT-*; cd launcher; export CGO_ENABLED=0
b() { GOOS=$1 GOARCH=$2 go build -buildvcs=false -trimpath -ldflags "-s -w $4" -o "../release/$3" . ; }
(cd ../driver; b linux amd64 KEEBKIT-driver-linux & b windows amd64 KEEBKIT-driver-windows.exe; wait)
cp ../release/KEEBKIT-driver-linux ../release/KEEBKIT-driver-windows.exe .     # 嵌进主程序
b linux amd64 KEEBKIT-linux &
b windows amd64 KEEBKIT-windows.exe "-H windowsgui" &
b darwin arm64 KEEBKIT-macos-arm64 &
b darwin amd64 KEEBKIT-macos-intel &
wait
for f in KEEBKIT-linux KEEBKIT-windows.exe KEEBKIT-macos-arm64 KEEBKIT-macos-intel; do test -s ../release/$f; done
