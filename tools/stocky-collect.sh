#!/usr/bin/env bash
# Author:      0xWulf
# Description: stocky-collect — a read-only hardware snapshot for Stocky's
#              discovery import and automated fleet ingest (spec §13.2).
#              Prints JSON (schema stocky.discovery/2, docs/discovery-schema.json)
#              to stdout, -o FILE, or pushes directly via --push BASE_URL.
#              Supports bare-metal Linux, SBCs (Raspberry Pi), KVM/cloud VPSes,
#              Synology DSM NASes, macOS (Intel and Apple Silicon), and WSL2
#              (automatically queries the Windows host via WSL interop when
#              available; --wsl-guest forces WSL-only telemetry; --physical-only
#              restores v1 VM refusal).
#              Writes nothing but the JSON and its log
#              (~/logs/stocky-collect_YYYYMMDD_HHMMSS.log). Needs no extra
#              packages; uses smartctl, lspci, lsusb and nvidia-smi only if present.
#              sudo is used for two read-only commands only, never with a
#              prompt (sudo -n): dmidecode (memory modules, board and system
#              serials on x86) and smartctl (drive serials and SMART health).
#              --no-sudo skips them.
# Source:      https://github.com/hexawulf/stocky tools/stocky-collect.sh
# Usage:       stocky-collect.sh [-o FILE] [--push URL] [--token-file FILE] [--no-sudo] [--physical-only] [--wsl-guest] [--print-systemd] [--print-cron] [--dry-run] [-h] [--version]
# Exit codes:  0 ok, 1 error, 2 usage, 3 virtual machine or container (with --physical-only)
# Modified:    2026-12-01
set -euo pipefail

VERSION=2.2.0
SCHEMA=stocky.discovery/2
MAX_ITEMS=200

# For tests only: read /sys, /proc and /etc under this directory instead of /
# (tools/test-collect.sh builds fake machines there). Commands come from PATH.
R=${STOCKY_COLLECT_ROOT:-}

out=''
push_url=''
token_file=''
use_sudo=1
physical_only=0
wsl_guest=0
print_systemd=0
print_cron=0
dry=0

usage() {
  sed -n 's/^# Usage: *//p' "$0"
  echo "  -o FILE           write the JSON to FILE instead of stdout"
  echo "  --push URL        POST snapshot to <URL>/api/stocky/ingest"
  echo "  --token-file FILE read ingest bearer token from FILE (or set STOCKY_TOKEN env)"
  echo "  --no-sudo         skip the two sudo commands (dmidecode, smartctl)"
  echo "  --physical-only   refuse VMs, cloud VPSes, containers and WSL (exit 3)"
  echo "  --wsl-guest       on WSL2, collect only the Linux guest (skip Windows host interop)"
  echo "  --print-systemd   print ready-to-install systemd user timer & service units"
  echo "  --print-cron      print ready-to-install crontab snippet"
  echo "  --dry-run         print what would be read and run, collect nothing"
}

while [ $# -gt 0 ]; do
  case "$1" in
    -o)
      [ $# -ge 2 ] || { usage >&2; exit 2; }
      out=$2
      shift
      ;;
    --push)
      [ $# -ge 2 ] || { usage >&2; exit 2; }
      push_url=${2%/}
      shift
      ;;
    --token-file)
      [ $# -ge 2 ] || { usage >&2; exit 2; }
      token_file=$2
      shift
      ;;
    --token | --token=*)
      echo "error: raw tokens on the command line are refused (visible in ps); use --token-file FILE or STOCKY_TOKEN env" >&2
      exit 2
      ;;
    --no-sudo) use_sudo=0 ;;
    --physical-only) physical_only=1 ;;
    --wsl-guest) wsl_guest=1 ;;
    --print-systemd) print_systemd=1 ;;
    --print-cron) print_cron=1 ;;
    --dry-run) dry=1 ;;
    -h | --help) usage; exit 0 ;;
    --version) echo "stocky-collect $VERSION"; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if [ $print_systemd -eq 1 ]; then
  target_url=${push_url:-https://stocky.example.com}
  tfile=${token_file:-"$HOME/.config/stocky/ingest.token"}
  cat <<EOF
# ~/.config/systemd/user/stocky-collect.service
[Unit]
Description=Stocky hardware discovery snapshot push
After=network-online.target

[Service]
Type=oneshot
ExecStart=$HOME/bin/stocky-collect.sh --push "$target_url" --token-file "$tfile"

# ~/.config/systemd/user/stocky-collect.timer
[Unit]
Description=Run Stocky hardware discovery daily and after boot

[Timer]
OnBootSec=5min
OnCalendar=daily
Persistent=true
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
EOF
  exit 0
fi

if [ $print_cron -eq 1 ]; then
  target_url=${push_url:-https://stocky.example.com}
  tfile=${token_file:-"$HOME/.config/stocky/ingest.token"}
  cat <<EOF
# Stocky hardware discovery — daily at 04:15 + 5 min after reboot.
# Cron output goes to a log file, never the bit bucket: a rejected or
# expired token would otherwise fail silently (check the log when
# snapshots stop arriving). The log directory is created by the cron line
# itself because this script may be the first thing to touch ~/logs on a
# fresh host (A5 round-2 N1).
15 4 * * * mkdir -p "$HOME/logs" && $HOME/bin/stocky-collect.sh --push "$target_url" --token-file "$tfile" >>"$HOME/logs/stocky-collect-cron.log" 2>&1
@reboot sleep 300 && mkdir -p "$HOME/logs" && $HOME/bin/stocky-collect.sh --push "$target_url" --token-file "$tfile" >>"$HOME/logs/stocky-collect-cron.log" 2>&1
EOF
  exit 0
fi

# --- messages and log -------------------------------------------------------------------
LOG_DIR="${HOME:-/tmp}/logs"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/stocky-collect_$(date +%Y%m%d_%H%M%S).log"
if [ -t 2 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != dumb ]; then
  c_info=$'\033[36m' c_warn=$'\033[33m' c_err=$'\033[31m' c_off=$'\033[0m'
else
  c_info='' c_warn='' c_err='' c_off=''
fi
log() { printf '%s %s\n' "$(date +%H:%M:%S)" "$*" >>"$LOG"; }
info() { printf '%s%s%s\n' "$c_info" "$*" "$c_off" >&2; log "INFO $*"; }
warn() { printf '%swarning: %s%s\n' "$c_warn" "$*" "$c_off" >&2; log "WARN $*"; }
die() { printf '%s%s%s\n' "$c_err" "$*" "$c_off" >&2; log "ERROR $*"; exit "${2:-1}"; }
have() { command -v "$1" >/dev/null 2>&1; }
join_list() { # "a, b"
  local out='' x
  for x in "$@"; do out+="${out:+, }$x"; done
  printf '%s' "$out"
}

log "stocky-collect $VERSION root=${R:-/} sudo=$use_sudo physical_only=$physical_only dry=$dry"

# --- small readers -----------------------------------------------------------------------
rd() {
  local f="$R$1"
  [ -r "$f" ] || return 0
  local v
  v=$(tr -d '\000' <"$f" 2>/dev/null | head -n 1) || true
  v=${v#"${v%%[![:space:]]*}"}
  v=${v%"${v##*[![:space:]]}"}
  printf '%s' "$v"
}
rf() {
  [ -r "$1" ] || return 0
  tr -d '\000' <"$1" 2>/dev/null | head -n 1 || true
}
trim() {
  local v=$1
  v=${v#"${v%%[![:space:]]*}"}
  printf '%s' "${v%"${v##*[![:space:]]}"}"
}
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }
sha256_str() {
  if have sha256sum; then
    printf '%s' "$1" | sha256sum | cut -d' ' -f1
  elif have shasum; then
    printf '%s' "$1" | shasum -a 256 | cut -d' ' -f1
  fi
}
iso_now() {
  local d
  d=$(date +%Y-%m-%dT%H:%M:%S%z)
  printf '%s:%s' "${d%??}" "${d#"${d%??}"}"
}
placeholder() {
  case "$(lower "$1")" in
    '' | '-' | 'to be filled by o.e.m.' | 'default string' | 'not specified' | 'not available' | \
      'system serial number' | 'none' | 'unknown' | '0' | '00000000' | '0123456789' | \
      'serial number' | 'base board serial number' | 'n/a' | 'no asset tag' | \
      'system product name' | 'system manufacturer' | 'o.e.m.' | 'oem' | 'sernum'*) return 0 ;;
  esac
  return 1
}

# --- JSON -----------------------------------------------------------------------------------
json_str() {
  local s=$1
  if have iconv; then s=$(printf '%s' "$s" | iconv -c -f UTF-8 -t UTF-8 2>/dev/null) || true; fi
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  case "$s" in
    *[$'\001'-$'\037']* | *$'\177'*)
      local out='' c i LC_ALL=C
      for ((i = 0; i < ${#s}; i++)); do
        c=${s:i:1}
        case "$c" in
          $'\n') out+='\n' ;;
          $'\r') out+='\r' ;;
          $'\t') out+='\t' ;;
          [$'\001'-$'\037'] | $'\177') out+=$(printf '\\u%04x' "'$c") ;;
          *) out+=$c ;;
        esac
      done
      s=$out
      ;;
  esac
  printf '"%s"' "$s"
}

