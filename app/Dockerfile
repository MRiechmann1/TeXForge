FROM node:22-bookworm AS base

RUN apt-get update && apt-get install -y --no-install-recommends \
  git \
  unzip \
  perl \
  latexmk \
  biber \
  texlive-latex-base \
  texlive-latex-recommended \
  texlive-latex-extra \
  texlive-fonts-recommended \
  texlive-bibtex-extra \
  texlive-extra-utils \
  texlive-xetex \
  texlive-luatex \
  texlive-lang-german \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
COPY scripts ./scripts
RUN npm ci

COPY . .

FROM base AS dev

ENV HOSTNAME=0.0.0.0
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "run", "dev"]

FROM base AS build

RUN npm run build

FROM node:22-bookworm-slim AS prod

RUN apt-get update && apt-get install -y --no-install-recommends \
  ca-certificates \
  git \
  unzip \
  perl \
  latexmk \
  biber \
  texlive-latex-base \
  texlive-latex-recommended \
  texlive-latex-extra \
  texlive-fonts-recommended \
  texlive-bibtex-extra \
  texlive-extra-utils \
  texlive-xetex \
  texlive-luatex \
  texlive-lang-german \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV WORKSPACE_DIR=/workspace
ENV HOME=/workspace/.texforge/home

RUN mkdir -p /workspace /workspace/.texforge/home && chown -R node:node /app /workspace

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
