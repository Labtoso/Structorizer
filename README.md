# Structorizer

A browser editor for Nassi-Shneiderman diagrams (structograms). Plain HTML, CSS and JavaScript, no build step.

## Features

- Drag and drop editor: instruction, If, Case, For, While, Repeat, endless loop, call, jump, parallel, try/catch
- Several diagrams per project (tabs), e.g. one per function
- Run a diagram or step through it, with breakpoints, a variable table and output (Ctrl+Enter)
- Analyser (F3) for likely mistakes such as unset variables, empty loops or unknown calls
- Element comments, colours, disable, collapse
- Export as Java or Python code and as an image
- Open `.nsd` files from the original Structorizer
- Save and open projects as `.struct` (JSON), autosave in localStorage, undo/redo
- Light and dark mode, accent colour, several canvas backgrounds
- German, English, French and Italian (translations in `i18n.js`)
- Works offline and can be installed as a web app

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy

GitHub Pages: Settings → Pages → Deploy from branch → `main` / `(root)`.

## Third-party code

- [html2canvas](https://html2canvas.hertzen.com/) (MIT), in `vendor/html2canvas`
- Fonts Instrument Sans, Bree Serif, Anton and Quicksand (SIL Open Font License 1.1), in `vendor/fonts`
