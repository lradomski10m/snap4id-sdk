# Self-hosted purchase verifier for Cloud Run (or any container host). Build from this folder; package.json lists
# @snap4id-sdk/purchase-verifier (the SDK) and firebase-admin, installed from npm.
FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.mjs ./
# Partner configuration and unlock keys are mounted at runtime (a secret volume), never baked into the image.
ENV PURCHASE_VERIFIER_PARTNERS_DIR=/secrets/partners PORT=8080
USER node
CMD ["node", "server.mjs"]