# fields for one object: obj k1 v1 k2 v2 ... ; empty values are left out;
# a key ending in '#' is a number, '?' a boolean, '@' raw pre-encoded JSON
obj() {
  local first=1 k v body=''
  while [ $# -ge 2 ]; do
    k=$1 v=$2
    shift 2
    [ -n "$v" ] || continue
    case "$k" in
      *'#') [[ $v =~ ^[0-9]+$ ]] || continue; k=${k%'#'}; v=$((10#$v)) ;;
      *'?') k=${k%'?'}; [ "$v" = true ] || v=false ;;
      *'@') k=${k%'@'} ;; # already JSON
      raw) ;; # already JSON
      *) v=$(json_str "$v") ;;
    esac
    [ $first -eq 1 ] || body+=', '
    body+="$(json_str "$k"): $v"
    first=0
  done
  printf '{%s}' "$body"
}
raw() {
  local first=1 body='' k v
  while [ $# -ge 2 ]; do
    k=$1 v=$2
    shift 2
    [ -n "$v" ] || continue
    [ $first -eq 1 ] || body+=', '
    body+="$(json_str "$k"): $(json_str "$v")"
    first=0
  done
  [ -n "$body" ] && printf '{%s}' "$body"
  return 0
}
join() {
  local sep=$1 first=1 x
  shift
  for x in "$@"; do
    [ -n "$x" ] || continue
    [ $first -eq 1 ] || printf '%s' "$sep"
    printf '%s' "$x"
    first=0
  done
}

items=()
skipped=()
warnings=()
add_item() {
  if [ ${#items[@]} -ge $MAX_ITEMS ]; then
    [ ${#items[@]} -eq $MAX_ITEMS ] && warnings+=("$(json_str "more than $MAX_ITEMS items; the rest were left out")")
    items+=('')
    return
  fi
  items+=("$1")
}
skip() { skipped+=("$(obj kind "$1" reason "$2")"); warn "$1 skipped: $2"; }
note() { warnings+=("$(json_str "$1")"); warn "$1"; }

# --- sudo ---------------------------------------------------------------------------------
as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif [ $use_sudo -eq 1 ] && have sudo; then
    sudo -n "$@"
  else
    return 1
  fi
}
why_no_root() {
  if [ $use_sudo -eq 0 ]; then echo 'needs sudo (--no-sudo given)'; else echo 'needs sudo (sudo -n is not allowed without a password here)'; fi
}

# --- environment & virtualization classification ------------------------------------------
host_os=${STOCKY_COLLECT_OS:-$(uname -s)}
platform=$(uname -m)
virt_label=''
virtual_bool=false
virtual_type='bare-metal'
macos_collected=0

hostname=''
mid=''
host_model=''
os_name=''
os_version=''
kernel_ver=''
os_json=''
uptime_sec=''
cpu_summary_json=''
mem_total_bytes=''
swap_total_bytes=''
zram_total_bytes=0
storage_total_bytes=0
storage_drive_count=0
smart_overall='unknown'
smart_max_temp=''
unhealthy_drives=()

collect_macos() {
  local sw_name='' sw_ver='' sw_build='' boot_line='' boot_sec='' now_sec=''
  local swap_line='' swap_num='' swap_unit=''
  local hw_out='' hw_model_name='' hw_model_id='' hw_serial='' hw_uuid=''
  local cpu_model='' cpu_vendor='' phys_cores='' logical='' cpu_hz='' max_mhz=''
  local mem_out='' disk_out='' gpu_out='' net_out=''

  if have scutil; then
    hostname=$(scutil --get LocalHostName 2>/dev/null || true)
  fi
  [ -n "$hostname" ] || hostname=$(hostname -s 2>/dev/null || hostname 2>/dev/null || true)

  if have sw_vers; then
    sw_name=$(sw_vers -productName 2>/dev/null || true)
    sw_ver=$(sw_vers -productVersion 2>/dev/null || true)
    sw_build=$(sw_vers -buildVersion 2>/dev/null || true)
  fi
  os_name=${sw_name:-macOS}
  os_version="${sw_ver}${sw_build:+ ($sw_build)}"
  kernel_ver=$(uname -r 2>/dev/null || true)
  os_json=$(obj name "$os_name" version "$os_version" kernel "$kernel_ver")

  if have sysctl; then
    boot_line=$(sysctl -n kern.boottime 2>/dev/null || true)
    boot_sec=$(printf '%s\n' "$boot_line" | sed -n 's/.*[[:space:]]sec = \([0-9]*\).*/\1/p' | head -n 1)
    now_sec=$(date +%s)
    if [[ $boot_sec =~ ^[0-9]+$ ]] && [ "$now_sec" -ge "$boot_sec" ]; then
      uptime_sec=$((now_sec - boot_sec))
    fi
    swap_line=$(sysctl -n vm.swapusage 2>/dev/null || true)
    swap_num=$(printf '%s\n' "$swap_line" | sed -n 's/.*total = \([0-9]*\)\.[0-9]*\([MG]\).*/\1/p' | head -n 1)
    swap_unit=$(printf '%s\n' "$swap_line" | sed -n 's/.*total = [0-9]*\.[0-9]*\([MG]\).*/\1/p' | head -n 1)
    if [[ $swap_num =~ ^[0-9]+$ ]]; then
      case "$swap_unit" in
        G) swap_total_bytes=$((swap_num * 1073741824)) ;;
        M) swap_total_bytes=$((swap_num * 1048576)) ;;
      esac
    fi
    mem_total_bytes=$(sysctl -n hw.memsize 2>/dev/null || true)
    [[ $mem_total_bytes =~ ^[0-9]+$ ]] || mem_total_bytes=''
    hw_model_id=$(sysctl -n hw.model 2>/dev/null || true)
    cpu_model=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || true)
    phys_cores=$(sysctl -n hw.physicalcpu 2>/dev/null || true)
    logical=$(sysctl -n hw.logicalcpu 2>/dev/null || true)
    cpu_hz=$(sysctl -n hw.cpufrequency_max 2>/dev/null || true)
    if [[ $cpu_hz =~ ^[0-9]+$ ]] && [ "$cpu_hz" -ge 1000000 ]; then
      max_mhz=$((cpu_hz / 1000000))
    fi
  fi

  if have system_profiler; then
    hw_out=$(LC_ALL=C system_profiler SPHardwareDataType 2>/dev/null || true)
    hw_model_name=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Model Name:[[:space:]]*//p' | head -n 1)
    [ -n "$hw_model_id" ] || hw_model_id=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Model Identifier:[[:space:]]*//p' | head -n 1)
    hw_serial=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Serial Number (system):[[:space:]]*//p' | head -n 1)
    hw_uuid=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Hardware UUID:[[:space:]]*//p' | head -n 1)
    [ -n "$cpu_model" ] || cpu_model=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Chip:[[:space:]]*//p' | head -n 1)
    [ -n "$cpu_model" ] || cpu_model=$(printf '%s\n' "$hw_out" | sed -n 's/^[[:space:]]*Processor Name:[[:space:]]*//p' | head -n 1)
  fi

  hw_model_name=$(trim "$hw_model_name")
  hw_model_id=$(trim "$hw_model_id")
  hw_serial=$(trim "$hw_serial")
  hw_uuid=$(trim "$hw_uuid")
  placeholder "$hw_serial" && hw_serial=''
  if [ -n "$hw_uuid" ]; then
    local h
    h=$(sha256_str "$hw_uuid")
    [ -n "$h" ] && mid="sha256:$h"
  fi
  if [ -n "$hw_model_name" ] && [ -n "$hw_model_id" ]; then
    host_model="Apple $hw_model_name ($hw_model_id)"
  elif [ -n "$hw_model_name" ]; then
    host_model="Apple $hw_model_name"
  elif [ -n "$hw_model_id" ]; then
    host_model="Apple $hw_model_id"
  else
    host_model='Apple Mac'
  fi
  add_item "$(obj kind system vendor 'Apple' model "$host_model" serial "$hw_serial" raw "$(raw modelId "$hw_model_id")")"

  cpu_model=$(trim "$cpu_model")
  case "$cpu_model" in
    *Intel*) cpu_vendor='Intel' ;;
    *Apple*) cpu_vendor='Apple' ;;
    *AMD*) cpu_vendor='AMD' ;;
  esac
  if [ -n "$cpu_model" ]; then
    add_item "$(obj kind cpu vendor "$cpu_vendor" model "$cpu_model" raw "$(raw cores "${phys_cores:-}" architecture "$platform")")"
    cpu_summary_json=$(obj model "$cpu_model" 'physicalCores#' "$phys_cores" 'logicalCores#' "$logical" 'maxMhz#' "$max_mhz")
  fi

  if have system_profiler; then
    mem_out=$(LC_ALL=C system_profiler SPMemoryDataType 2>/dev/null || true)
    while IFS=$'\037' read -r mslot msize mtype mspeed mvendor mpart mserial; do
      [ -n "$msize" ] || continue
      local mbytes=''
      if [[ $msize =~ ^([0-9]+)[[:space:]]*GB ]]; then mbytes=$((BASH_REMATCH[1] * 1073741824)); fi
      if [[ $msize =~ ^([0-9]+)[[:space:]]*MB ]]; then mbytes=$((BASH_REMATCH[1] * 1048576)); fi
      [ -n "$mbytes" ] && [ "$mbytes" -gt 0 ] || continue
      [[ $mspeed =~ ^([0-9]+) ]] && mspeed=${BASH_REMATCH[1]} || mspeed=''
      placeholder "$mvendor" && mvendor=''
      placeholder "$mpart" && mpart=''
      placeholder "$mserial" && mserial=''
      placeholder "$mtype" && mtype=''
      add_item "$(obj kind memory vendor "$mvendor" model "$mpart" serial "$mserial" 'sizeBytes#' "$mbytes" memoryType "$mtype" 'speedMTs#' "$mspeed" slot "$mslot")"
    done < <(printf '%s\n' "$mem_out" | awk '
      function flush() {
        if (slot != "" && size != "") {
          printf "%s\037%s\037%s\037%s\037%s\037%s\037%s\n", slot, size, type, speed, vendor, part, ser
        }
        size=type=speed=vendor=part=ser=""
      }
      /^[[:space:]]+(BANK|DIMM|SODIMM)[^:]*:[[:space:]]*$/ {
        flush()
        slot=$0; gsub(/^[[:space:]]+|:[[:space:]]*$/, "", slot)
        next
      }
      slot != "" && /^[[:space:]]+Size:[[:space:]]*/ { sub(/^[[:space:]]+Size:[[:space:]]*/, ""); size=$0; next }
      slot != "" && /^[[:space:]]+Type:[[:space:]]*/ { sub(/^[[:space:]]+Type:[[:space:]]*/, ""); type=$0; next }
      slot != "" && /^[[:space:]]+Speed:[[:space:]]*/ { sub(/^[[:space:]]+Speed:[[:space:]]*/, ""); speed=$0; next }
      slot != "" && /^[[:space:]]+Manufacturer:[[:space:]]*/ { sub(/^[[:space:]]+Manufacturer:[[:space:]]*/, ""); vendor=$0; next }
      slot != "" && /^[[:space:]]+Part Number:[[:space:]]*/ { sub(/^[[:space:]]+Part Number:[[:space:]]*/, ""); part=$0; next }
      slot != "" && /^[[:space:]]+Serial Number:[[:space:]]*/ { sub(/^[[:space:]]+Serial Number:[[:space:]]*/, ""); ser=$0; next }
      END { flush() }')

    disk_out=$(LC_ALL=C system_profiler SPNVMeDataType SPSerialATADataType 2>/dev/null || true)
    while IFS=$'\037' read -r dmodel dserial dbytes diface dbsd drem dsmart; do
      [ -n "$dmodel" ] || continue
      [[ $dbytes =~ ^[0-9]+$ ]] && [ "$dbytes" -gt 0 ] || continue
      placeholder "$dserial" && dserial=''
      local dsmart_norm='' drem_bool='false'
      case "$(lower "$drem")" in yes | true | 1) drem_bool='true' ;; esac
      case "$(lower "$dsmart")" in
        verified | passed)
          dsmart_norm='PASSED'
          [ "$smart_overall" = 'unknown' ] && smart_overall='ok'
          ;;
        failing | failed)
          dsmart_norm='FAILED'
          smart_overall='fail'
          unhealthy_drives+=("$(json_str "${dbsd:-disk} ($dmodel): SMART FAILED")")
          ;;
      esac
      storage_total_bytes=$((storage_total_bytes + dbytes))
      storage_drive_count=$((storage_drive_count + 1))
      add_item "$(obj kind drive model "$dmodel" serial "$dserial" 'sizeBytes#' "$dbytes" interface "$diface" 'removable?' "$drem_bool" smartStatus "$dsmart_norm" raw "$(raw name "$dbsd")")"
    done < <(printf '%s\n' "$disk_out" | awk '
      function flush() {
        if (model != "" && bytes != "") {
          printf "%s\037%s\037%s\037%s\037%s\037%s\037%s\n", model, ser, bytes, iface, bsd, rem, smart
        }
        model=ser=bytes=bsd=rem=smart=""; in_vol=0
      }
      /^NVMExpress:/ { flush(); iface="nvme"; next }
      /^SATA\/SATA Express:/ { flush(); iface="sata"; next }
      /^[[:space:]]+Volumes:[[:space:]]*$/ { in_vol=1; next }
      !in_vol && /^[[:space:]]+Capacity:.*\([0-9,]+ bytes\)/ {
        if (model != "") flush()
        s=$0; sub(/^.*\(/, "", s); sub(/ bytes\).*$/, "", s); gsub(/,/, "", s)
        bytes=s; next
      }
      /^[[:space:]]+Model:[[:space:]]*/ {
        if (in_vol) { flush() }
        in_vol=0
        sub(/^[[:space:]]+Model:[[:space:]]*/, ""); model=$0; next
      }
      !in_vol && /^[[:space:]]+Serial Number:[[:space:]]*/ { sub(/^[[:space:]]+Serial Number:[[:space:]]*/, ""); ser=$0; next }
      !in_vol && /^[[:space:]]+BSD Name:[[:space:]]*/ { sub(/^[[:space:]]+BSD Name:[[:space:]]*/, ""); bsd=$0; next }
      !in_vol && /^[[:space:]]+Removable Media:[[:space:]]*/ { sub(/^[[:space:]]+Removable Media:[[:space:]]*/, ""); rem=$0; next }
      !in_vol && /^[[:space:]]+S\.M\.A\.R\.T\. status:[[:space:]]*/ { sub(/^[[:space:]]+S\.M\.A\.R\.T\. status:[[:space:]]*/, ""); smart=$0; next }
      END { flush() }')

    gpu_out=$(LC_ALL=C system_profiler SPDisplaysDataType 2>/dev/null || true)
    while IFS=$'\037' read -r gmodel gvendor gbus gvram; do
      [ -n "$gmodel" ] || continue
      local gbytes='' gonboard='false' gbus_norm='pci'
      if [[ $gvram =~ ^([0-9]+)[[:space:]]*GB ]]; then gbytes=$((BASH_REMATCH[1] * 1073741824)); fi
      if [[ $gvram =~ ^([0-9]+)[[:space:]]*MB ]]; then gbytes=$((BASH_REMATCH[1] * 1048576)); fi
      case "$(lower "$gbus")" in *built-in*) gonboard='true' ;; esac
      gvendor=${gvendor%% (*}
      gvendor=$(trim "$gvendor")
      add_item "$(obj kind gpu vendor "$gvendor" model "$gmodel" 'vramBytes#' "$gbytes" bus "$gbus_norm" 'onboard?' "$gonboard")"
    done < <(printf '%s\n' "$gpu_out" | awk '
      function flush() {
        if (model != "") {
          printf "%s\037%s\037%s\037%s\n", model, vendor, bus, vram
        }
        model=vendor=bus=vram=""
      }
      /^[[:space:]]+Chipset Model:[[:space:]]*/ {
        flush()
        sub(/^[[:space:]]+Chipset Model:[[:space:]]*/, ""); model=$0; next
      }
      model != "" && /^[[:space:]]+Vendor:[[:space:]]*/ { sub(/^[[:space:]]+Vendor:[[:space:]]*/, ""); vendor=$0; next }
      model != "" && /^[[:space:]]+Bus:[[:space:]]*/ { sub(/^[[:space:]]+Bus:[[:space:]]*/, ""); bus=$0; next }
      model != "" && /^[[:space:]]+VRAM[^:]*:[[:space:]]*/ { sub(/^[[:space:]]+VRAM[^:]*:[[:space:]]*/, ""); vram=$0; next }
      END { flush() }')
  fi

  if have networksetup; then
    net_out=$(LC_ALL=C networksetup -listallhardwareports 2>/dev/null || true)
    while IFS=$'\037' read -r nport ndev nmac; do
      [ -n "$nport" ] || continue
      nmac=$(lower "$(trim "$nmac")")
      case "$nmac" in '' | 'n/a' | '(null)') continue ;; esac
      case "$ndev" in bridge*) continue ;; esac
      case "$(lower "$nport")" in *'thunderbolt bridge'* | 'thunderbolt '[0-9]*) continue ;; esac
      local nbus='pci' nonboard='true'
      case "$(lower "$nport")" in *usb*) nbus='usb'; nonboard='false' ;; esac
      add_item "$(obj kind nic model "$nport" serial "$nmac" bus "$nbus" 'onboard?' "$nonboard" raw "$(raw interface "$ndev")")"
    done < <(printf '%s\n' "$net_out" | awk '
      function flush() {
        if (port != "" && mac != "") {
          printf "%s\037%s\037%s\n", port, dev, mac
        }
        port=dev=mac=""
      }
      /^Hardware Port:[[:space:]]*/ { flush(); sub(/^Hardware Port:[[:space:]]*/, ""); port=$0; next }
      /^Device:[[:space:]]*/ { sub(/^Device:[[:space:]]*/, ""); dev=$0; next }
      /^Ethernet Address:[[:space:]]*/ { sub(/^Ethernet Address:[[:space:]]*/, ""); mac=$0; next }
      END { flush() }')
  fi

  log "collected macOS hardware ($host_model)"
  return 0
}

