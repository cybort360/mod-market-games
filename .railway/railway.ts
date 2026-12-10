import { defineRailway, postgres, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const Postgres = postgres("Postgres", { region: "iad" });
  Postgres.networking = { privateNetworkEndpoint: "postgres" };
  const postgresVolume = volume("postgres-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "iad", sizeMB: 500 });
  const mod = service("mod", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    start: "node src/server/main.ts",
    preDeploy: "node scripts/migrate.ts",
    healthcheck: "/api/health/ready",
    healthcheckTimeout: 60,
    replicas: { "iad": 1 },
  });

  return project("mod-market-games", {
    variables: { managed: false },
    resources: [Postgres, mod, postgresVolume],
  });
});
