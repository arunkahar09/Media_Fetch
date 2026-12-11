FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 curl ca-certificates openssl ffmpeg \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY prisma ./prisma
RUN npx prisma generate

COPY src ./src

EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy && node src/server.js"]