if [ "$host_os" = 'Darwin' ]; then
  if [ $dry -eq 1 ]; then
    info "stocky-collect $VERSION, dry run: nothing is collected or written"
    echo "would read: macOS hardware via sw_vers, sysctl, system_profiler, networksetup (Hardware UUID hashed)"
    echo "would run:  sw_vers, sysctl, system_profiler, networksetup, scutil, uname"
    echo "with sudo: nothing on this platform (macOS)"
    echo "output:     ${out:-stdout}${push_url:+ (push to $push_url)}; log: $LOG"
    exit 0
  fi
  collect_macos
  macos_collected=1
fi

if [ $macos_collected -eq 0 ]; then
if [ -r "$R/etc/synoinfo.conf" ] || [ -r "$R/etc.defaults/synoinfo.conf" ]; then
  virtual_bool=false
  virtual_type='nas'
elif grep -qi microsoft "$R/proc/sys/kernel/osrelease" 2>/dev/null || grep -qi microsoft "$R/proc/version" 2>/dev/null; then
  virt_label='WSL'
  virtual_bool=true
  virtual_type='wsl'
elif [ -e "$R/.dockerenv" ] || [ -e "$R/run/.containerenv" ]; then
  virt_label='container'
  virtual_bool=true
  virtual_type='lxc'
fi

if [ "$virtual_type" = 'bare-metal' ] && have systemd-detect-virt; then
  v=$(systemd-detect-virt --vm 2>/dev/null || true)
  if [ -n "$v" ] && [ "$v" != none ]; then
    virt_label="virtual machine ($v)"
    virtual_bool=true
    case "$v" in
      kvm | qemu) virtual_type='kvm' ;;
      vmware) virtual_type='vmware' ;;
      microsoft | hyperv) virtual_type='hyperv' ;;
      xen) virtual_type='xen' ;;
      *) virtual_type='unknown' ;;
    esac
  else
    vc=$(systemd-detect-virt --container 2>/dev/null || true)
    if [ -n "$vc" ] && [ "$vc" != none ]; then
      virt_label="container ($vc)"
      virtual_bool=true
      case "$vc" in
        wsl) virtual_type='wsl' ;;
        *) virtual_type='lxc' ;;
      esac
    fi
  fi
fi

dmi_all="$(rd /sys/class/dmi/id/sys_vendor) $(rd /sys/class/dmi/id/product_name) $(rd /sys/class/dmi/id/board_vendor)"
case "${dmi_all,,}" in
  *digitalocean* | *hetzner* | *linode* | *akamai* | *'amazon ec2'* | *'google compute engine'* | *vultr* | *upcloud* | *scaleway* | *ovh* | *openstack*)
    [ -n "$virt_label" ] || virt_label="virtual machine ($(trim "$dmi_all"))"
    virtual_bool=true
    [ "$virtual_type" = 'bare-metal' ] && virtual_type='cloud'
    ;;
  *vmware*)
    [ -n "$virt_label" ] || virt_label="virtual machine ($(trim "$dmi_all"))"
    virtual_bool=true
    [ "$virtual_type" = 'bare-metal' ] && virtual_type='vmware'
    ;;
  *hyper-v* | *'microsoft corporation'*'virtual machine'*)
    [ -n "$virt_label" ] || virt_label="virtual machine ($(trim "$dmi_all"))"
    virtual_bool=true
    [ "$virtual_type" = 'bare-metal' ] && virtual_type='hyperv'
    ;;
  *xen*)
    [ -n "$virt_label" ] || virt_label="virtual machine ($(trim "$dmi_all"))"
    virtual_bool=true
    [ "$virtual_type" = 'bare-metal' ] && virtual_type='xen'
    ;;
  *kvm* | *qemu* | *bochs* | *virtualbox* | *innotek* | *'virtual machine'* | *parallels*)
    [ -n "$virt_label" ] || virt_label="virtual machine ($(trim "$dmi_all"))"
    virtual_bool=true
    [ "$virtual_type" = 'bare-metal' ] && virtual_type='kvm'
    ;;
esac

if [ $physical_only -eq 1 ] && [ "$virtual_bool" = true ]; then
  die "${virt_label:-virtual machine}: Stocky tracks physical hardware only" 3
fi

