FROM node:22-bookworm AS base

RUN apt-get update && apt-get install -y \
  git unzip latexmk texlive-latex-base texlive-latex-extra texlive-fonts-recommended biber \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

FROM base AS dev

EXPOSE 3000
CMD ["npm", "run", "dev"]

FROM base AS build

RUN npm run build

FROM node:22-bookworm AS prod

RUN apt-get update && apt-get install -y \
  git latexmk texlive-latex-base texlive-latex-extra texlive-fonts-recommended biber \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/package*.json ./
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/next.config.ts ./next.config.ts

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["npm", "run", "start"]
