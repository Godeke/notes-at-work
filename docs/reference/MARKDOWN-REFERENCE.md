# Markdown Reference For This App

This is a codebase-specific reference for what the current app supports in the editor and preview. It is based on:

- `renderer/renderer.js`: `markdown-it({ html:false, linkify:true, typographer:true, highlight })`
- `renderer/markdown-it.min.js`: bundled `markdown-it 13.0.2`
- `preload.js`: `highlight.js` bridge used for fenced code blocks
- custom preview handling for `[[wiki-links]]`
- attachment insertion and image/file path handling in the renderer

## Supported In Preview

### Basic formatting

```markdown
# Heading 1
## Heading 2

**bold**
*italic*
~~strikethrough~~
`inline code`
```

### Block content

```markdown
> blockquote

- bullet
1. numbered

---

    indented code

```js
fenced code block
```
```

Behavior in this app:

- Triple-backtick fenced code blocks support language labels like ```` ```csharp ````, ```` ```sql ````, ```` ```python ````, ```` ```bash ````, ```` ```powershell ````, and ```` ```perl ````.
- If the language label matches a `highlight.js` language or alias, the preview applies syntax highlighting and keeps the `language-...` CSS class on the `<code>` element.
- If no language label is provided, the preview falls back to automatic language detection.
- If a language is not bundled in the installed highlighter, the code block still renders correctly as escaped plain code.

### Mermaid diagrams

````markdown
```mermaid
flowchart TD
  A[Write Markdown] --> B[Preview]
  B --> C[Rendered Diagram]
```
````

Behavior in this app:

- Mermaid fenced code blocks render as diagrams in preview.
- Mermaid is handled by preview post-processing after `markdown-it` renders the fenced block.
- Invalid Mermaid syntax renders an inline error block instead of changing the stored note content.

### Links and images

```markdown
[label](https://example.com)
![alt text](data/attachments/note-slug/image.png)
```

Behavior in this app:

- Plain `http://...`, `https://...`, `www...`, and email-like text are auto-linked because `linkify:true` is enabled.
- Standard Markdown links render as clickable `<a>` elements.
- Standard Markdown images render as `<img>` elements.
- Relative attachment paths like `data/attachments/...` are rewritten to local `file:///...` URLs so attached images display inline.
- Non-image attachments are usually inserted as normal Markdown links.

### Tables

```markdown
| Name | Value |
| --- | --- |
| A | 1 |
```

### Task lists

```markdown
- [ ] open item
- [x] done item
```

Behavior in this app:

- Task markers are converted in preview into clickable checkboxes.
- Supported markers are `[ ]`, `[x]`, and `[X]` at the start of a list item.
- Clicking a checkbox updates the underlying Markdown between `- [ ]` and `- [x]`, then re-renders the preview.
- This is implemented by the app's preview post-processing, not by a `markdown-it` plugin.

### App-specific wiki links

```markdown
[[note-slug]]
[[Some Note Title]]
```

Behavior in this app:

- `[[...]]` links are not handled by `markdown-it`; the app converts them afterward in `enhancePreviewLinks()`.
- Existing targets become clickable internal note links.
- Missing targets are styled as missing links and can be clicked to create the note.
- Typing `[[` in the editor opens link suggestions.
- Backlink/index logic also scans `[[...]]` syntax.

## Supported In Storage But Not Really "Markdown Preview"

Notes are stored with YAML frontmatter above the editable body:

```markdown
---
title: My Note
created_at: 2026-03-20T00:00:00.000Z
updated_at: 2026-03-20T00:00:00.000Z
---

Body markdown here
```

Important:

- The app reads and writes frontmatter for note metadata.
- The editor body is the Markdown content below the frontmatter.
- Frontmatter is metadata handling, not a preview feature.

## Important Limitations

### Raw HTML is disabled

```markdown
<span>will not render as HTML</span>
```

- `html:false` is set in the renderer, so raw HTML is escaped rather than rendered.

### Markdown plugins are still minimal

There is no code enabling plugins for:

- footnotes
- definition lists
- math / LaTeX
- callouts/admonitions

Some of these may appear as plain text or partial plain Markdown, but they are not intentionally supported by this codebase.

### Hard line breaks follow normal Markdown rules

```markdown
line one
line two
```

- A plain newline does not become `<br>` because `breaks` is not enabled.
- Use a blank line for a new paragraph.
- Use trailing spaces or explicit Markdown hard-break syntax if you want a forced line break.

## Quick Use Cases

```markdown
# Daily Notes

See [[project-alpha]].

- Finish draft
- Review links

Reference: https://example.com

![diagram](data/attachments/daily-notes/diagram.png)
```

## Source Pointers

- `renderer/renderer.js`
- `renderer/index.html`
- `renderer/markdown-it.min.js`
- `src/fileManager.js`
- `src/indexManager.js`
- `src/linkResolver.js`
