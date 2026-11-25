FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# Inclui devDependencies: nesta etapa o container roda com tsx watch
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
USER node
CMD ["node_modules/.bin/tsx", "watch", "--clear-screen=false", "src/server.ts"]
