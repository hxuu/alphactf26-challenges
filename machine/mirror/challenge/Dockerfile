FROM jenkins/jenkins:2.580.3-lts-jdk21 AS jenkins

FROM eclipse-temurin:21-jre-alpine-3.24

RUN apk upgrade --no-cache \
 && apk add --no-cache python3 py3-cryptography libarchive-tools xz openssh sudo \
        file tar nano net-snmp su-exec nginx \
 && addgroup -g 1000 builder \
 && adduser -D -u 1000 -G builder -s /bin/sh -g "CI build agent" builder \
 && sed -i "s/^builder:x:1000:builder$/builder:x:1000:/" /etc/group

COPY mirror/mirror.py /usr/lib/mirror/mirror.py
COPY trusted.pub /etc/mirror/trusted.pub
COPY repo/ /srv/mirror/repo/
COPY docs/FORMAT.md /usr/share/doc/mirror/FORMAT.md
COPY sudoers.d/mirror /etc/sudoers.d/mirror
COPY --from=jenkins /usr/share/jenkins/jenkins.war /usr/share/jenkins/jenkins.war
COPY jenkins/init.groovy /usr/local/share/jenkins/init.groovy
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY snmp/snmp.conf /etc/snmp/snmp.conf
COPY snmp/snmpd.conf /etc/snmp/snmpd.conf
COPY www/ /var/www/html/
COPY entrypoint.sh /usr/local/sbin/entrypoint.sh

RUN chown -R root:root /usr/lib/mirror /etc/mirror /srv/mirror /usr/share/doc/mirror \
        /etc/sudoers.d/mirror /usr/local/sbin/entrypoint.sh \
 && chmod 755 /usr/lib/mirror /etc/mirror /srv/mirror /srv/mirror/repo /usr/lib/mirror/mirror.py \
        /usr/local/sbin/entrypoint.sh \
 && chmod 644 /etc/mirror/trusted.pub /srv/mirror/repo/* /usr/share/doc/mirror/FORMAT.md \
        /etc/nginx/nginx.conf /etc/snmp/snmp.conf /etc/snmp/snmpd.conf \
        /usr/share/jenkins/jenkins.war /usr/local/share/jenkins/init.groovy \
        /var/www/html/index.html \
 && chmod 440 /etc/sudoers.d/mirror \
 && ln -s /usr/lib/mirror/mirror.py /usr/bin/mirror \
 && install -d -o root -g root -m 755 /var/cache/mirror /var/lib/mirror \
 && install -d -o root -g builder -m 2775 /var/cache/mirror/pkg \
 && install -d -o root -g root -m 700 /var/lib/mirror/staging \
 && install -d -o root -g builder -m 750 /etc/jenkins \
 && install -d -o builder -g builder -m 700 /var/lib/jenkins /var/lib/jenkins/init.groovy.d \
 && install -o builder -g builder -m 600 /usr/local/share/jenkins/init.groovy \
        /var/lib/jenkins/init.groovy.d/alpha-bootstrap.groovy \
 && install -d -o root -g root -m 755 /run/net-snmp \
 && chown root:root /var/lib/net-snmp \
 && chmod 755 /var/lib/net-snmp \
 && printf '\nAlphaCorp internal build agent\nDeploy packages with: sudo mirror install <pkg>\n\n' > /etc/motd \
 && install -d -o root -g root -m 755 /etc/ssh/authorized_keys \
 && printf '%s\n' 'PermitRootLogin no' 'AllowUsers builder' \
        'AuthorizedKeysFile /etc/ssh/authorized_keys/%u' 'X11Forwarding no' \
        'AllowTcpForwarding no' 'AllowAgentForwarding no' 'PermitTunnel no' \
        > /etc/ssh/sshd_config.d/mirror.conf \
 && visudo -c

EXPOSE 22 80 8080 161/udp
ENTRYPOINT ["/usr/local/sbin/entrypoint.sh"]
