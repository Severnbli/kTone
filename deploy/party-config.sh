#!/bin/sh
set -eu

# Only the literal true enables live rooms. Never copy arbitrary environment
# values into the public endpoint.
live=false
if [ "${VITE_PARTY_LIVE:-false}" = true ]; then
  live=true
fi
printf '%s\n' "$live" > /usr/share/nginx/html/party-config.json
