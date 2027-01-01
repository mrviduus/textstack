using System.Reflection;
using System.Text.RegularExpressions;
using NetArchTest.Rules;

namespace TextStack.UnitTests;

/// <summary>The layer rules of the modular monolith (ADR-034), checked on the compiled assemblies.</summary>
public class ArchitectureTests
{
    private static readonly string[] OurRoots = ["Domain", "Application", "Infrastructure", "Api", "Worker", "Contracts"];

    // Every backend assembly of ours in the test output, plus this test assembly.
    private static Assembly[] OurAssemblies() =>
        Directory.GetFiles(AppContext.BaseDirectory, "*.dll")
            .Select(Path.GetFileNameWithoutExtension)
            .Where(n => OurRoots.Contains(n) || n!.StartsWith("TextStack.", StringComparison.Ordinal))
            .Select(n => Assembly.Load(n!))
            .ToArray();

    private static void AssertPasses(NetArchTest.Rules.TestResult result, string rule) =>
        Assert.True(result.IsSuccessful,
            $"{rule}. Offending types:\n  " + string.Join("\n  ", result.FailingTypeNames ?? []));

    [Fact]
    public void Domain_ReferencesOtherProjectsOrDataAccess_HasNoSuchDependency()
    {
        var result = Types.InAssembly(Assembly.Load("Domain"))
            .ShouldNot()
            .HaveDependencyOnAny([.. OurRoots.Where(r => r != "Domain"), "TextStack", "Dapper", "Npgsql"])
            .GetResult();

        AssertPasses(result, "Domain must depend on no other project of ours and on no Dapper/Npgsql");
    }

    [Fact]
    public void Application_ReferencesDapperOrAspNetCore_HasNoSuchDependency()
    {
        var result = Types.InAssembly(Assembly.Load("Application"))
            .ShouldNot()
            .HaveDependencyOnAny("Dapper", "Microsoft.AspNetCore")
            .GetResult();

        AssertPasses(result, "Application must not use Dapper or ASP.NET Core");
    }

    [Fact]
    public void SearchModule_ReferencesOurLayersAspNetCoreOrDataAccess_HasNoSuchDependency()
    {
        // #1874: the search module may become a separate library. The app gives it its adapters through its ports.
        var result = Types.InAssembly(Assembly.Load("TextStack.Search"))
            .ShouldNot()
            .HaveDependencyOnAny([.. OurRoots, "Microsoft.AspNetCore", "Dapper", "Npgsql"])
            .GetResult();

        AssertPasses(result, "The search module must depend on none of our layers, ASP.NET Core, Dapper or Npgsql");
    }

    [Fact]
    public void Infrastructure_ReferencesApiOrWorker_HasNoSuchDependency()
    {
        var result = Types.InAssembly(Assembly.Load("Infrastructure"))
            .ShouldNot()
            .HaveDependencyOnAny("Api", "Worker")
            .GetResult();

        AssertPasses(result, "Infrastructure must not depend on Api or Worker");
    }

    [Fact]
    public void RepositoryPorts_UsedByAnotherFeature_NoneExist()
    {
        var assemblies = OurAssemblies().Where(a => !a.GetName().Name!.EndsWith("Tests", StringComparison.Ordinal)).ToArray();
        var ports = Assembly.Load("Application").GetTypes()
            .Where(t => t.IsInterface && t.Name.StartsWith('I') && t.Name.EndsWith("Repository", StringComparison.Ordinal));

        var offenders = ports
            .SelectMany(port => Types.InAssemblies(assemblies)
                .That().HaveDependencyOn(port.FullName!)
                .And().DoNotResideInNamespace(port.Namespace!)
                .And().DoNotResideInNamespace("Infrastructure")
                .And().DoNotResideInNamespace("Api")
                .And().DoNotResideInNamespace("Worker")
                .GetTypes()
                .Select(user => $"{user.FullName} -> {port.Name}"))
            .ToList();

        Assert.True(offenders.Count == 0,
            "A feature may use only its own repository ports; another feature's goes through that feature's public port (IBookAccess, IChapterLookup, IAccountLookup). Offending uses:\n  " + string.Join("\n  ", offenders));
    }

