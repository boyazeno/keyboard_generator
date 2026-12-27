# KEEBKIT

[中文](#中文) · [English](#english)

![Editor](docs/editor.png)
![Exploded 3D view](docs/3d.png)

## 中文

画出键盘，得到一整套可 3D 打印、可烧录的 Arduino Nano 键盘套件。离线可用，不用安装。

### 下载

| 系统 | 文件 |
|---|---|
| Linux x64 | [KEEBKIT-linux](release/KEEBKIT-linux)（先 `chmod +x KEEBKIT-linux`） |
| Windows x64 | [KEEBKIT-windows.exe](release/KEEBKIT-windows.exe) |
| macOS | [Apple 芯片](release/KEEBKIT-macos-arm64) / [Intel](release/KEEBKIT-macos-intel)（先 `chmod +x`） |

运行后自动打开窗口，关掉窗口程序就退出。也可以直接用浏览器打开 [KEEBKIT.html](KEEBKIT.html)。网页烧录需要 Chrome 或 Edge。程序没有签名，系统可能会提示风险。Windows 和 macOS 版尚未实机测试。

### 使用

1. **绘制**：框选按键（最小 20×20 mm，按 1 mm 扩展成任意形状），设置键位、颜色和像素图案。
2. **手感**：自动选出最接近线性红轴的弹簧，也可以手动选。
3. **3D**：检查外观和结构。
4. **制作**：下载 ZIP（STL、固件、物料表、接线图和组装说明），并烧录 Nano。

先只打印 `test_base` 和 `test_cap`，确认手感后再打印整套。

### 连接方式

- **免驱动**：固件用 V-USB 实现 USB 键盘，需要另接一根 USB 线、3 个电阻和 2 个稳压管。
- **自带 USB 口 + 小驱动**：不需要额外元件，在“制作”页安装驱动。支持 Linux 和 Windows，不支持 macOS。这种方式还能让按键运行自定义脚本。`release/KEEBKIT-driver-*` 是驱动的独立版。

### 硬件

- Arduino Nano（ATmega328P，5V/16MHz），元件面朝下安装，不要焊朝上的排针。
- 弹簧 0.3×4、0.4×5 或 0.5×6 mm，长 10/15/20 mm；沉头螺丝 M2、M2.5、M3。每键两根弹簧和一颗 M3 螺丝组成开关，不需要买轴体。
- 最多 64 键。15 键以内直连，更多时用矩阵，每键加一个 1N4148。

### 开发

需要 Node.js；编译可执行文件还需要 Go ≥ 1.26。

```sh
npm install
npm run build           # 生成 KEEBKIT.html
sh tools/build-exe.sh   # 生成 release/
npm test
```

改动固件后，用 `arduino-cli compile -b arduino:avr:nano --output-dir out firmware/keebkit` 编译，再把 `out/keebkit.ino.hex` 复制为 `assets/firmware.hex`。界面用到新汉字时，运行 `tools/subset-font.py <字体.ttf>`。

## English

Draw a keyboard, get a complete 3D-printable, flashable Arduino Nano keyboard kit. Works offline, nothing to install. The interface and the generated build guide are in Chinese.

### Download

| System | File |
|---|---|
| Linux x64 | [KEEBKIT-linux](release/KEEBKIT-linux) (run `chmod +x KEEBKIT-linux` first) |
| Windows x64 | [KEEBKIT-windows.exe](release/KEEBKIT-windows.exe) |
| macOS | [Apple silicon](release/KEEBKIT-macos-arm64) / [Intel](release/KEEBKIT-macos-intel) (`chmod +x` first) |

It opens its own window and exits when you close it. You can also open [KEEBKIT.html](KEEBKIT.html) directly in a browser. Flashing from the page needs Chrome or Edge. The programs are unsigned, so your system may show a warning. The Windows and macOS builds have not been tested on real machines.

### Usage

1. **绘制 (Draw)**: box-select keys (20×20 mm minimum, any shape on a 1 mm grid), then set key codes, colors and pixel legends.
2. **手感 (Feel)**: springs are picked automatically to come closest to a linear red switch, or choose your own.
3. **3D**: check the look and the structure.
4. **制作 (Make)**: download the ZIP (STL files, firmware, parts list, wiring diagram, assembly guide) and flash the Nano.

Print only `test_base` and `test_cap` first, and print the rest once the key feels right.

### Connection

- **Driverless**: the firmware acts as a USB keyboard through V-USB. Needs a second USB cable, 3 resistors and 2 Zener diodes.
- **Built-in USB port + mini driver**: no extra parts; install the driver from the 制作 page. Linux and Windows only, not macOS. Keys can also run custom scripts in this mode. `release/KEEBKIT-driver-*` is the standalone driver.

### Hardware

- Arduino Nano (ATmega328P, 5V/16MHz), mounted component side down, without upward-facing pin headers.
- Springs 0.3×4, 0.4×5 or 0.5×6 mm, 10/15/20 mm long; countersunk M2, M2.5 and M3 screws. Two springs and an M3 screw form each switch, so no keyswitches are needed.
- Up to 64 keys. Up to 15 are wired directly; larger layouts use a matrix with one 1N4148 per key.

### Development

Needs Node.js, plus Go ≥ 1.26 for the executables.

```sh
npm install
npm run build           # writes KEEBKIT.html
sh tools/build-exe.sh   # writes release/
npm test
```

After changing the firmware, compile it with `arduino-cli compile -b arduino:avr:nano --output-dir out firmware/keebkit` and copy `out/keebkit.ino.hex` to `assets/firmware.hex`. If the interface uses new Chinese characters, run `tools/subset-font.py <font.ttf>`.

## 许可 / License

固件使用 [V-USB](firmware/keebkit/src/usbdrv/License.txt)，按 GPL-2.0-or-later 发布；USB ID 的使用条件见 [USB-IDs-for-free.txt](firmware/keebkit/src/usbdrv/USB-IDs-for-free.txt)。像素字体 Fusion Pixel 使用 [OFL-1.1](assets/fusion-pixel-OFL.txt)。

The firmware uses V-USB and is released under GPL-2.0-or-later; see the linked files for the USB ID terms. The Fusion Pixel font is under OFL-1.1.
