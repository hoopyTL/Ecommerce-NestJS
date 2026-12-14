#!/usr/bin/env bash
set -euo pipefail

INTERVAL=1
OUTPUT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --interval)
      INTERVAL="${2:-1}"
      shift 2
      ;;
    --output)
      OUTPUT="${2:-}"
      shift 2
      ;;
    *)
      echo "Usage: $0 [--interval <seconds>] [--output <path.csv>]" >&2
      exit 1
      ;;
  esac
done

HEADER="timestamp,node_cpu,node_rss_kb,pg_cpu,pg_mem,redis_mem,pg_active_conns"

emit_line() {
  if [[ -n "$OUTPUT" ]]; then
    echo "$1" >> "$OUTPUT"
  else
    echo "$1"
  fi
}

if [[ -n "$OUTPUT" ]]; then
  mkdir -p "$(dirname "$OUTPUT")"
  echo "$HEADER" > "$OUTPUT"
else
  echo "$HEADER"
fi

RUNNING=1
trap 'RUNNING=0' INT TERM

while [[ "$RUNNING" -eq 1 ]]; do
  TS="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

  NODE_STATS="$(ps -eo pid,pcpu,rss,args | awk '/node .*dist\/src\/main/ && !/awk/ { cpu += $2; rss += $3 } END { printf "%.1f,%d", cpu + 0, rss + 0 }')"
  DOCKER_RAW="$(docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' ecommerce_postgres ecommerce_redis 2>/dev/null || true)"

  PG_CPU="$(echo "$DOCKER_RAW" | awk -F',' '$1=="ecommerce_postgres" { gsub(/%/,"",$2); print $2 }')"
  PG_MEM="$(echo "$DOCKER_RAW" | awk -F',' '$1=="ecommerce_postgres" { split($3,a," / "); print a[1] }')"
  REDIS_MEM="$(echo "$DOCKER_RAW" | awk -F',' '$1=="ecommerce_redis" { split($3,a," / "); print a[1] }')"
  PG_CONNS="$(docker exec ecommerce_postgres psql -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-ecommerce_db}" -tAc "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'active';" 2>/dev/null | tr -d '[:space:]' || echo "0")"

  emit_line "${TS},${NODE_STATS},${PG_CPU:-0},${PG_MEM:-0B},${REDIS_MEM:-0B},${PG_CONNS:-0}"
  sleep "$INTERVAL"
done
