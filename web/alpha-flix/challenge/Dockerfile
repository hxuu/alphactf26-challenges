FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    ALPHAFLIX_INSTANCE_DIR=/tmp/alphaflix

WORKDIR /srv

COPY requirements.txt /srv/requirements.txt
RUN pip install --no-cache-dir -r /srv/requirements.txt

COPY app.py db.py media.py /srv/
COPY templates /srv/templates
COPY static /srv/static
COPY assets /srv/assets

RUN mkdir -p /tmp/alphaflix && chmod 0777 /tmp/alphaflix

USER 10001:10001

# One worker keeps the in-process rate limiter and the session key consistent;
# threads keep the dev-sized app responsive under a room full of players.
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT} --workers 1 --threads 8 --timeout 60 --access-logfile - --error-logfile - app:app"]
