FROM node:20-slim

RUN apt-get update && apt-get install -y ffmpeg espeak-ng fonts-noto-core && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .

RUN mkdir -p uploads output
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.js"]
