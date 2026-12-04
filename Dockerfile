# 배포 사이트(site/) 실행 이미지. 사이트가 앱의 단축키 정의(app/Resources/shortcuts.js)를 같이 읽어서 저장소 루트에서 빌드해요.
FROM node:24-alpine
WORKDIR /srv
COPY app/Resources/shortcuts.js app/Resources/shortcuts.js
COPY site/ site/
WORKDIR /srv/site
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
EXPOSE 8080
CMD ["node", "server.mjs"]
