FROM python:3.12-alpine

WORKDIR /app
COPY server.py .

USER 10001

EXPOSE 27015/udp

CMD ["python", "-u", "server.py"]
