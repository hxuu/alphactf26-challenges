FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-server python3 python3-pwntools \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 10001 ctf \
 && useradd -u 10001 -g 10001 -m -s /bin/bash ctf \
 && usermod -p '*' ctf \
 && groupadd -g 10002 flaguser \
 && useradd -u 10002 -g 10002 -m -d /home/flaguser -s /usr/sbin/nologin flaguser \
 && mkdir -p /home/ctf/.ssh /run/sshd \
 && chmod 700 /home/ctf/.ssh
COPY chall sshd_config /app/
COPY authorized_keys /home/ctf/.ssh/authorized_keys
RUN chown 10002:10002 /app/chall \
 && chmod 4755 /app/chall \
 && chmod 600 /home/ctf/.ssh/authorized_keys \
 && chown -R 10001:10001 /home/ctf \
 && chmod 700 /home/flaguser \
 && ln -s /home/flaguser/flag /flag
ENV PORT=1337
EXPOSE 1337
CMD ["sh", "-c", "set -e; printf '%s' \"$FLAG\" > /home/flaguser/flag && chown 10002:10002 /home/flaguser/flag && chmod 400 /home/flaguser/flag; [ -f /tmp/hostkey ] || ssh-keygen -t ed25519 -N '' -f /tmp/hostkey; exec /usr/sbin/sshd -D -e -f /app/sshd_config -o Port=$PORT"]
