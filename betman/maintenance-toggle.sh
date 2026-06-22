#!/bin/sh
# Toggle the maintenance page on/off for the betman web container.
#
# Usage:
#   ./maintenance-toggle.sh on     → show maintenance page
#   ./maintenance-toggle.sh off    → restore normal site

CONTAINER="betman-betman-1"
FLAG_PATH="/usr/share/nginx/html/.maintenance"

case "$1" in
  on)
    docker exec "$CONTAINER" sh -c "touch $FLAG_PATH"
    echo "Maintenance mode ON"
    ;;
  off)
    docker exec "$CONTAINER" sh -c "rm -f $FLAG_PATH"
    echo "Maintenance mode OFF — site restored"
    ;;
  *)
    echo "Usage: $0 on|off"
    exit 1
    ;;
esac
