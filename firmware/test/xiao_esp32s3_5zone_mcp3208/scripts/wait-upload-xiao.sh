#!/usr/bin/env sh
set -eu

PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PIO="${PIO:-$HOME/.platformio/penv/bin/pio}"
TIMEOUT_SECONDS="${1:-90}"
END_AT=$(( $(date +%s) + TIMEOUT_SECONDS ))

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

echo "Waiting up to ${TIMEOUT_SECONDS}s for a XIAO/ESP32 USB serial port..."
echo "While this waits: hold BOOT, tap RESET, then release BOOT. Or unplug, hold BOOT, plug USB in, release BOOT."

while [ "$(date +%s)" -lt "$END_AT" ]; do
  PORT=$(find_port || true)
  if [ -n "$PORT" ]; then
    echo "Found $PORT"
    exec "$PIO" run -d "$PROJECT_DIR" -t upload --upload-port "$PORT"
  fi
  sleep 1
done

echo "Timed out. Current visible serial ports:"
ls -1 /dev/cu.* 2>/dev/null | sed 's/^/  /' || true
exit 1
