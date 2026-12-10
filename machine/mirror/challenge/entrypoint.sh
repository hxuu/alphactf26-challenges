#!/bin/sh
# Per-instance setup: flag, Jenkins credentials, SSH credentials and services.
set -eu

umask 077
default_flag='Alphactf{local_test_flag}'
printf '%s\n' "${FLAG:-$default_flag}" > /root/flag.txt
chown root:root /root/flag.txt
chmod 400 /root/flag.txt

jenkins_user=${JENKINS_USER:-release-admin}
# random per instance unless set, so one team's leaked password does not open other instances
jenkins_password=${JENKINS_PASSWORD:-$(head -c 15 /dev/urandom | base64 | tr -d '/+=')}
cat > /etc/jenkins/bootstrap.env <<EOF
JENKINS_HOST=jenkins.alphactf.local
JENKINS_USER=$jenkins_user
JENKINS_PASS=$jenkins_password
EOF
chown root:builder /etc/jenkins/bootstrap.env
chmod 640 /etc/jenkins/bootstrap.env

# builder logs in with BUILDER_PASSWORD and/or the key in BUILDER_PUBKEY
if [ -n "${BUILDER_PUBKEY:-}" ]; then
	printf '%s\n' "$BUILDER_PUBKEY" > /etc/ssh/authorized_keys/builder
	chmod 644 /etc/ssh/authorized_keys/builder
fi
if [ -n "${BUILDER_PASSWORD:-}" ]; then
	printf 'builder:%s\n' "$BUILDER_PASSWORD" | chpasswd >/dev/null
	echo 'PasswordAuthentication yes' >> /etc/ssh/sshd_config.d/mirror.conf
else
	# unlock for key-only login ("!" would make sshd refuse the account)
	sed -i 's/^builder:!/builder:*/' /etc/shadow
	echo 'PasswordAuthentication no' >> /etc/ssh/sshd_config.d/mirror.conf
fi

ssh-keygen -A >/dev/null

# Secrets are written to their files above; no service may inherit them (Jenkins runs as
# builder, so its environment is readable through the Script Console and /proc).
unset FLAG BUILDER_PASSWORD BUILDER_PUBKEY JENKINS_USER JENKINS_PASSWORD

# The SNMP extension intentionally exposes Jenkins configuration to the monitoring
# community. Jenkins and the web proxy are unprivileged.
/usr/sbin/snmpd -f -Lo &
(
    cd /home/builder
    exec su-exec builder:builder env JENKINS_HOME=/var/lib/jenkins \
        /opt/java/openjdk/bin/java -Xms64m -Xmx256m -Djenkins.install.runSetupWizard=false \
        -Djenkins.model.Jenkins.slaveAgentPort=-1 -Djenkins.model.Jenkins.slaveAgentPortEnforced=true \
        -jar /usr/share/jenkins/jenkins.war --httpListenAddress=127.0.0.1 --httpPort=8081
) &
su-exec nobody:nobody /usr/sbin/nginx -c /etc/nginx/nginx.conf -g 'daemon off;' &

exec /usr/sbin/sshd -D -e
