FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends gcc libc6-dev python3 socat \
 && rm -rf /var/lib/apt/lists/*
COPY randomizer.py chall.s run.sh /app/
RUN chmod 755 /app/run.sh
ENV PORT=1337
EXPOSE 1337
CMD ["sh", "-c", "exec socat TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/app/run.sh"]