    [Fact]
    public void TypeNames_StartWithV2Prefix_NoneExist()
    {
        var offenders = Types.InAssemblies(OurAssemblies())
            .That().HaveNameMatching("^V2[A-Z]")
            .GetTypes()
            .Select(t => t.FullName)
            .ToList();

        Assert.True(offenders.Count == 0,
            "No type may be named V2* (the V2 program is over). Offending types:\n  " + string.Join("\n  ", offenders));
    }

    // ADR-039: the schema of each app table (migration 0033).
    private static readonly Dictionary<string, string> SchemaOf = new()
    {
        ["users"] = "identity",
        ["sessions"] = "identity",
        ["books"] = "reading",
        ["book_files"] = "reading",
        ["reading_state"] = "reading",
        ["reading_sessions"] = "reading",
        ["annotations"] = "reading",
        ["vocabulary_words"] = "words",
        ["question_cards"] = "words",
        ["friend_requests"] = "social",
        ["blocks"] = "social",
        ["shared_chapters"] = "assistant",
        ["discussion_checkpoints"] = "assistant",
        ["book_insight"] = "assistant",
        ["llm_traces"] = "ops",
    };

    // ADR-039: the files that join domains on purpose, each with its reason there.
    private static readonly string[] CrossSchemaFiles =
        ["AccountMergeRepository", "FriendRepository", "BookGrantRepository", "LibraryRepository", "UserRepository", "ReaderBookIndex",
         "AdminStatsRepository"]; // the owner's totals read every schema, and write none

    [Fact]
    public void RepositorySql_NamesTablesOfAnotherSchema_OnlyTheAllowListDoes()
    {
        // ADR-034 rule 6: a source-text check (SQL is text in a string constant; IL does not show its tables).
        var tables = string.Join("|", SchemaOf.Keys.OrderByDescending(t => t.Length));
        var qualified = new Regex($@"\b([a-z]+)\.({tables})\b(?![.\w])");
        // A name with no schema: after a keyword (any case), or a second table of a comma join (`, book_files f`).
        var bare = new Regex($@"\b(?:FROM|JOIN|INTO|UPDATE|USING|TABLE)\s+({tables})\b(?![.\w])|,\s*({tables})\s+[a-z]{{1,3}}\b(?![.\w])",
            RegexOptions.IgnoreCase);
        var dir = RepoDirectory("backend/src/Infrastructure/Persistence/Repositories");
        var offenders = new List<string>();
        foreach (var path in Directory.GetFiles(dir, "*.cs"))
        {
            var file = Path.GetFileNameWithoutExtension(path);
            var text = File.ReadAllText(path);
            // Comments are prose ("selected from users"): only code lines are read for bare names.
            var code = string.Join('\n', text.Split('\n').Where(l => !l.TrimStart().StartsWith("//", StringComparison.Ordinal)));
            offenders.AddRange(bare.Matches(code).Select(m => $"{file} -> {m.Groups[1].Value}{m.Groups[2].Value} (no schema)"));
            var names = qualified.Matches(text).Select(m => (Schema: m.Groups[1].Value, Table: m.Groups[2].Value))
                .Where(n => SchemaOf.ContainsValue(n.Schema)).Distinct().ToList();
            offenders.AddRange(qualified.Matches(text).Select(m => (Schema: m.Groups[1].Value, Table: m.Groups[2].Value))
                .Where(n => n.Schema == "public").Distinct().Select(n => $"{file} -> public.{n.Table} (public holds no app table since 0033)"));
            offenders.AddRange(names.Where(n => SchemaOf[n.Table] != n.Schema).Select(n => $"{file} -> {n.Schema}.{n.Table} (wrong schema)"));
            if (names.Select(n => n.Schema).Distinct().Count() > 1 && !CrossSchemaFiles.Any(f => file == f || file.StartsWith(f + ".", StringComparison.Ordinal)))
                offenders.AddRange(names.Select(n => $"{file} -> {n.Schema}.{n.Table}"));
        }

        Assert.True(offenders.Count == 0,
            "A repository file names the tables of one schema only (ADR-039; allow-list in this test). Offending:\n  " + string.Join("\n  ", offenders));
    }

    private static string RepoDirectory(string relative)
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var path = Path.Combine(dir.FullName, relative);
            if (Directory.Exists(path)) return path;
        }
        throw new DirectoryNotFoundException($"{relative} not found above {AppContext.BaseDirectory}");
    }
}