find_win_ps() {
  if [ -n "${STOCKY_WIN_PS:-}" ]; then
    [ -x "$STOCKY_WIN_PS" ] && printf '%s' "$STOCKY_WIN_PS"
    return 0
  fi
  [ -z "$R" ] || return 0
  local p
  for p in \
    "$(command -v pwsh.exe 2>/dev/null || true)" \
    '/mnt/c/Program Files/PowerShell/7/pwsh.exe' \
    "$(command -v powershell.exe 2>/dev/null || true)" \
    '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'; do
    if [ -n "$p" ] && [ -x "$p" ]; then
      printf '%s' "$p"
      return 0
    fi
  done
  return 0
}

win_ps=''
if [ "$virtual_type" = 'wsl' ] && [ $wsl_guest -eq 0 ]; then
  win_ps=$(find_win_ps)
fi

# --- what sudo would run here ------------------------------------------------------------
platform=$(uname -m)
x86=0
case "$platform" in x86_64 | i?86) x86=1 ;; esac
sudo_plan=()
[ $x86 -eq 1 ] && [ "$virtual_bool" = false ] && have dmidecode && sudo_plan+=('dmidecode (memory modules, board and system serials)')
[ -z "$win_ps" ] && have smartctl && sudo_plan+=('smartctl (drive serials and SMART health)')
sudo_text=$(join_list "${sudo_plan[@]+"${sudo_plan[@]}"}")

# --- dry run --------------------------------------------------------------------------------
if [ $dry -eq 1 ]; then
  info "stocky-collect $VERSION, dry run: nothing is collected or written"
  if [ -n "$win_ps" ]; then
    echo "would read: Windows host hardware via WSL interop (CIM/WMI), /etc/machine-id (hashed), /proc/sys/kernel/osrelease"
    echo "would run:  $win_ps (read-only Get-CimInstance queries)$( [ -x /usr/lib/wsl/lib/nvidia-smi ] || have nvidia-smi && echo ', nvidia-smi')"
  else
    echo "would read: /sys/class/dmi/id, /proc/device-tree, /proc/cpuinfo, /proc/meminfo, /proc/uptime, /etc/os-release, /sys/class/net, /sys/block, /sys/bus/usb/devices, /etc/machine-id (hashed)"
    echo "would run:  lsblk, lscpu, uname$(have lspci && echo ', lspci')$(have lsusb && echo ', lsusb')$(have nvidia-smi && echo ', nvidia-smi')"
  fi
  if [ $use_sudo -eq 0 ]; then
    echo "no sudo (--no-sudo): ${sudo_text:-nothing here would need it}"
  elif [ -n "$sudo_text" ]; then
    echo "with sudo -n (never prompts): $sudo_text"
  else
    echo "with sudo: nothing on this platform ($platform)"
  fi
  echo "output:     ${out:-stdout}${push_url:+ (push to $push_url)}; log: $LOG"
  exit 0
fi

if [ $use_sudo -eq 1 ] && [ "$(id -u)" -ne 0 ] && [ -n "$sudo_text" ]; then
  info "sudo -n (no prompt) for: $sudo_text; use --no-sudo to skip"
fi

# --- host & OS telemetry --------------------------------------------------------------------
hostname=$(rd /proc/sys/kernel/hostname)
[ -n "$hostname" ] || hostname=$(hostname 2>/dev/null || true)
machine_id=$(rd /etc/machine-id)
mid=''
if [ -n "$machine_id" ] && have sha256sum; then
  mid="sha256:$(printf '%s' "$machine_id" | sha256sum | cut -d' ' -f1)"
fi

syno_model=''
syno_serial=''
if [ -r "$R/etc.defaults/synoinfo.conf" ]; then
  syno_model=$(sed -n 's/^upnpmodelname="\([^"]*\)".*/\1/p' "$R/etc.defaults/synoinfo.conf" 2>/dev/null | head -n 1)
  [ -n "$syno_model" ] || syno_model=$(sed -n 's/^unique="synology_[^_]*_\([^"]*\)".*/DS\1/p' "$R/etc.defaults/synoinfo.conf" 2>/dev/null | head -n 1)
fi
if [ -z "$syno_model" ] && [ -r "$R/etc/synoinfo.conf" ]; then
  syno_model=$(sed -n 's/^unique="synology_[^_]*_\([^"]*\)".*/DS\1/p' "$R/etc/synoinfo.conf" 2>/dev/null | head -n 1)
  [ -n "$syno_model" ] || syno_model=$(sed -n 's/^upnpmodelname="\([^"]*\)".*/\1/p' "$R/etc/synoinfo.conf" 2>/dev/null | head -n 1)
fi
if [ -r "$R/proc/sys/kernel/syno_serial" ]; then
  syno_serial=$(rd /proc/sys/kernel/syno_serial)
fi

dt_model=$(rd /proc/device-tree/model)
sys_vendor=$(rd /sys/class/dmi/id/sys_vendor)
product=$(rd /sys/class/dmi/id/product_name)
if [ -n "$syno_model" ]; then
  host_model="Synology $syno_model"
elif [ -n "$dt_model" ]; then
  host_model=$dt_model
elif ! placeholder "$product"; then
  host_model=$(trim "$sys_vendor $product")
else
  host_model=$(trim "$(rd /sys/class/dmi/id/board_vendor) $(rd /sys/class/dmi/id/board_name)")
fi
if [ -z "$host_model" ] && [ "$virtual_type" = 'wsl' ]; then
  host_model='WSL2 Virtual Machine'
fi
is_pi=0
case "$dt_model" in *'Raspberry Pi'*) is_pi=1 ;; esac

# OS / Kernel / Uptime
os_name=''
os_version=''
if [ -r "$R/etc/os-release" ]; then
  os_name=$(sed -n 's/^NAME="\?\([^"]*\)"\?$/\1/p' "$R/etc/os-release" 2>/dev/null | head -n 1)
  os_version=$(sed -n 's/^VERSION_ID="\?\([^"]*\)"\?$/\1/p' "$R/etc/os-release" 2>/dev/null | head -n 1)
  [ -n "$os_version" ] || os_version=$(sed -n 's/^VERSION="\?\([^"]*\)"\?$/\1/p' "$R/etc/os-release" 2>/dev/null | head -n 1)
fi
if [ "$virtual_type" = 'nas' ] && [ -r "$R/etc.defaults/VERSION" ]; then
  dsm_ver=$(sed -n 's/^productversion="\([^"]*\)".*/\1/p' "$R/etc.defaults/VERSION" 2>/dev/null | head -n 1)
  dsm_build=$(sed -n 's/^buildnumber="\([^"]*\)".*/\1/p' "$R/etc.defaults/VERSION" 2>/dev/null | head -n 1)
  os_name='Synology DSM'
  os_version="${dsm_ver}${dsm_build:+-$dsm_build}"
fi
kernel_ver=$(rd /proc/sys/kernel/osrelease)
[ -n "$kernel_ver" ] || kernel_ver=$(uname -r 2>/dev/null || true)
os_json=$(obj name "$os_name" version "$os_version" kernel "$kernel_ver")

uptime_sec=''
if [ -r "$R/proc/uptime" ]; then
  up_raw=$(rd /proc/uptime)
  uptime_sec=${up_raw%%[\. ]*}
fi

dmidecode_ok() { [ $x86 -eq 1 ] && [ "$virtual_bool" = false ] && have dmidecode; }
dmi_s() {
  local v
  v=$(as_root dmidecode -s "$1" 2>/dev/null | head -n 1) || return 0
  v=$(trim "$v")
  placeholder "$v" || printf '%s' "$v"
}

# --- Windows host collection via WSL2 interop -----------------------------------------------
cpu_summary_json=''
mem_total_bytes=''
swap_total_bytes=''
zram_total_bytes=0
storage_total_bytes=0
storage_drive_count=0
smart_overall='unknown'
smart_max_temp=''
unhealthy_drives=()
win_collected=0

