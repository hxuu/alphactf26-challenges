FROM alpine:3.22
RUN apk add --no-cache socat
COPY run.sh /app/run.sh
RUN chmod 755 /app/run.sh
USER 10001:10001
ENV PORT=1337
CMD ["sh", "-c", "exec socat TCP-LISTEN:$PORT,reuseaddr,fork EXEC:/app/run.sh"]
