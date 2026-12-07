FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=development

# Install only production dependencies (cached unless package files change)
COPY package.json package-lock.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY . .

USER node
EXPOSE 4000
CMD ["node", "server.js"]
