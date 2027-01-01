// The page /b (a book link, ADR-042) is the preview for a chat. A person goes on to the page of the book.
// A script, not a meta refresh: the robot of Telegram follows a refresh, and shows the preview of the app instead.
location.replace('/en/shared/#' + encodeURIComponent(new URLSearchParams(location.search).get('k') ?? ''))
