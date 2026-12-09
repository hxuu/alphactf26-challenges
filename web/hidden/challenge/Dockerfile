FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py .
COPY templates ./templates
COPY nginx.conf /etc/nginx/nginx.conf
COPY start.sh /start.sh

RUN chmod 0755 /start.sh && mkdir -p /app/notes

ENV PYTHONDONTWRITEBYTECODE=1

USER 10001:10001

EXPOSE 8080

CMD ["/start.sh"]