collect_windows_via_wsl() {
  local ps_script ps_out
  # Pure ASCII, no double quotes: safe for both pwsh.exe and powershell.exe via WSL interop.
  ps_script='$ProgressPreference='\''SilentlyContinue'\'';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8;$s=[string][char]31;function c($v){if($null -eq $v){return '\'''\''};([string]$v -replace '\''[\r\n\t\x1f]'\'','\'' '\'').Trim()};$os=Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue|Select-Object -First 1;if($os){$up=0;if($os.LastBootUpTime){$up=[int][Math]::Max(0,((Get-Date)-$os.LastBootUpTime).TotalSeconds)};$pg=0;if($os.SizeStoredInPagingFiles){$pg=[int64]$os.SizeStoredInPagingFiles*1024};Write-Output (@('\''OS'\'',(c $os.Caption),(c $os.Version),(c $os.BuildNumber),$up,$pg) -join $s)};$cs=Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue|Select-Object -First 1;$csp=Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue|Select-Object -First 1;if($cs){Write-Output (@('\''SYS'\'',(c $cs.Manufacturer),(c $cs.Model),(c $csp.IdentifyingNumber),([int64]$cs.TotalPhysicalMemory)) -join $s)};$bb=Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue|Select-Object -First 1;if($bb){Write-Output (@('\''BOARD'\'',(c $bb.Manufacturer),(c $bb.Product),(c $bb.SerialNumber),(c $bb.Version)) -join $s)};foreach($p in @(Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue)){Write-Output (@('\''CPU'\'',(c $p.Manufacturer),(c $p.Name),([int]$p.NumberOfCores),([int]$p.NumberOfLogicalProcessors),([int]$p.MaxClockSpeed)) -join $s)};foreach($m in @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue)){$mt=$m.SMBIOSMemoryType;if(-not $mt){$mt=$m.MemoryType};$sp=$m.ConfiguredClockSpeed;if(-not $sp){$sp=$m.Speed};Write-Output (@('\''MEM'\'',(c $m.Manufacturer),(c $m.PartNumber),(c $m.SerialNumber),([int64]$m.Capacity),([int]$mt),([int]$sp),([int]$m.FormFactor),(c $m.DeviceLocator),(c $m.BankLabel)) -join $s)};foreach($d in @(Get-CimInstance Win32_DiskDrive -ErrorAction SilentlyContinue)){Write-Output (@('\''DISK'\'',(c $d.Model),(c $d.SerialNumber),([int64]$d.Size),(c $d.InterfaceType),(c $d.MediaType),(c $d.DeviceID),(c $d.PNPDeviceID)) -join $s)};foreach($g in @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue)){Write-Output (@('\''GPU'\'',(c $g.AdapterCompatibility),(c $g.Name),([int64]$g.AdapterRAM),(c $g.PNPDeviceID)) -join $s)};foreach($n in @(Get-CimInstance Win32_NetworkAdapter -Filter '\''PhysicalAdapter=True'\'' -ErrorAction SilentlyContinue)){if($n.MACAddress){Write-Output (@('\''NIC'\'',(c $n.Manufacturer),(c $n.Name),(c $n.MACAddress),(c $n.NetConnectionID),(c $n.PNPDeviceID)) -join $s)}}'

  ps_out=$(
    (
      if [ -z "${STOCKY_WIN_PS:-}" ] && [ -d /mnt/c ]; then cd /mnt/c; fi
      if have timeout; then
        timeout 25 "$win_ps" -NoProfile -NonInteractive -Command "$ps_script"
      else
        "$win_ps" -NoProfile -NonInteractive -Command "$ps_script"
      fi
    ) </dev/null 2>/dev/null | tr -d '\r'
  ) || true

  if ! grep -Eq $'^(OS|SYS|CPU|MEM)\x1f' <<<"$ps_out"; then
    return 1
  fi

  local win_os_name='' win_os_ver='' win_sys_mem='' win_host_model=''
  local win_cpu_model='' win_cpu_phys=0 win_cpu_log=0 win_cpu_mhz='' win_cpu_count=0
  local win_mem_sum=0 have_nvidia_gpu=0

  # Prefer nvidia-smi via WSL for NVIDIA GPUs (exact VRAM > 4 GiB, UUID, PCI slot)
  local nvidia_bin=''
  if have nvidia-smi; then nvidia_bin='nvidia-smi'
  elif [ -x /usr/lib/wsl/lib/nvidia-smi ]; then nvidia_bin='/usr/lib/wsl/lib/nvidia-smi'
  fi
  if [ -n "$nvidia_bin" ]; then
    while IFS=',' read -r g_name g_uuid g_mem_mib g_bus; do
      g_name=$(trim "$g_name")
      [ -n "$g_name" ] || continue
      g_uuid=$(trim "$g_uuid")
      g_mem_mib=$(trim "$g_mem_mib")
      g_mem_mib=${g_mem_mib%% *}
      g_bus=$(trim "$g_bus")
      local vram_b=''
      [[ $g_mem_mib =~ ^[0-9]+$ ]] && vram_b=$((g_mem_mib * 1048576))
      add_item "$(obj kind gpu vendor 'NVIDIA' model "$g_name" serial "$g_uuid" 'vramBytes#' "$vram_b" bus 'pci' slot "$g_bus")"
      have_nvidia_gpu=1
    done < <(LC_ALL=C "$nvidia_bin" --query-gpu=name,uuid,memory.total,pci.bus_id --format=csv,noheader,nounits 2>/dev/null || true)
  fi

  while IFS=$'\037' read -r rec f1 f2 f3 f4 f5 f6 f7 f8 f9; do
    case "$rec" in
      OS)
        win_os_name=$(trim "${f1#Microsoft }")
        win_os_ver=$(trim "$f2")
        if [ -n "$win_os_name" ]; then
          os_name="${win_os_name} (WSL2)"
          os_version=$win_os_ver
          os_json=$(obj name "$os_name" version "$os_version" kernel "$kernel_ver")
        fi
        [[ $f4 =~ ^[0-9]+$ ]] && uptime_sec=$f4
        [[ $f5 =~ ^[0-9]+$ ]] && swap_total_bytes=$f5
        ;;
      SYS)
        local sv sm ss
        sv=$(trim "$f1") sm=$(trim "$f2") ss=$(trim "$f3")
        placeholder "$sv" && sv=''
        placeholder "$sm" && sm=''
        placeholder "$ss" && ss=''
        [[ $f4 =~ ^[0-9]+$ ]] && [ "$f4" -gt 0 ] && win_sys_mem=$f4
        if [ -n "$sm" ]; then
          add_item "$(obj kind system vendor "$sv" model "$sm" serial "$ss")"
          win_host_model=$(trim "$sv $sm")
        fi
        ;;
      BOARD)
        local bv bm bs bver
        bv=$(trim "$f1") bm=$(trim "$f2") bs=$(trim "$f3") bver=$(trim "$f4")
        placeholder "$bv" && bv=''
        placeholder "$bm" && bm=''
        placeholder "$bs" && bs=''
        placeholder "$bver" && bver=''
        if [ -n "$bm" ]; then
          add_item "$(obj kind board vendor "$bv" model "$bm" serial "$bs" raw "$(raw version "$bver")")"
          [ -n "$win_host_model" ] || win_host_model=$(trim "$bv $bm")
        fi
        ;;
      CPU)
        local cv cm cc cl cmhz
        cv=$(trim "$f1") cm=$(trim "$f2") cc=$f3 cl=$f4 cmhz=$f5
        case "$cv" in
          GenuineIntel) cv=Intel ;;
          AuthenticAMD) cv=AMD ;;
        esac
        if [ -n "$cm" ]; then
          add_item "$(obj kind cpu vendor "$cv" model "$cm" slot "$([ "$win_cpu_count" -gt 0 ] && echo "socket $win_cpu_count")" raw "$(raw cores "${cc:-}" architecture "$platform")")"
          [ -n "$win_cpu_model" ] || win_cpu_model=$cm
          [[ $cc =~ ^[0-9]+$ ]] && win_cpu_phys=$((win_cpu_phys + cc))
          [[ $cl =~ ^[0-9]+$ ]] && win_cpu_log=$((win_cpu_log + cl))
          if [[ $cmhz =~ ^[0-9]+$ ]] && [ "$cmhz" -gt 0 ]; then
            [ -n "$win_cpu_mhz" ] || win_cpu_mhz=$cmhz
          fi
          win_cpu_count=$((win_cpu_count + 1))
        fi
        ;;
      MEM)
        local mv mp ms mbytes mtype_code mspeed mform_code mloc mbank mtype='' mform=''
        mv=$(trim "$f1") mp=$(trim "$f2") ms=$(trim "$f3") mbytes=$f4
        mtype_code=$f5 mspeed=$f6 mform_code=$f7 mloc=$(trim "$f8") mbank=$(trim "$f9")
        [[ $mbytes =~ ^[0-9]+$ ]] && [ "$mbytes" -gt 0 ] || continue
        win_mem_sum=$((win_mem_sum + mbytes))
        placeholder "$mv" && mv=''
        placeholder "$mp" && mp=''
        placeholder "$ms" && ms=''
        case "$mtype_code" in
          20) mtype='DDR' ;;
          21) mtype='DDR2' ;;
          24) mtype='DDR3' ;;
          26) mtype='DDR4' ;;
          30) mtype='LPDDR4' ;;
          34) mtype='DDR5' ;;
          35) mtype='LPDDR5' ;;
        esac
        case "$mform_code" in
          8) mform='DIMM' ;;
          12) mform='SODIMM' ;;
        esac
        [[ $mspeed =~ ^[0-9]+$ ]] && [ "$mspeed" -gt 0 ] || mspeed=''
        add_item "$(obj kind memory vendor "$mv" model "$mp" serial "$ms" 'sizeBytes#' "$mbytes" memoryType "$mtype" 'speedMTs#' "$mspeed" formFactor "$mform" slot "$mloc" raw "$(raw bank "$mbank")")"
        ;;
      DISK)
        local dm ds dbytes diface dmedia ddev dpnp iface='' drem='false'
        dm=$(trim "$f1") ds=$(trim "$f2") dbytes=$f3 diface=$(trim "$f4") dmedia=$(trim "$f5") ddev=$(trim "$f6") dpnp=$(trim "$f7")
        [[ $dbytes =~ ^[0-9]+$ ]] && [ "$dbytes" -gt 0 ] || continue
        case "${dm,,}" in *'virtual disk'* | *'msft virtual'*) continue ;; esac
        placeholder "$ds" && ds=''
        case "${dpnp,,} ${dm,,}" in
          *nvme*) iface='nvme' ;;
          *)
            case "${diface,,}" in
              *usb*) iface='usb'; drem='true' ;;
              *ide* | *sata* | *scsi*) iface='sata' ;;
            esac
            ;;
        esac
        case "${dmedia,,}" in *removable*) drem='true' ;; esac
        storage_total_bytes=$((storage_total_bytes + dbytes))
        storage_drive_count=$((storage_drive_count + 1))
        add_item "$(obj kind drive model "$dm" serial "$ds" 'sizeBytes#' "$dbytes" interface "$iface" 'removable?' "$drem" raw "$(raw name "$ddev" interfaceType "$diface")")"
        ;;
      GPU)
        local gv gm gram gpnp
        gv=$(trim "$f1") gm=$(trim "$f2") gram=$f3 gpnp=$(trim "$f4")
        [ -n "$gm" ] || continue
        case "${gv,,} ${gm,,}" in
          *bochs* | *cirrus* | *qxl* | *virtio* | *'vmware svga'* | *'microsoft basic'* | *'remote display'* | *virtual* | *parsec* | *citrix*) continue ;;
        esac
        if [ $have_nvidia_gpu -eq 1 ]; then
          case "${gv,,} ${gm,,}" in *nvidia*) continue ;; esac
        fi
        [[ $gram =~ ^[0-9]+$ ]] && [ "$gram" -gt 0 ] || gram=''
        add_item "$(obj kind gpu vendor "$gv" model "$gm" 'vramBytes#' "$gram" bus 'pci' raw "$(raw pnp "$gpnp")")"
        ;;
      NIC)
        local nv nm nmac nconn npnp nbus='pci' nonboard='true'
        nv=$(trim "$f1") nm=$(trim "$f2") nmac=$(trim "${f3,,}") nconn=$(trim "$f4") npnp=$(trim "$f5")
        [ -n "$nm" ] || continue
        case "${nm,,} ${npnp,,}" in
          *hyper-v* | *virtual* | *'wan miniport'* | *loopback* | *wsl* | *bluetooth* | *'root\\'* | *'root/'*) continue ;;
        esac
        case "${npnp,,}" in usb*) nbus='usb'; nonboard='false' ;; esac
        add_item "$(obj kind nic vendor "$nv" model "$nm" serial "$nmac" bus "$nbus" 'onboard?' "$nonboard" raw "$(raw interface "$nconn")")"
        ;;
    esac
  done <<<"$ps_out"

  if [ -n "$win_cpu_model" ]; then
    cpu_summary_json=$(obj model "$win_cpu_model" 'physicalCores#' "$win_cpu_phys" 'logicalCores#' "$win_cpu_log" 'maxMhz#' "$win_cpu_mhz")
  fi
  if [ "$win_mem_sum" -gt 0 ]; then
    mem_total_bytes=$win_mem_sum
  elif [ -n "$win_sys_mem" ]; then
    mem_total_bytes=$win_sys_mem
  fi
  [ -n "$win_host_model" ] && host_model=$win_host_model
  virtual_bool=false
  virtual_type='bare-metal'
  log "collected Windows host hardware via WSL interop ($win_ps)"
  return 0
}

