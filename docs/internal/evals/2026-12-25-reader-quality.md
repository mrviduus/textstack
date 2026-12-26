# Reader quality: Translate and Explain, 2026-12-25

How well do Translate and Explain read a book? This evaluation records the results before and after the passage prompt (#2129).

## Method

- 28 texts in `reader_quality.json`: ambiguous words, technical terms, philosophical concepts, idioms (6 of each) and 4 passages.
- The production prompts and models, with the text and the context that the reading screen sends. For passages, "Before" is
  what the screen sent then, the first word. "After" is the whole passage, which the screen sends from the second pull
  request of #2129.
- Translate goes from English to Ukrainian and to Spanish. Explain answers in English. Passages are for Explain only.
- A stronger model answers one question for each result: does it carry the meaning that the text has in this place?
- Translate and Explain: `gpt-4.1-mini`. Judge: `gpt-4.1`.

## Results

| Run | Translate | Translate, with the genre | Explain, short texts | Explain, passages | Explain, passages, with the genre |
|---|---|---|---|---|---|
| Before | 41/48 | 42/48 | 24/24 | 0/4 | 0/4 |
| After | 40/48 | 45/48 | 24/24 | 4/4 | 3/4 |

The Translate prompt is the same in both runs. The two runs show how much its score changes by chance.

Translate, with no genre, by category:

| Run | Ambiguous | Technical | Philosophical | Idioms |
|---|---|---|---|---|
| Before | 11/12 | 11/12 | 9/12 | 10/12 |
| After | 9/12 | 12/12 | 9/12 | 10/12 |

## What it shows

- Before, a passage got an explanation of its first word ("the", "he"). Now it gets an explanation of the whole passage.
- Short texts have the same prompt and the same score.
- Philosophical concepts are the weakest part of Translate. The Ukrainian words for "virtue", "substance" and "indifferent" were wrong in both runs.
- The genre can help Translate a little (87 of 96 against 81 of 96 in the two runs together). The set is too small to prove it. The reading screen does not send the genre.
- An idiom of more than 3 words goes with no sentence (rule TR-1). "Burning the candle at both ends" was translated word for word into Spanish each time.

## Limits

The set is small, each run is one sample, and a model is the judge. Use the scores to find a big change, not a change of one or two cases.

## Run it again

```bash
OPENAI_API_KEY=... EVAL_REPORT_PATH=/tmp/report.txt \
  dotnet test tests/TextStack.AiEvals --filter "FullyQualifiedName~ReaderQuality_Live"
```

A run makes about 300 short calls and takes less than a minute.
