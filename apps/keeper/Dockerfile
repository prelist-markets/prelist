# Build from the repository root: docker build -f apps/keeper/Dockerfile .
FROM node:24-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@11.5.0
COPY . .
RUN pnpm install --frozen-lockfile --filter @prelist/keeper... \
 && pnpm --filter @prelist/keeper build

# The bundle has no runtime dependencies, so the final image is node plus one file.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/keeper/dist ./dist
USER node
CMD ["node", "--enable-source-maps", "--max-old-space-size=200", "dist/main.mjs"]