if [ -n "$win_ps" ]; then
  if collect_windows_via_wsl; then
    win_collected=1
  else
    note "Windows host interop ($win_ps) returned no data; falling back to WSL2 guest telemetry"
  fi
fi

if [ $win_collected -eq 0 ]; then
# --- system ----------------------------------------------------------------------------------
sys_mem_bytes=''
if [ -n "$syno_model" ]; then
  add_item "$(obj kind system vendor 'Synology' model "Synology $syno_model" serial "$syno_serial")"
elif [ -n "$dt_model" ]; then
  serial=$(rd /proc/device-tree/serial-number)
  mem=''
  revision=$(sed -n 's/^Revision[[:space:]]*:[[:space:]]*//p' "$R/proc/cpuinfo" 2>/dev/null | head -n 1)
  if [[ $revision =~ ^[0-9a-fA-F]+$ ]] && (((16#$revision >> 23) & 1)); then
    mem=$(((256 << ((16#$revision >> 20) & 7)) * 1048576))
    sys_mem_bytes=$mem
  fi
  vendor=''
  [ $is_pi -eq 1 ] && vendor='Raspberry Pi Ltd'
  add_item "$(obj kind system vendor "$vendor" model "$dt_model" serial "$serial" 'memoryBytes#' "$mem" raw "$(raw revision "$revision")")"
else
  serial=''
  if dmidecode_ok; then
    serial=$(dmi_s system-serial-number) || true
    [ -n "$serial" ] || as_root true 2>/dev/null || note "system serial $(why_no_root)"
  fi
  if ! placeholder "$product"; then
    add_item "$(obj kind system vendor "$sys_vendor" model "$product" serial "$serial" raw "$(raw version "$(rd /sys/class/dmi/id/product_version)")")"
  fi
  board_vendor=$(rd /sys/class/dmi/id/board_vendor)
  board_name=$(rd /sys/class/dmi/id/board_name)
  if [ -n "$board_name" ] && ! placeholder "$board_name"; then
    bserial=''
    dmidecode_ok && bserial=$(dmi_s baseboard-serial-number)
    add_item "$(obj kind board vendor "$board_vendor" model "$board_name" serial "$bserial" raw "$(raw version "$(rd /sys/class/dmi/id/board_version)")")"
  fi
fi

# --- cpu --------------------------------------------------------------------------------------
cpu_summary_json=''
if have lscpu; then
  cpu_text=$(LC_ALL=C lscpu 2>/dev/null || true)
  field() { sed -n "s/^$1:[[:space:]]*//p" <<<"$cpu_text" | head -n 1; }
  cpu_model=$(field 'Model name')
  cpu_vendor=$(field 'Vendor ID')
  sockets=$(field 'Socket(s)')
  cores=$(field 'Core(s) per socket')
  [ -n "$cores" ] || cores=$(field 'Core(s) per cluster')
  logical=$(field 'CPU(s)')
  max_mhz=$(field 'CPU max MHz')
  max_mhz=${max_mhz%%.*}
  case "$cpu_vendor" in
    GenuineIntel) cpu_vendor=Intel ;;
    AuthenticAMD) cpu_vendor=AMD ;;
  esac
  [[ $sockets =~ ^[0-9]+$ ]] || sockets=1
  phys_cores=''
  if [[ $cores =~ ^[0-9]+$ ]]; then
    phys_cores=$((cores * sockets))
  elif [[ $logical =~ ^[0-9]+$ ]]; then
    phys_cores=$logical
  fi
  [[ $logical =~ ^[0-9]+$ ]] || logical=$phys_cores
  if [ -n "$cpu_model" ]; then
    for ((i = 0; i < sockets && i < 8; i++)); do
      add_item "$(obj kind cpu vendor "$cpu_vendor" model "$cpu_model" slot "$([ "$sockets" -gt 1 ] && echo "socket $i")" raw "$(raw cores "${cores:-}" architecture "$(field Architecture)")")"
    done
    cpu_summary_json=$(obj model "$cpu_model" 'physicalCores#' "$phys_cores" 'logicalCores#' "$logical" 'maxMhz#' "$max_mhz")
  fi
elif [ -r "$R/proc/cpuinfo" ]; then
  cpu_model=$(sed -n 's/^model name[[:space:]]*:[[:space:]]*//p' "$R/proc/cpuinfo" 2>/dev/null | head -n 1)
  cpu_vendor=$(sed -n 's/^vendor_id[[:space:]]*:[[:space:]]*//p' "$R/proc/cpuinfo" 2>/dev/null | head -n 1)
  cores=$(sed -n 's/^cpu cores[[:space:]]*:[[:space:]]*//p' "$R/proc/cpuinfo" 2>/dev/null | head -n 1)
  logical=$(grep -c '^processor[[:space:]]*:' "$R/proc/cpuinfo" 2>/dev/null || true)
  [ -n "$cores" ] || cores=$logical
  case "$cpu_vendor" in
    GenuineIntel) cpu_vendor=Intel ;;
    AuthenticAMD) cpu_vendor=AMD ;;
  esac
  if [ -n "$cpu_model" ]; then
    add_item "$(obj kind cpu vendor "$cpu_vendor" model "$cpu_model" raw "$(raw cores "${cores:-}" architecture "$platform")")"
    cpu_summary_json=$(obj model "$cpu_model" 'physicalCores#' "$cores" 'logicalCores#' "$logical")
  else
    skip cpu 'lscpu not found'
  fi
else
  skip cpu 'lscpu not found'
fi

# --- memory (x86 dmidecode + /proc/meminfo summary) -------------------------------------------
dmi_mem_total=0
if [ $x86 -eq 1 ] && [ "$virtual_bool" = false ]; then
  if ! have dmidecode; then
    skip memory 'dmidecode not installed'
  elif mem_text=$(as_root dmidecode -t 17 2>/dev/null); then
    while IFS=$'\037' read -r size type speed form locator bank vendor part serial; do
      [ -n "$size" ] || continue
      case "$size" in *'No Module'* | *'Not Installed'* | 0*) continue ;; esac
      bytes=''
      if [[ $size =~ ^([0-9]+)[[:space:]]*GB ]]; then bytes=$((BASH_REMATCH[1] * 1073741824)); fi
      if [[ $size =~ ^([0-9]+)[[:space:]]*MB ]]; then bytes=$((BASH_REMATCH[1] * 1048576)); fi
      [ -n "$bytes" ] && dmi_mem_total=$((dmi_mem_total + bytes))
      [[ $speed =~ ^([0-9]+) ]] && speed=${BASH_REMATCH[1]} || speed=''
      placeholder "$vendor" && vendor=''
      placeholder "$part" && part=''
      placeholder "$serial" && serial=''
      placeholder "$type" && type=''
      case "$form" in SODIMM | DIMM) ;; *) placeholder "$form" && form='' ;; esac
      add_item "$(obj kind memory vendor "$vendor" model "$part" serial "$serial" 'sizeBytes#' "$bytes" memoryType "$type" 'speedMTs#' "$speed" formFactor "$form" slot "$locator" raw "$(raw bank "$bank" size "$size")")"
    done < <(awk -F': ' '
      function flush() { if (inside) printf "%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\n", size, type, speed, form, loc, bank, man, part, ser }
      /^Memory Device/ { flush(); inside=1; size=type=speed=form=loc=bank=man=part=ser=""; next }
      /^Handle / { flush(); inside=0; next }
      inside {
        sub(/^[ \t]+/, "", $1); v=$2; gsub(/[ \t]+$/, "", v); gsub(/[\t\037]/, " ", v)
        if ($1=="Size") size=v; else if ($1=="Type") type=v; else if ($1=="Speed") speed=v
        else if ($1=="Form Factor") form=v; else if ($1=="Locator") loc=v
        else if ($1=="Bank Locator") bank=v; else if ($1=="Manufacturer") man=v
        else if ($1=="Part Number") part=v; else if ($1=="Serial Number") ser=v
      }
      END { flush() }' <<<"$mem_text")
  else
    skip memory "dmidecode $(why_no_root)"
  fi
fi

mem_total_bytes=''
swap_total_bytes=''
zram_total_bytes=0
if [ -r "$R/proc/meminfo" ]; then
  mt_kb=$(awk '/^MemTotal:/ {print $2}' "$R/proc/meminfo" 2>/dev/null || true)
  st_kb=$(awk '/^SwapTotal:/ {print $2}' "$R/proc/meminfo" 2>/dev/null || true)
  [[ $mt_kb =~ ^[0-9]+$ ]] && mem_total_bytes=$((mt_kb * 1024))
  [[ $st_kb =~ ^[0-9]+$ ]] && swap_total_bytes=$((st_kb * 1024))
fi
[ -z "$mem_total_bytes" ] && [ -n "$sys_mem_bytes" ] && mem_total_bytes=$sys_mem_bytes
[ -z "$mem_total_bytes" ] && [ "$dmi_mem_total" -gt 0 ] && mem_total_bytes=$dmi_mem_total

# --- drives & SMART summary -------------------------------------------------------------------
slot_of() {
  local p
  p=$(readlink -f "$R/sys/block/$1" 2>/dev/null || true)
  if [[ $p =~ /(ata[0-9]+)/ ]]; then echo "${BASH_REMATCH[1]}"
  elif [[ $p =~ /nvme/(nvme[0-9]+)/ ]]; then echo "${BASH_REMATCH[1]}"
  elif [[ $p =~ /(mmc[0-9]+)/ ]]; then echo "${BASH_REMATCH[1]}"
  elif [[ $p =~ /(usb[0-9]+/[0-9.-]+)/ ]]; then echo "${BASH_REMATCH[1]}"
  elif [[ $p =~ /(virtio[0-9]+)/ ]]; then echo "${BASH_REMATCH[1]}"
  fi
}

storage_total_bytes=0
storage_drive_count=0
smart_overall='unknown'
smart_max_temp=''
unhealthy_drives=()

if have lsblk; then
  smart_skipped=0
  while IFS= read -r line; do
    declare -A d=()
    rest=$line
    while [[ $rest =~ ^([A-Z0-9_-]+)=\"([^\"]*)\"[[:space:]]*(.*)$ ]]; do
      printf -v val '%b' "${BASH_REMATCH[2]}"
      d[${BASH_REMATCH[1]}]=$(trim "$val")
      rest=${BASH_REMATCH[3]}
    done
    name=${d[NAME]:-}
    if [[ $name == zram* ]] && [[ ${d[SIZE]:-} =~ ^[0-9]+$ ]]; then
      zram_total_bytes=$((zram_total_bytes + d[SIZE]))
    fi
    if [ "${d[TYPE]:-}" = raid1 ] || [ "${d[TYPE]:-}" = raid5 ] || [ "${d[TYPE]:-}" = raid6 ] || [ "${d[TYPE]:-}" = raid10 ]; then
      add_item "$(obj kind raid model "${d[MODEL]:-$name}" 'sizeBytes#' "${d[SIZE]:-}" interface "${d[TYPE]:-}" raw "$(raw name "$name")")"
      unset d
      continue
    fi
    [ "${d[TYPE]:-}" = disk ] || { unset d; continue; }
    case "$name" in loop* | zram* | ram* | md* | dm-* | nbd* | sr* | synoboot*) unset d; continue ;; esac
    model=${d[MODEL]:-}
    vendor=${d[VENDOR]:-}
    [ "$vendor" = ATA ] && vendor=''
    serial=${d[SERIAL]:-}
    iface=${d[TRAN]:-}
    [[ $name == vd* ]] && [ -z "$iface" ] && iface='virtio'
    rawextra=()
    if [[ $name == mmcblk* ]]; then
      [ -n "$model" ] || model=$(rd "/sys/block/$name/device/name")
      [ -n "$serial" ] || serial=$(rd "/sys/block/$name/device/serial")
      case "$(rd "/sys/block/$name/device/type")" in MMC) iface=emmc ;; *) iface=sd ;; esac
      rawextra=(manfid "$(rd "/sys/block/$name/device/manfid")" oemid "$(rd "/sys/block/$name/device/oemid")")
    fi

    drive_smart=''
    drive_temp=''
    drive_wear=''
    if have smartctl; then
      s_json=''
      if s_json=$(as_root smartctl -i -H -A -j "/dev/$name" 2>/dev/null) || s_json=$(as_root smartctl -i -j "/dev/$name" 2>/dev/null); then
        if [ -z "$serial" ]; then
          serial=$(sed -n 's/^[[:space:]]*"serial_number":[[:space:]]*"\(.*\)",\{0,1\}$/\1/p' <<<"$s_json" | head -n 1)
          serial=${serial//\\\"/\"}
          serial=${serial//\\\\/\\}
        fi
        if [ -z "$model" ]; then
          model=$(sed -n 's/^[[:space:]]*"model_name":[[:space:]]*"\(.*\)",\{0,1\}$/\1/p' <<<"$s_json" | head -n 1)
          model=${model//\\\"/\"}
          model=${model//\\\\/\\}
        fi
        if grep -q '"passed":[[:space:]]*true' <<<"$s_json"; then
          drive_smart='PASSED'
          [ "$smart_overall" = 'unknown' ] && smart_overall='ok'
        elif grep -q '"passed":[[:space:]]*false' <<<"$s_json"; then
          drive_smart='FAILED'
          smart_overall='fail'
          unhealthy_drives+=("$(json_str "$name (${model:-disk}): SMART FAILED")")
        fi
        t_val=$(sed -n 's/^[[:space:]]*"temperature":[[:space:]]*{[[:space:]]*"current":[[:space:]]*\([0-9]\+\).*/\1/p' <<<"$s_json" | head -n 1)
        [ -n "$t_val" ] || t_val=$(sed -n '/"temperature"[[:space:]]*:/,/}/ s/^[[:space:]]*"current":[[:space:]]*\([0-9]\+\).*/\1/p' <<<"$s_json" | head -n 1)
        if [[ $t_val =~ ^[0-9]+$ ]]; then
          drive_temp=$t_val
          if [ -z "$smart_max_temp" ] || [ "$t_val" -gt "$smart_max_temp" ]; then
            smart_max_temp=$t_val
          fi
          if [ "$t_val" -ge 65 ] && [ "$smart_overall" != 'fail' ]; then
            smart_overall='warn'
            unhealthy_drives+=("$(json_str "$name (${model:-disk}): high temp ${t_val}C")")
          fi
        fi
        w_val=$(sed -n 's/.*"\(percentage_used\|wear_leveling_count\)":[[:space:]]*\([0-9]\+\).*/\2/p' <<<"$s_json" | head -n 1)
        if [[ $w_val =~ ^[0-9]+$ ]]; then
          drive_wear=$w_val
          if [ "$w_val" -ge 90 ] && [ "$smart_overall" != 'fail' ]; then
            smart_overall='warn'
            unhealthy_drives+=("$(json_str "$name (${model:-disk}): wear ${w_val}%")")
          fi
        fi
      elif [ -z "$serial" ] && [ $smart_skipped -eq 0 ]; then
        note "drive serials behind USB bridges: smartctl $(why_no_root)"
        smart_skipped=1
      fi
    fi
    placeholder "$serial" && serial=''
    if [[ ${d[SIZE]:-} =~ ^[0-9]+$ ]]; then
      storage_total_bytes=$((storage_total_bytes + d[SIZE]))
      storage_drive_count=$((storage_drive_count + 1))
    fi
    add_item "$(obj kind drive vendor "$vendor" model "$model" serial "$serial" 'sizeBytes#' "${d[SIZE]:-}" interface "$iface" slot "$(slot_of "$name")" 'removable?' "$([ "${d[RM]:-0}" = 1 ] && echo true || echo false)" smartStatus "$drive_smart" 'tempC#' "$drive_temp" 'wearPercent#' "$drive_wear" raw "$(raw name "$name" wwn "${d[WWN]:-}" rotational "${d[ROTA]:-}" "${rawextra[@]}")")"
    unset d
  done < <(LC_ALL=C lsblk -d -b -n -P -o NAME,MODEL,VENDOR,SERIAL,SIZE,TRAN,ROTA,TYPE,RM,WWN 2>/dev/null || true)
elif [ -d "$R/sys/block" ]; then
  smart_bin=''
  if have smartctl; then smart_bin='smartctl'
  elif [ -x /volume1/@appstore/synocli-disk/sbin/smartctl ]; then smart_bin='/volume1/@appstore/synocli-disk/sbin/smartctl'
  fi
  for bdev in "$R"/sys/block/*; do
    [ -e "$bdev" ] || continue
    name=${bdev##*/}
    case "$name" in loop* | zram* | ram* | md* | dm-* | nbd* | sr* | synoboot*) continue ;; esac
    sectors=$(rd "/sys/block/$name/size")
    [[ $sectors =~ ^[0-9]+$ ]] && [ "$sectors" -gt 0 ] || continue
    size_bytes=$((sectors * 512))
    model=$(rd "/sys/block/$name/device/model")
    vendor=$(rd "/sys/block/$name/device/vendor")
    [ "$vendor" = ATA ] && vendor=''
    serial=$(rd "/sys/block/$name/device/serial")
    rota=$(rd "/sys/block/$name/queue/rotational")
    rm_flag=$(rd "/sys/block/$name/removable")
    iface=''
    case "$name" in
      nvme*) iface='nvme' ;;
      sata* | sd*) iface='sata' ;;
      mmcblk*) iface='sd' ;;
      vd*) iface='virtio' ;;
    esac
    drive_smart=''
    drive_temp=''
    drive_wear=''
    if [ -n "$smart_bin" ]; then
      s_json=''
      if s_json=$(as_root "$smart_bin" -i -H -A -j "/dev/$name" 2>/dev/null) || s_json=$(as_root "$smart_bin" -i -H -A -j -d sat "/dev/$name" 2>/dev/null); then
        if [ -z "$serial" ]; then
          serial=$(sed -n 's/^[[:space:]]*"serial_number":[[:space:]]*"\(.*\)",\{0,1\}$/\1/p' <<<"$s_json" | head -n 1)
        fi
        if grep -q '"passed":[[:space:]]*true' <<<"$s_json"; then
          drive_smart='PASSED'
          [ "$smart_overall" = 'unknown' ] && smart_overall='ok'
        elif grep -q '"passed":[[:space:]]*false' <<<"$s_json"; then
          drive_smart='FAILED'
          smart_overall='fail'
          unhealthy_drives+=("$(json_str "$name (${model:-disk}): SMART FAILED")")
        fi
        t_val=$(sed -n 's/^[[:space:]]*"temperature":[[:space:]]*{[[:space:]]*"current":[[:space:]]*\([0-9]\+\).*/\1/p' <<<"$s_json" | head -n 1)
        [ -n "$t_val" ] || t_val=$(sed -n '/"temperature"[[:space:]]*:/,/}/ s/^[[:space:]]*"current":[[:space:]]*\([0-9]\+\).*/\1/p' <<<"$s_json" | head -n 1)
        if [[ $t_val =~ ^[0-9]+$ ]]; then
          drive_temp=$t_val
          if [ -z "$smart_max_temp" ] || [ "$t_val" -gt "$smart_max_temp" ]; then
            smart_max_temp=$t_val
          fi
        fi
      fi
    fi
    placeholder "$serial" && serial=''
    storage_total_bytes=$((storage_total_bytes + size_bytes))
    storage_drive_count=$((storage_drive_count + 1))
    add_item "$(obj kind drive vendor "$vendor" model "$model" serial "$serial" 'sizeBytes#' "$size_bytes" interface "$iface" slot "$(slot_of "$name")" 'removable?' "$([ "$rm_flag" = 1 ] && echo true || echo false)" smartStatus "$drive_smart" 'tempC#' "$drive_temp" 'wearPercent#' "$drive_wear" raw "$(raw name "$name" rotational "$rota")")"
  done
