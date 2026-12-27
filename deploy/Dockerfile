FROM node:24-bookworm-slim AS live-deps
WORKDIR /worker
COPY live-worker/package.json live-worker/package-lock.json ./
RUN npm ci --omit=dev
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/DKHLX.Web/DKHLX.Web.csproj src/DKHLX.Web/
RUN dotnet restore src/DKHLX.Web/DKHLX.Web.csproj
COPY src/DKHLX.Web/ src/DKHLX.Web/
COPY Start-Live.cmd ./
COPY connector/Start-Live.ps1 connector/community-live.mjs connector/TikFinity.cmd connector/TikFinity.ps1 connector/tikfinity.mjs connector/HUONG-DAN.txt connector/
COPY docs/sample-live-qa.json docs/
COPY live-worker/ live-worker/
RUN dotnet publish src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-restore -o /out
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS manager-runtime
WORKDIR /app
COPY --from=build /out/ .
COPY --from=live-deps /usr/local/bin/node /usr/local/bin/node
COPY --from=live-deps /worker/node_modules /app/live-worker/node_modules
RUN node --version && cd /app/live-worker && \
    node --input-type=module -e "await import('tiktok-live-connector')"
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-vie tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /data /backups && chown -R app:app /data /backups
USER app
ENV ASPNETCORE_URLS=http://+:8080 DataDir=/data ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
ENTRYPOINT ["dotnet","DKHLX.Web.dll"]

FROM debian:bookworm-slim AS whisper-build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates cmake g++ git make \
    && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp.git /whisper
RUN cmake -S /whisper -B /whisper/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
    -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF \
    && cmake --build /whisper/build --target whisper-cli --parallel 2

FROM manager-runtime AS manager-with-whisper
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY --from=whisper-build /whisper/build/bin/whisper-cli /usr/local/bin/whisper-cli
RUN /usr/local/bin/whisper-cli --help >/dev/null 2>&1 && /usr/bin/ffmpeg -version >/dev/null
USER app
ENV Transcription__FfmpegPath=/usr/bin/ffmpeg Transcription__WhisperPath=/usr/local/bin/whisper-cli

FROM manager-runtime AS manager
