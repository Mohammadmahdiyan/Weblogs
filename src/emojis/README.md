# Sticker files

`emojis.ts` maps an emoji or named key to a sticker file in this folder:

```ts
'😂': 'funnyface.svg',
```

In Markdown, writing 😂 (or `{😂}`) then shows `funnyface.svg` inline (about 1.4em tall, aligned with the text). Several emoji may share one svg (😂 and 🤣 both use `funnyface.svg`).

Supported formats are `svg`, `png`, `jpg`, `jpeg`, `webp`, and `gif`. Add one: drop `name.png` here and add `'😍': 'name.png'` or `{'ali-smile': 'ali-smile.webp'}` to `emojis.ts`.
Only registered emoji are replaced; any other emoji or `{text}` is left alone. Emoji are removed from search text and the table of contents.