else
  skip drive 'lsblk not found'
fi

# --- GPUs (lspci / sysfs / nvidia-smi) -------------------------------------------------------
nvidia_bin=''
if have nvidia-smi; then nvidia_bin='nvidia-smi'
elif [ -x /usr/lib/wsl/lib/nvidia-smi ]; then nvidia_bin='/usr/lib/wsl/lib/nvidia-smi'
fi
if [ -n "$nvidia_bin" ]; then
  while IFS=',' read -r g_name g_uuid g_mem_mib g_bus; do
    g_name=$(trim "$g_name")
    [ -n "$g_name" ] || continue
    g_uuid=$(trim "$g_uuid")
    g_mem_mib=$(trim "$g_mem_mib")
    g_mem_mib=${g_mem_mib%% *}
    g_bus=$(trim "$g_bus")
    vram_b=''
    [[ $g_mem_mib =~ ^[0-9]+$ ]] && vram_b=$((g_mem_mib * 1048576))
    add_item "$(obj kind gpu vendor 'NVIDIA' model "$g_name" serial "$g_uuid" 'vramBytes#' "$vram_b" bus 'pci' slot "$g_bus")"
  done < <(LC_ALL=C "$nvidia_bin" --query-gpu=name,uuid,memory.total,pci.bus_id --format=csv,noheader,nounits 2>/dev/null || true)
