FROM node:24-alpine
WORKDIR /app
COPY app/package.json app/package-lock.json ./app/
RUN cd app && npm ci --omit=dev && npm cache clean --force
COPY app ./app
COPY flagsvc ./flagsvc
COPY start.sh ./start.sh
USER 10001:10001
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["sh", "/app/start.sh"]
