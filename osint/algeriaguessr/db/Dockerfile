FROM postgres:16-alpine

RUN addgroup -g 10001 -S app \
    && adduser -u 10001 -S -G app app \
    && mkdir -p /var/lib/postgresql/data /var/run/postgresql \
    && chown -R app:app /var/lib/postgresql /var/run/postgresql

ENV PGDATA=/var/lib/postgresql/data/pgdata
USER 10001:10001
