#!/bin/sh
# 24/7 365-day recorder — records each RTMP stream into hourly segments.
# Auto-restarts ffmpeg if it dies OR if it gets stuck (speed < 0.8x).

RTMP_HOST="172.50.200.200"
OUT_DIR="/recordings"
SEGMENT_SECONDS=600        # 1 hour segments
KEEP_DAYS=3                # auto-delete recordings older than 30 days
STALL_SPEED="0.80"          # restart ffmpeg if speed drops below this
CHECK_INTERVAL=60           # check for stalls every 60 seconds

STREAMS="bac01 bac02 bac03 bac05 bac06 bac07 bac08 bac09 dt01 nn01 sd01 sb01 3k01 rol301 mj01"

mkdir -p "$OUT_DIR"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$OUT_DIR/$2.log"; }

# Trap SIGTERM/SIGINT for clean shutdown
trap 'echo "$(date) - Shutting down recorder"; kill 0; exit 0' TERM INT

# ── Per-stream recorder loop ──────────────────────────────────────────────────
record_stream() {
    key="$1"
    mkdir -p "$OUT_DIR/$key"
    while true; do
        log "START ffmpeg" "$key"
        ffmpeg -y \
            -rtmp_live live \
            -i "rtmp://$RTMP_HOST/live/$key" \
            -c copy \
            -f segment \
            -segment_time $SEGMENT_SECONDS \
            -segment_format mp4 \
            -segment_format_options movflags=+frag_keyframe+empty_moov+default_base_moof \
            -segment_atclocktime 1 \
            -reset_timestamps 1 \
            -strftime 1 \
            "$OUT_DIR/$key/%Y-%m-%d_%H-%M-%S.mp4" \
            2>> "$OUT_DIR/$key.log"

        EXIT_CODE=$?
        log "EXIT code=$EXIT_CODE — retrying in 5s" "$key"
        sleep 5
    done
}

# ── Watchdog: kills stalled ffmpeg so the loop restarts it ───────────────────
watchdog() {
    while true; do
        sleep $CHECK_INTERVAL
        for key in $STREAMS; do
            # Get the PID of ffmpeg for this stream
            PID=$(pgrep -f "live/$key" 2>/dev/null | head -1)
            [ -z "$PID" ] && continue

            # Read last speed= value from log
            SPEED=$(grep -o 'speed=[0-9.]*x' "$OUT_DIR/$key.log" 2>/dev/null | tail -1 | grep -o '[0-9.]*')
            [ -z "$SPEED" ] && continue

            # Compare using awk (sh has no float math)
            STALLED=$(awk -v s="$SPEED" -v t="$STALL_SPEED" 'BEGIN{print (s+0 < t+0) ? "yes" : "no"}')
            if [ "$STALLED" = "yes" ]; then
                log "WATCHDOG: speed=${SPEED}x < ${STALL_SPEED}x — killing PID $PID" "$key"
                kill "$PID" 2>/dev/null
            fi
        done

        # Auto-delete old recordings to prevent disk full
        find "$OUT_DIR" -name "*.mp4" -mtime +$KEEP_DAYS -delete 2>/dev/null
    done
}

# Start all stream recorders
for key in $STREAMS; do
    record_stream "$key" &
done

# Start watchdog
watchdog &

wait
