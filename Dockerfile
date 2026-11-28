FROM golang:1.25 AS dicescript
WORKDIR /src
COPY apps/server/native/dicescript/go.mod apps/server/native/dicescript/go.sum ./
RUN go mod download
COPY apps/server/native/dicescript/main.go ./
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /runner .

FROM oven/bun:1.3.14 AS build
ARG COGM_COMMIT=unknown
ARG COGM_BUILD_TIME=
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/client/package.json apps/client/package.json
COPY apps/server/package.json apps/server/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/theme-sdk/package.json packages/theme-sdk/package.json
COPY packages/theme-cli/package.json packages/theme-cli/package.json
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build:client && bun run typecheck

FROM oven/bun:1.3.14-slim AS runtime
ARG COGM_COMMIT=unknown
ARG COGM_BUILD_TIME=
WORKDIR /app
ENV NODE_ENV=production COGM_CONFIG=/app/config/cogm.docker.toml COGM_COMMIT=${COGM_COMMIT} COGM_BUILD_TIME=${COGM_BUILD_TIME}
COPY --from=build /app/package.json /app/bun.lock ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/server ./apps/server
COPY --from=dicescript /runner ./apps/server/native/dicescript/runner
COPY --from=build /app/apps/client/dist ./apps/client/dist
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/config ./config
RUN mkdir -p /app/data && chown -R bun:bun /app
USER bun
VOLUME ["/app/data"]
EXPOSE 15632
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:15632/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["bun", "run", "--cwd", "apps/server", "start"]
