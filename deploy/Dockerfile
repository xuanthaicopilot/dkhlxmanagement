FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/DKHLX.Web/DKHLX.Web.csproj src/DKHLX.Web/
RUN dotnet restore src/DKHLX.Web/DKHLX.Web.csproj
COPY src/DKHLX.Web/ src/DKHLX.Web/
RUN dotnet publish src/DKHLX.Web/DKHLX.Web.csproj -c Release --no-restore -o /out
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out/ .
RUN mkdir -p /data /backups && chown -R app:app /data /backups
USER app
ENV ASPNETCORE_URLS=http://+:8080 DataDir=/data ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
ENTRYPOINT ["dotnet","DKHLX.Web.dll"]
