FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends socat \
 && rm -rf /var/lib/apt/lists/*
COPY chall run.sh /app/
RUN chmod 755 /app/chall /app/run.sh \
 && ln -s /tmp/flag /flag
USER 10001:10001
ENV PORT=1337
EXPOSE 1337
CMD ["sh", "-c", "printf '%s' \"$FLAG\" > /tmp/flag; exec socat TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/app/run.sh"]
