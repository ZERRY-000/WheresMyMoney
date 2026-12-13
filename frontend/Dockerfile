# Web image: build the SPA, then serve it with nginx, which also proxies /api to the
# api container (see nginx.conf). Built by docker-compose.yml (profile "app").

FROM node:24-alpine AS build
WORKDIR /src
# packages first, so editing code doesn't reinstall them
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# "true" shows the Sign in with Google buttons (the API also needs GOOGLE_CLIENT_ID).
# .env.local isn't copied (.dockerignore), so compose passes it as a build arg.
ARG VITE_GOOGLE_LOGIN=false
ENV VITE_GOOGLE_LOGIN=$VITE_GOOGLE_LOGIN
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80
