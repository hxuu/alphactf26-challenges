FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends socat python3 python3-pwntools \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 10001 ctf \
 && useradd -u 10001 -g 10001 -m -s /bin/bash ctf \
 && groupadd -g 10002 flaguser \
 && useradd -u 10002 -g 10002 -m -d /home/flaguser -s /usr/sbin/nologin flaguser
COPY chall shell.sh /app/
COPY flag.txt /flag
RUN chown 10002:10002 /app/chall \
 && chmod 4755 /app/chall \
 && chmod 755 /app/shell.sh \
 && chown 10002:10002 /flag \
 && chmod 400 /flag \
 && chmod 700 /home/flaguser
ENV PORT=1337
EXPOSE 1337
CMD ["sh", "-c", "exec socat TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/app/shell.sh"]
