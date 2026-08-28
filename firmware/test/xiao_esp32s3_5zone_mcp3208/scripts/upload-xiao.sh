#!/usr/bin/env sh
set -eu

PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PIO="${PIO:-$HOME/.platformio/penv/bin/pio}"

find_port() {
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
      printf '%s\n' "$port"
      return 0
    done
  done
  return 1
}

PORT=$(find_port || true)

if [ -z "$PORT" ]; then
  echo "No XIAO/ESP32 USB serial port found."
  echo
  echo "Visible serial ports:"
  ls -1 /dev/cu.* 2>/dev/null | sed 's/^/  /' || true
  echo
  echo "Expected something like /dev/cu.usbmodem101 or /dev/cu.usbserial-*."
  echo "Try a known data USB-C cable, direct laptop port, or XIAO bootloader mode."
  exit 1
fi

echo "Uploading to $PORT"
exec "$PIO" run -d "$PROJECT_DIR" -t upload --upload-port "$PORT"
