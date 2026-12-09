FROM alpine:3.22

RUN apk add --no-cache socat

WORKDIR /app

COPY run.sh /app/run.sh
RUN chmod 755 /app/run.sh

USER 10001:10001

EXPOSE 1337

CMD ["socat", "TCP-LISTEN:1337,reuseaddr,fork", "EXEC:/app/run.sh"]
