FROM php:8.3-cli-alpine

WORKDIR /app

COPY custom_php.ini /usr/local/etc/php/conf.d/custom.ini
COPY index.php .
COPY pages ./pages
COPY entrypoint.sh /entrypoint.sh

RUN chmod 0755 /entrypoint.sh

USER 10001:10001

EXPOSE 8081

ENTRYPOINT ["/entrypoint.sh"]
