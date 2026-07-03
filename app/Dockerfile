FROM node:22-bookworm

RUN apt-get update && apt-get install -y \
  git unzip latexmk texlive-latex-base texlive-latex-extra texlive-fonts-recommended biber \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000
CMD ["npm", "run", "dev"]
