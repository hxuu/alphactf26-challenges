FROM php:8.2-cli

WORKDIR /srv

COPY public/ /srv/public/
COPY flagd.php /srv/flagd.php
COPY start.sh /srv/start.sh
RUN chmod 0555 /srv/start.sh

USER 10001:10001
ENV PORT=8080

CMD ["/srv/start.sh"]
