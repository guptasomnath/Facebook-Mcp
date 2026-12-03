# ── Build ──────────────────────────────────────────────
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Run ────────────────────────────────────────────────
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
# Uploaded images and videos (mount a volume here to keep them across deploys).
RUN mkdir -p public/uploads && chown -R node:node public
EXPOSE 3000
USER node
# Apply pending migrations, then start the server.
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/index.js"]
