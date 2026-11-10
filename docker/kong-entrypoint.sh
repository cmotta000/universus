#!/bin/sh
set -eu
# Render only these two placeholders. Never evaluate config text as shell code.
umask 077
perl -pe 's/\$\{(ANON_KEY|SERVICE_ROLE_KEY)\}/$ENV{$1}/ge' /config/kong.yml > /tmp/kong.yml
exec /docker-entrypoint.sh kong docker-start
