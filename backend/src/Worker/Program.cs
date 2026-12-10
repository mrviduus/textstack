using Application;
using Infrastructure.Persistence;
using Infrastructure.Services;
using Infrastructure.Telemetry;
using TextStack.Observability;
using TextStack.Search;
using Worker.Services;

var builder = Host.CreateApplicationBuilder(args);

// OpenTelemetry
builder.Services.AddTextStackTelemetry(builder.Configuration, "textstack-worker");
builder.Logging.AddTelemetryLogging(builder.Configuration, "textstack-worker");

// Sentry (no-op without SENTRY_DSN). Additive: the OTLP logging provider above is untouched.
builder.Logging.AddTextStackSentry(builder.Configuration, builder.Environment.EnvironmentName, "worker");

// Database
builder.Services.AddTextStackDataAccess(builder.Configuration.AppConnectionString());

builder.Services.AddTextStackFileStores(builder.Configuration);

// Application services
builder.Services.AddApplication();
builder.Services.AddIdentityPorts();

// HTTP client factory
builder.Services.AddHttpClient();

// The search module (#1877): Open Library, for the descriptions of books that have none.
builder.Services.AddTextStackSearch();

builder.Services.AddWorkerLoops(builder.Configuration);

var host = builder.Build();
host.Run();