elif have lspci; then
  while IFS= read -r gline; do
    [ -n "$gline" ] || continue
    if [[ $gline =~ ^([^[:space:]]+)[[:space:]]+\"(VGA compatible controller|3D controller|Display controller)\"[[:space:]]+\"([^\"]*)\"[[:space:]]+\"([^\"]*)\" ]]; then
      g_slot=${BASH_REMATCH[1]}
      g_vendor=${BASH_REMATCH[3]}
      g_model=${BASH_REMATCH[4]}
      case "${g_vendor,,} ${g_model,,}" in
        *bochs* | *cirrus* | *qxl* | *virtio* | *'vmware svga'* | *'microsoft basic'*) continue ;;
      esac
      add_item "$(obj kind gpu vendor "$g_vendor" model "$g_model" bus 'pci' slot "$g_slot")"
    fi
  done < <(LC_ALL=C lspci -mm 2>/dev/null || true)
fi

# --- network adapters ------------------------------------------------------------------------------
for dev in "$R"/sys/class/net/*; do
  [ -e "$dev/device" ] || continue
  ifname=${dev##*/}
  mac=$(rd "/sys/class/net/$ifname/address")
  bus=$(basename "$(readlink -f "$dev/device/subsystem" 2>/dev/null || echo unknown)")
  driver=$(basename "$(readlink -f "$dev/device/driver" 2>/dev/null || echo '')")
  addr=$(basename "$(readlink -f "$dev/device" 2>/dev/null || echo '')")
  vendor='' model='' onboard='' ids=''
  case "$bus" in
    pci)
      ids="$(rd "/sys/class/net/$ifname/device/vendor" | sed 's/^0x//'):$(rd "/sys/class/net/$ifname/device/device" | sed 's/^0x//')"
      if have lspci && [ -z "$R" ]; then
        mm=$(lspci -mm -s "$addr" 2>/dev/null | head -n 1 || true)
        if [[ $mm =~ ^[^\"]*\"[^\"]*\"[[:space:]]+\"([^\"]*)\"[[:space:]]+\"([^\"]*)\" ]]; then
          vendor=${BASH_REMATCH[1]}
          model=${BASH_REMATCH[2]}
        fi
      fi
      [ -n "$model" ] || model="PCI network adapter $ids"
      [[ $addr =~ ^[0-9a-f]{4}:00: ]] && onboard=true
      ;;
    usb)
      usbdev=$(readlink -f "$dev/device/.." 2>/dev/null || true)
      vendor=$(rf "$usbdev/manufacturer")
      model=$(rf "$usbdev/product")
      ids="$(rf "$usbdev/idVendor"):$(rf "$usbdev/idProduct")"
      [ -n "$model" ] || model="USB network adapter $ids"
      onboard=false
      ;;
    virtio*)
      bus='pci'
      model="VirtIO Ethernet${driver:+ ($driver)}"
      onboard=true
      ;;
    *)
      onboard=true
      if [ -d "$dev/wireless" ] || [ -d "$dev/phy80211" ]; then
        model="Onboard Wi-Fi${driver:+ ($driver)}"
      else
        model="Onboard Ethernet${driver:+ ($driver)}"
      fi
      ;;
  esac
  add_item "$(obj kind nic vendor "$(trim "$vendor")" model "$(trim "$model")" serial "$mac" bus "$bus" 'onboard?' "$onboard" raw "$(raw interface "$ifname" driver "$driver" ids "$ids" address "$addr")")"
done

# --- USB devices -------------------------------------------------------------------------------------
for udev in "$R"/sys/bus/usb/devices/*; do
  base=${udev##*/}
  [[ $base =~ ^[0-9]+-[0-9.]+$ ]] || continue
  [ -r "$udev/idVendor" ] || continue
  cls=$(rf "$udev/bDeviceClass")
  [ "$cls" = 09 ] && continue
  storage=0 net=0
  for intf in "$udev"/"$base":*; do
    [ -e "$intf" ] || continue
    [ "$(rf "$intf/bInterfaceClass")" = 08 ] && storage=1
    [ -d "$intf/net" ] && net=1
  done
  [ $storage -eq 0 ] && [ $net -eq 0 ] || continue
  vid=$(rf "$udev/idVendor")
  pid=$(rf "$udev/idProduct")
  vendor=$(rf "$udev/manufacturer")
  model=$(rf "$udev/product")
  if [ -z "$model" ] && have lsusb && [ -z "$R" ]; then
    model=$(lsusb -d "$vid:$pid" 2>/dev/null | head -n 1 | sed 's/^.*ID [0-9a-f]*:[0-9a-f]* *//' || true)
  fi
  [ -n "$model" ] || model="USB device $vid:$pid"
  serial=$(rf "$udev/serial")
  add_item "$(obj kind usb vendor "$(trim "$vendor")" model "$(trim "$model")" serial "$(trim "$serial")" bus usb slot "usb $base" raw "$(raw id "$vid:$pid" class "$cls")")"
done

# --- Pi HATs with an ID EEPROM ----------------------------------------------------------------------
if [ -d "$R/proc/device-tree/hat" ]; then
  hat_vendor=$(rd /proc/device-tree/hat/vendor)
  hat_product=$(rd /proc/device-tree/hat/product)
  if [ -n "$hat_product" ]; then
    add_item "$(obj kind hat vendor "$hat_vendor" model "$hat_product" serial "$(rd /proc/device-tree/hat/uuid)" raw "$(raw product_id "$(rd /proc/device-tree/hat/product_id)" product_ver "$(rd /proc/device-tree/hat/product_ver)")")"
  fi
fi
fi # win_collected -eq 0
fi # macos_collected -eq 0

# --- summaries & output -----------------------------------------------------------------------------
mem_summary_json=''
if [ -n "$mem_total_bytes" ] || [ -n "$swap_total_bytes" ] || [ "$zram_total_bytes" -gt 0 ]; then
  mem_summary_json=$(obj 'totalBytes#' "${mem_total_bytes:-0}" 'swapBytes#' "${swap_total_bytes:-0}" 'zramBytes#' "$zram_total_bytes")
fi
storage_summary_json=$(obj 'totalBytes#' "$storage_total_bytes" 'driveCount#' "$storage_drive_count")
unhealthy_arr="[$(join ', ' "${unhealthy_drives[@]+"${unhealthy_drives[@]}"}")]"
smart_summary_json=$(obj status "$smart_overall" 'maxTempC#' "$smart_max_temp" 'unhealthyDrives@' "$unhealthy_arr")

[ "$os_json" = '{}' ] && os_json=''

emit() {
  printf '{\n'
  printf '  "schema": %s,\n' "$(json_str "$SCHEMA")"
  printf '  "collector": %s,\n' "$(json_str "stocky-collect $VERSION")"
  printf '  "collectedAt": %s,\n' "$(json_str "$(iso_now)")"
  printf '  "host": %s,\n' "$(obj hostname "$hostname" machineIdHash "$mid" platform "$platform" 'virtual?' "$virtual_bool" virtualType "$virtual_type" model "$host_model" 'os@' "$os_json" 'uptimeSeconds#' "$uptime_sec" 'cpuSummary@' "$cpu_summary_json" 'memorySummary@' "$mem_summary_json" 'storageSummary@' "$storage_summary_json" 'smartSummary@' "$smart_summary_json")"
  printf '  "items": [\n    %s\n  ],\n' "$(join $',\n    ' "${items[@]+"${items[@]}"}")"
  printf '  "skipped": [%s],\n' "$(join ', ' "${skipped[@]+"${skipped[@]}"}")"
  printf '  "warnings": [%s]\n' "$(join ', ' "${warnings[@]+"${warnings[@]}"}")"
  printf '}\n'
}

count=0
for x in "${items[@]+"${items[@]}"}"; do [ -n "$x" ] && count=$((count + 1)); done

if [ -n "$out" ]; then
  # Write through a mktemp-created file next to the target instead of a
  # predictable $out.tmp.$$ path, then atomically move it into place.
  # mktemp creates 0600 and mv preserves that, so restore the mode the
  # caller's umask asks for (022 -> 644, 077 -> 600); the snapshot is
  # never world-readable unless the caller's umask says so.
  out_dir=.
  case $out in */*) out_dir=${out%/*} ;; esac
  tmp=$(mktemp "$out_dir/.stocky-collect.tmp.XXXXXX") || die "mktemp failed next to $out" 1
  if emit >"$tmp"; then
    mv -f "$tmp" "$out"
    chmod "$(printf '%o' $((8#666 & ~8#"$(umask)")))" "$out"
    info "wrote $count items to $out (log: $LOG)"
  else
    rm -f "$tmp"
    die "failed writing snapshot to $out" 1
  fi
fi

if [ -n "$push_url" ]; then
  tok="${STOCKY_TOKEN:-}"
  if [ -n "$token_file" ]; then
    [ -r "$token_file" ] || die "cannot read token file: $token_file" 1
    tok=$(tr -d '\r\n[:space:]' <"$token_file")
  fi
  [ -n "$tok" ] || die "--push requires --token-file FILE or STOCKY_TOKEN environment variable" 2
  have curl || die "--push requires curl" 1
  payload_file=$(mktemp)
  resp_file=$(mktemp)
  trap 'rm -f "$payload_file" "$resp_file"' EXIT
  emit >"$payload_file"
  ingest_endpoint="$push_url/api/stocky/ingest"
  http_code=000
  for attempt in 1 2 3; do
    # Pass Authorization header via stdin (-H @-) so the bearer token never appears in ps
    http_code=$(printf 'Authorization: Bearer %s\n' "$tok" | curl -sS -o "$resp_file" -w '%{http_code}' --connect-timeout 10 --max-time 30 -X POST "$ingest_endpoint" -H 'Content-Type: application/json' -H @- --data-binary "@$payload_file" 2>>"$LOG" || echo 000)
    case "$http_code" in
      200 | 201)
        info "pushed $count items to $ingest_endpoint (HTTP $http_code)"
        log "push ok: HTTP $http_code"
        break
        ;;
      400 | 401 | 403 | 404 | 413 | 429)
        die "push failed (HTTP $http_code): $(head -c 200 "$resp_file")" 1
        ;;
      *)
        warn "push attempt $attempt failed (HTTP $http_code); retrying..."
        [ "$attempt" -lt 3 ] && sleep 2
        ;;
    esac
  done
  case "$http_code" in
    200 | 201) ;;
    *) die "push to $ingest_endpoint failed after 3 attempts (HTTP $http_code)" 1 ;;
  esac
elif [ -z "$out" ]; then
  emit
  info "$count items (log: $LOG)"
fi
log "done: $count items, ${#skipped[@]} skipped, ${#warnings[@]} warnings"
