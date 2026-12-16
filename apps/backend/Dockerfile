FROM node:22-slim

# yt-dlp needs an external JS runtime for full YouTube extraction.
# Deno is enabled by default; Node is also passed explicitly in code as fallback.
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 curl ca-certificates openssl ffmpeg \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp /usr/local/bin/deno \
  && yt-dlp --version \
  && deno --version \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY prisma ./prisma
RUN npx prisma generate

COPY src ./src

EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy && node src/server.js"]
