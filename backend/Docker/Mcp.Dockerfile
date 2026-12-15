# TextStack MCP server — remote HTTP (streamable) transport (AI-049, Phase 8).
# Mirrors Api.Dockerfile (alpine sdk build → alpine aspnet runtime). The project
# is a thin, stateless MCP↔HTTP bridge: it references the MCP SDK packages, the
# dependency-free Contracts project (tool descriptions) and Observability (the
# shared Sentry setup — Sentry and nothing else), never Application /
# Infrastructure / Domain.
FROM mcr.microsoft.com/dotnet/sdk:11.0-alpine@sha256:92a0af16d2c12d44bcbac29e985153764654e7242a42f3627cb5e03aa0a71a73 AS build
WORKDIR /src

COPY Directory.Build.props Directory.Packages.props ./
COPY backend/src/Ai/TextStack.Ai.Mcp/TextStack.Ai.Mcp.csproj backend/src/Ai/TextStack.Ai.Mcp/
COPY backend/src/Contracts/Contracts.csproj backend/src/Contracts/
COPY backend/src/Observability/TextStack.Observability/TextStack.Observability.csproj backend/src/Observability/TextStack.Observability/
RUN dotnet restore backend/src/Ai/TextStack.Ai.Mcp/TextStack.Ai.Mcp.csproj

COPY backend/src/Ai/TextStack.Ai.Mcp/ backend/src/Ai/TextStack.Ai.Mcp/
COPY backend/src/Contracts/ backend/src/Contracts/
COPY backend/src/Observability/TextStack.Observability/ backend/src/Observability/TextStack.Observability/
RUN dotnet publish backend/src/Ai/TextStack.Ai.Mcp/TextStack.Ai.Mcp.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:11.0-alpine@sha256:2ed709f1f77e0d3fd033bbf28d8b183ad636e0fe7aae11eb6a58c78b5d5ea11c AS runtime
RUN deluser app 2>/dev/null; delgroup app 2>/dev/null; \
    addgroup -g 1000 app && adduser -D -u 1000 -G app app
WORKDIR /app
COPY --from=build /app/publish .
# Sentry release (see Api.Dockerfile). Declared after the publish copy so a new SHA
# invalidates only this trivial layer.
ARG GIT_SHA=""
ENV SENTRY_RELEASE=$GIT_SHA
USER app
# Remote, multi-user transport: each connection carries its own Bearer; the
# container binds all interfaces on 8090 (compose maps it to 127.0.0.1 only,
# nginx fronts /mcp). MCP_TRANSPORT=http is supplied by compose.
ENV ASPNETCORE_URLS=http://+:8090
EXPOSE 8090
ENTRYPOINT ["dotnet", "TextStack.Ai.Mcp.dll"]
