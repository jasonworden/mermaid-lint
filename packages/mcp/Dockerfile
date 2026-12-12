# The mermaid-lint MCP server as a container, for registries that start a
# server from a Dockerfile (Glama, the Docker MCP Catalog). It installs the
# published @mermaid-lint/mcp from npm rather than building this checkout, so
# the image runs exactly what `npx -y @mermaid-lint/mcp` runs. Pass a version
# to pin one: docker build --build-arg VERSION=0.74.3 packages/mcp
FROM node:22-slim

ARG VERSION=latest
RUN npm install --global --omit=dev "@mermaid-lint/mcp@${VERSION}" \
  && npm cache clean --force

USER node
WORKDIR /home/node

# The server speaks MCP over stdio; run the container with `-i`.
ENTRYPOINT ["mermaid-lint-mcp"]
