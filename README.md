# Editable HTML Poster

An interactive web editor (Next.js + TypeScript + Tailwind CSS) for importing, tweaking, and exporting fixed-size HTML posters. The app focuses on simplicity while covering the core evaluation requirements: element selection, inline text editing, drag repositioning, image replacement, and HTML export with sanitisation.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run the development server:
   ```bash
   npm run dev
   ```
3. Open the editor at `http://localhost:3000`.

## Key Features

- **HTML import** via file upload or paste. Content is sanitised with DOMPurify before rendering.
- **720×720 stage** embedded in an `<iframe>` to isolate poster styles from the app shell.
- **Element selection** with outline highlight and live property panel.
- **Inline text editing** (double-click or properties action) as well as font controls (size, weight, colour).
- **Image replacement** by URL or file upload (converted to a safe data URL), plus width/height/alt adjustments.
- **Drag repositioning** using pointer events that persist as inline `top/left` values.
- **Element management** to add/delete text blocks or images with sensible defaults.
- **HTML export** that serialises the current DOM and injects `<meta data-generated-by="editable-html-poster" />`.

## Architecture Notes

- **Next.js App Router + Client Components**: all editor logic lives in `app/page.tsx`, marked as `'use client'` to leverage browser APIs (DOMParser, pointer events).
- **SOLID-Oriented Structure**:
  - *Single Responsibility*: utilities such as `lib/sanitize.ts` isolate sanitisation concerns; the main component orchestrates state and user interactions.
  - *Open/Closed*: element augmentation (`annotateElement`, `annotateDocument`) centralises dataset management, making it easy to extend supported behaviours without modifying downstream consumers.
  - *Liskov & Interface Segregation*: shared helpers (e.g. `SelectionInfo` type, pointer drag state) keep the page component strongly typed and reduce implicit contracts.
  - *Dependency Inversion*: UI widgets depend on abstracted callbacks (`updateStyle`, `updateImageAttribute`, etc.) rather than DOM specifics, keeping the properties panel decoupled from implementation details.

## Implementation Highlights

- The stage runs inside an iframe to ensure imported CSS does not bleed into the editor.
- Every editable element receives a stable `data-editable-id`, enabling selection, highlighting, and export without rewriting the source HTML.
- Pointer drag logic clamps movement to the stage bounds and updates inline styles in real time.
- Inline editing toggles `contenteditable` on demand, with blur/escape handling to persist changes.
- The export routine serialises the live iframe DOM, guaranteeing fidelity between on-screen edits and the downloaded file.

## Known Limitations & Future Enhancements

- Undo/redo, multi-select, and snapping guides are not implemented (listed as nice-to-have items).
- Complex nested text structures retain existing markup but inline editing treats them as raw HTML; richer WYSIWYG controls could be added if needed.
- Sanitisation currently strips scripts/iframes but allows inline styles; consider adding stricter policies or user feedback if rejected content is encountered.
- Keyboard shortcuts exist for delete/escape; additional shortcuts (copy/paste, duplicate) could be layered on top of the current API.
- Automated tests are not included; integration testing with Playwright would add confidence for drag and inline editing behaviours.
