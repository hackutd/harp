FROM node:22.23.1-alpine
WORKDIR /app/client/web

COPY client/web/package.json client/web/package-lock.json ./
RUN npm ci

COPY version.txt /app/version.txt

EXPOSE 3000
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
