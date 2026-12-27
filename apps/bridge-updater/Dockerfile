# PopDAM bridge updater (#2039): the only PopDAM container with the Docker socket.
# It runs no package but Node itself, and needs no network: Docker does the pulling.
#
# Every image below is named by its content (sha256), so a changed download stops the build.
# The Docker client and Compose are the versions the bridge has used so far.
FROM docker:27.4.1-cli@sha256:af0bcc63244e5110ac6499e4a9160a67101bf61abda35c2503ffc40038e8ee0a AS docker-cli
FROM docker/compose-bin:v2.32.4@sha256:2f9a25e681af058b800a39f7f6bc847d7933f06bbc1acd93479d2a2a40d0fa7a AS compose

FROM node:26.13.1-bookworm-slim@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=compose /docker-compose /usr/local/lib/docker/cli-plugins/docker-compose
RUN docker --version && docker compose version
WORKDIR /app
COPY package.json ./
COPY src/index.ts src/updater.ts ./src/
# Root, because the Docker socket belongs to root. The Compose file drops every other right.
CMD ["node", "src/index.ts"]
