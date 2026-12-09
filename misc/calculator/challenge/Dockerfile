FROM python:3.13-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends socat \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server.py run.sh /app/
RUN chmod 555 /app/server.py /app/run.sh
USER 10001:10001
ENV PORT=1337
EXPOSE 1337
# One fresh server.py per connection, with its own limits (see run.sh).
CMD ["sh", "-c", "exec socat -T60 TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/app/run.sh,stderr"]
