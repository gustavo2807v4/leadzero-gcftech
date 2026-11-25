FROM node:24-alpine
# O motor de migrations do Prisma precisa do openssl
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
# Inclui devDependencies: nesta etapa o container roda com tsx watch
RUN npm ci
COPY prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
RUN npx prisma generate
COPY src ./src
USER node
# Aplica migrations pendentes antes de subir; se falhar, o container não sobe
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node_modules/.bin/tsx watch --clear-screen=false src/server.ts"]
