# Structorizer

Create structograms (Nassi-Shneiderman diagrams) in the browser. New version (v2). The
[old version](https://janishuser.github.io/Structorizer/legacy/struct.html) is still available under `legacy/`.

Plain HTML/CSS/JavaScript with no build step: `index.html`, `style.css`, `i18n.js`, `app.js`.

## Features

- Drag elements (While, Do-while/Repeat-until, For, Endless loop, If, Switch, Instruction, Function call, Jump, Parallel, Try-Catch) into the diagram, and drag existing ones to move them; Shift+click selects several neighbours
- Diagrams drawn like classic Nassi-Shneiderman charts (loop shapes, ∅ for empty branches, rounded frame for subroutines)
- Element options: comment, colour, disable, collapse, breakpoint
- Analyser (F3): lists likely mistakes such as variables without a value, empty loops or unknown function calls
- Step-through run with breakpoints (Ctrl+Enter)
- Open and save `.nsd` files of the original Structorizer
- Click to select, double-click to edit the text
- Multiple diagrams per project (tabs), e.g. for functions
- Undo/redo, autosave to localStorage, download/open project files (`.struct`, JSON)
- Export as Java/C-style code or Python, and as a PNG image
- German, English, French and Italian UI: chosen at startup, saved in local browser storage (add languages in `i18n.js`)

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy

GitHub Pages: Settings → Pages → Deploy from branch → `main` / `(root)`.
