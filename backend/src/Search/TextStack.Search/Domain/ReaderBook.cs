namespace TextStack.Search.Domain;

/// <summary>
/// A book that other readers have (#1876): one title key, the title of one of their copies, how many readers show it
/// (discoverable readers, friends or not), and how many of them are friends.
/// </summary>
public sealed record ReaderBook(string Title, string? Author, int Readers, int Friends);
