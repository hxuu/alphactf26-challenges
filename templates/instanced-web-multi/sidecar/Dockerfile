FROM python:3.12-alpine
WORKDIR /app
COPY index.html .
USER 10001:10001
ENV PORT=8081
CMD ["sh", "-c", "exec python -m http.server \"$PORT\" --bind 0.0.0.0"]
