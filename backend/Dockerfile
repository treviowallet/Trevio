FROM node:24-bookworm-slim

WORKDIR /app

# Prisma needs OpenSSL to select the correct query engine for Debian.
RUN apt-get update \
  && apt-get install --no-install-recommends -y openssl \
  && rm -rf /var/lib/apt/lists/*

# Copy the Prisma schema before npm ci because postinstall generates its client.
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

COPY . .

EXPOSE 3000
CMD ["npm", "run", "dev"]
