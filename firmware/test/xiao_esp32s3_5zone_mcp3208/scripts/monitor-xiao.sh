#!/usr/bin/env sh
set -eu

PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PIO="${PIO:-$HOME/.platformio/penv/bin/pio}"

for pattern in \
  "/dev/cu.usbmodem"* \
  "/dev/cu.usbserial"* \
  "/dev/cu.wchusbserial"* \
  "/dev/cu.SLAB_USBtoUART"* \
  "/dev/cu.usb"*; do
  for port in $pattern; do
    [ -e "$port" ] || continue
    case "$port" in
      *LGMonitor*|*Bluetooth*|*Beats*|*debug-console*) continue ;;
    esac
    echo "Monitoring $port"
    exec "$PIO" device monitor -d "$PROJECT_DIR" -p "$port" -b 115200
  done
done

echo "No XIAO/ESP32 USB serial port found for monitor."
ls -1 /dev/cu.* 2>/dev/null | sed 's/^/  /' || true
exit 1
