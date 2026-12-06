FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY shared ./shared
COPY frontend/package.json ./frontend/package.json
RUN npm ci --workspace frontend

COPY frontend ./frontend
# The 편집 틀 preview draws with two of the server's font files (see src/studio/pages/EditFrames.jsx).
COPY backend/assets/fonts ./backend/assets/fonts
RUN npm run build --workspace frontend

EXPOSE 8080

WORKDIR /app/frontend

CMD ["npm", "run", "serve"]
