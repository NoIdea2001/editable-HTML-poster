"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  sanitizeAttributeValue,
  sanitizeDocument,
  sanitizeInlineContent,
} from "../lib/sanitize";
import type { SelectionInfo } from "../types/editor";

const STAGE_SIZE = 720;

function classifyTextContainer(tagName: string) {
  const textTags = new Set([
    "P",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "SPAN",
    "DIV",
    "LABEL",
    "BUTTON",
  ]);
  return textTags.has(tagName.toUpperCase());
}

function findEditableElement(node: HTMLElement | null): HTMLElement | null {
  let current: HTMLElement | null = node;
  while (current) {
    if (current.dataset && current.dataset.editable === "true") {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function extractInlineStyles(element: HTMLElement): Record<string, string> {
  const styles: Record<string, string> = {};
  for (let index = 0; index < element.style.length; index += 1) {
    const property = element.style.item(index);
    if (property) {
      styles[property] = element.style.getPropertyValue(property);
    }
  }
  return styles;
}

function formatNumber(value: number) {
  return Number.isFinite(value) ? Math.round(value) : 0;
}

export default function HomePage() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const docRef = useRef<Document | null>(null);
  const stageRootRef = useRef<HTMLElement | null>(null);
  const selectedElementRef = useRef<HTMLElement | null>(null);
  const listenersCleanupRef = useRef<(() => void) | null>(null);
  const nextIdRef = useRef<number>(0);
  const inlineEditingRef = useRef<boolean>(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    stageWidth: number;
    stageHeight: number;
    elementWidth: number;
    elementHeight: number;
  } | null>(null);

  const [frameSrc, setFrameSrc] = useState<string>("");
  const [frameLoadTick, setFrameLoadTick] = useState<number>(0);
  const [selectionInfo, setSelectionInfo] = useState<SelectionInfo | null>(
    null
  );
  const [status, setStatus] = useState<string>(
    "Import an HTML poster to get started."
  );
  const [isPasteOpen, setIsPasteOpen] = useState<boolean>(false);
  const pasteInputRef = useRef<HTMLTextAreaElement | null>(null);

  const clearSelection = useCallback(() => {
    const current = selectedElementRef.current;
    if (current) {
      current.classList.remove("editable-selected");
      if (current.getAttribute("contenteditable") === "true") {
        current.removeAttribute("contenteditable");
      }
    }
    selectedElementRef.current = null;
    inlineEditingRef.current = false;
    setSelectionInfo(null);
  }, []);

  const buildSelectionInfo = useCallback(
    (element: HTMLElement): SelectionInfo => {
      const classes = Array.from(element.classList ?? []);
      const rootRect = stageRootRef.current?.getBoundingClientRect();
      const elementRect = element.getBoundingClientRect();
      const position = {
        top: rootRect ? elementRect.top - rootRect.top : 0,
        left: rootRect ? elementRect.left - rootRect.left : 0,
      };
      return {
        editableId: element.dataset.editableId ?? "",
        tagName: element.tagName,
        classes,
        textContent: element.textContent ?? "",
        inlineHtml: element.innerHTML,
        styles: extractInlineStyles(element),
        attributes: Array.from(element.attributes)
          .filter((attribute) => !attribute.name.startsWith("data-editable"))
          .map((attribute) => ({
            name: attribute.name,
            value: attribute.value,
          })),
        position: {
          top: formatNumber(position.top),
          left: formatNumber(position.left),
        },
        size: {
          width: formatNumber(elementRect.width),
          height: formatNumber(elementRect.height),
        },
        isImage: element.tagName === "IMG",
        isTextContainer: classifyTextContainer(element.tagName),
      };
    },
    []
  );

  const refreshSelectionInfo = useCallback(() => {
    const element = selectedElementRef.current;
    if (!element) {
      setSelectionInfo(null);
      return;
    }
    setSelectionInfo(buildSelectionInfo(element));
  }, [buildSelectionInfo]);

  const annotateElement = useCallback((element: HTMLElement) => {
    const datasetId = element.getAttribute("data-editable-id");
    if (datasetId) {
      element.setAttribute("data-editable", "true");
      const numeric = Number(datasetId.replace(/[^0-9]/g, ""));
      if (Number.isFinite(numeric)) {
        nextIdRef.current = Math.max(nextIdRef.current, numeric);
      }
      return;
    }
    nextIdRef.current += 1;
    element.setAttribute("data-editable", "true");
    element.setAttribute("data-editable-id", `node-${nextIdRef.current}`);
  }, []);

  const annotateDocument = useCallback((doc: Document) => {
    let highest = nextIdRef.current;
    const elements = Array.from(doc.body.querySelectorAll<HTMLElement>("*"));
    elements.forEach((element) => {
      if (["SCRIPT", "STYLE"].includes(element.tagName)) {
        return;
      }
      const existing = element.getAttribute("data-editable-id");
      if (existing) {
        element.setAttribute("data-editable", "true");
        const numeric = Number(existing.replace(/[^0-9]/g, ""));
        if (Number.isFinite(numeric)) {
          highest = Math.max(highest, numeric);
        }
        return;
      }
      highest += 1;
      element.setAttribute("data-editable", "true");
      element.setAttribute("data-editable-id", `node-${highest}`);
    });
    nextIdRef.current = highest;
  }, []);

  const disableInlineEditing = useCallback(() => {
    const element = selectedElementRef.current;
    if (!element) {
      inlineEditingRef.current = false;
      return;
    }
    if (element.getAttribute("contenteditable") === "true") {
      element.removeAttribute("contenteditable");
      inlineEditingRef.current = false;
      refreshSelectionInfo();
      setStatus("Inline editing saved.");
    }
  }, [refreshSelectionInfo, setStatus]);

  const selectElement = useCallback(
    (element: HTMLElement | null) => {
      if (!element) {
        clearSelection();
        return;
      }
      const current = selectedElementRef.current;
      if (current && current !== element) {
        current.classList.remove("editable-selected");
        if (current.getAttribute("contenteditable") === "true") {
          current.removeAttribute("contenteditable");
        }
      }
      selectedElementRef.current = element;
      element.classList.add("editable-selected");
      inlineEditingRef.current =
        element.getAttribute("contenteditable") === "true";
      setSelectionInfo(buildSelectionInfo(element));
    },
    [buildSelectionInfo, clearSelection]
  );

  const canDragElement = useCallback((element: HTMLElement) => {
    if (!element) {
      return false;
    }
    if (["HTML", "BODY"].includes(element.tagName)) {
      return false;
    }
    const doc = docRef.current;
    const computed = doc?.defaultView?.getComputedStyle(element);
    const position = (
      element.style.position ||
      computed?.position ||
      ""
    ).toLowerCase();
    return ["absolute", "relative", "fixed"].includes(position);
  }, []);

  const handlePointerDown = useCallback(
    (event: PointerEvent) => {
      const target = findEditableElement(event.target as HTMLElement);
      if (!target) {
        return;
      }
      if (selectedElementRef.current !== target) {
        selectElement(target);
      }
      if (!canDragElement(target) || inlineEditingRef.current) {
        return;
      }
      const stageRoot = stageRootRef.current;
      const doc = docRef.current;
      if (!stageRoot || !doc) {
        return;
      }
      const stageRect = stageRoot.getBoundingClientRect();
      const elementRect = target.getBoundingClientRect();
      const computed = doc.defaultView?.getComputedStyle(target);
      const initialLeft = parseFloat(
        target.style.left || computed?.left || "0"
      );
      const initialTop = parseFloat(target.style.top || computed?.top || "0");
      const startLeft = Number.isFinite(initialLeft)
        ? initialLeft
        : elementRect.left - stageRect.left;
      const startTop = Number.isFinite(initialTop)
        ? initialTop
        : elementRect.top - stageRect.top;

      dragStateRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLeft,
        startTop,
        stageWidth: stageRoot.clientWidth || STAGE_SIZE,
        stageHeight: stageRoot.clientHeight || STAGE_SIZE,
        elementWidth: elementRect.width,
        elementHeight: elementRect.height,
      };

      target.setPointerCapture(event.pointerId);
      event.preventDefault();
      event.stopPropagation();

      const handleMove = (moveEvent: PointerEvent) => {
        if (!dragStateRef.current) {
          return;
        }
        const state = dragStateRef.current;
        const deltaX = moveEvent.clientX - state.startX;
        const deltaY = moveEvent.clientY - state.startY;
        const maxLeft = Math.max(state.stageWidth - state.elementWidth, 0);
        const maxTop = Math.max(state.stageHeight - state.elementHeight, 0);
        let nextLeft = state.startLeft + deltaX;
        let nextTop = state.startTop + deltaY;
        nextLeft = Math.max(0, Math.min(nextLeft, maxLeft));
        nextTop = Math.max(0, Math.min(nextTop, maxTop));
        target.style.position = target.style.position || "absolute";
        target.style.left = `${Math.round(nextLeft)}px`;
        target.style.top = `${Math.round(nextTop)}px`;
        setSelectionInfo((previous) =>
          previous
            ? {
                ...previous,
                position: {
                  left: Math.round(nextLeft),
                  top: Math.round(nextTop),
                },
              }
            : previous
        );
      };

      const handleUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== event.pointerId) {
          return;
        }
        target.releasePointerCapture(event.pointerId);
        doc.removeEventListener("pointermove", handleMove, true);
        doc.removeEventListener("pointerup", handleUp, true);
        dragStateRef.current = null;
        refreshSelectionInfo();
      };

      doc.addEventListener("pointermove", handleMove, true);
      doc.addEventListener("pointerup", handleUp, true);
    },
    [canDragElement, refreshSelectionInfo, selectElement]
  );

  const handleClick = useCallback(
    (event: MouseEvent) => {
      const target = findEditableElement(event.target as HTMLElement);
      if (!target) {
        clearSelection();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      selectElement(target);
    },
    [clearSelection, selectElement]
  );

  const enableInlineEditing = useCallback(() => {
    const element = selectedElementRef.current;
    if (!element || !classifyTextContainer(element.tagName)) {
      setStatus("Inline editing is only available for text elements.");
      return;
    }
    inlineEditingRef.current = true;
    element.setAttribute("contenteditable", "true");
    element.focus();
    setStatus(
      "Inline editing enabled. Click outside or press Escape to finish."
    );
    const doc = docRef.current;
    if (!doc) {
      return;
    }
    const handleBlur = () => {
      element.removeEventListener("blur", handleBlur);
      disableInlineEditing();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        element.removeEventListener("keydown", handleKey);
        disableInlineEditing();
      }
    };
    element.addEventListener("blur", handleBlur);
    element.addEventListener("keydown", handleKey);
  }, [disableInlineEditing, setStatus]);

  const handleDoubleClick = useCallback(
    (event: MouseEvent) => {
      const target = findEditableElement(event.target as HTMLElement);
      if (!target) {
        return;
      }
      if (selectedElementRef.current !== target) {
        selectElement(target);
      }
      if (classifyTextContainer(target.tagName)) {
        enableInlineEditing();
      }
    },
    [enableInlineEditing, selectElement]
  );

  const setupDocument = useCallback(
    (doc: Document) => {
      docRef.current = doc;
      doc.body.style.margin = "0";
      doc.body.style.width = `${STAGE_SIZE}px`;
      doc.body.style.height = `${STAGE_SIZE}px`;

      const highlightStyleId = "editable-stage-style";
      if (!doc.getElementById(highlightStyleId)) {
        const highlightStyle = doc.createElement("style");
        highlightStyle.id = highlightStyleId;
        highlightStyle.textContent = `
          [data-editable] { cursor: pointer; }
          [data-editable].editable-selected {
            outline: 2px dashed #2563eb !important;
            outline-offset: 2px;
          }
        `;
        doc.head.appendChild(highlightStyle);
      }

      const firstElement = doc.body.querySelector<HTMLElement>("*");
      if (firstElement) {
        stageRootRef.current = firstElement;
        if (!firstElement.style.width) {
          firstElement.style.width = `${STAGE_SIZE}px`;
        }
        if (!firstElement.style.height) {
          firstElement.style.height = `${STAGE_SIZE}px`;
        }
        if (!firstElement.style.position) {
          firstElement.style.position = "relative";
        }
        firstElement.style.overflow = "hidden";
      }

      annotateDocument(doc);

      doc.addEventListener("click", handleClick, true);
      doc.addEventListener("dblclick", handleDoubleClick, true);
      doc.addEventListener("pointerdown", handlePointerDown, true);

      return () => {
        doc.removeEventListener("click", handleClick, true);
        doc.removeEventListener("dblclick", handleDoubleClick, true);
        doc.removeEventListener("pointerdown", handlePointerDown, true);
        docRef.current = null;
        stageRootRef.current = null;
      };
    },
    [annotateDocument, handleClick, handleDoubleClick, handlePointerDown]
  );

  useEffect(() => {
    if (frameLoadTick === 0) {
      return () => undefined;
    }
    const iframe = iframeRef.current;
    if (!iframe) {
      return () => undefined;
    }
    const doc = iframe.contentDocument;
    if (!doc) {
      return () => undefined;
    }
    if (listenersCleanupRef.current) {
      listenersCleanupRef.current();
      listenersCleanupRef.current = null;
    }
    const cleanup = setupDocument(doc);
    listenersCleanupRef.current = cleanup;
    return () => {
      cleanup();
      listenersCleanupRef.current = null;
    };
  }, [frameLoadTick, setupDocument]);

  const loadHtml = useCallback(
    (rawHtml: string) => {
      if (!rawHtml.trim()) {
        setStatus("Provided HTML is empty.");
        return;
      }
      const sanitized = sanitizeDocument(rawHtml);
      const parser = new DOMParser();
      const parsed = parser.parseFromString(sanitized, "text/html");
      parsed.querySelectorAll("script").forEach((node) => node.remove());
      const title =
        parsed.querySelector("title")?.textContent ?? "Editable Poster";
      const lang = parsed.documentElement.getAttribute("lang") ?? "en";
      const headContent = parsed.head.innerHTML;
      const bodyContent = parsed.body.innerHTML;
      const documentHtml = `<!DOCTYPE html>\n<html lang="${lang}">\n<head>\n${headContent}\n</head>\n<body>\n${bodyContent}\n</body>\n</html>`;
      setFrameSrc(documentHtml);
      setStatus("Poster loaded. Select an element to edit.");
      nextIdRef.current = 0;
      clearSelection();
      document.title = title;
    },
    [clearSelection]
  );

  const handleFileImport = useCallback(
    async (file: File) => {
      const text = await file.text();
      if (!text.trim()) {
        setStatus("The selected file is empty.");
        return;
      }
      loadHtml(text);
    },
    [loadHtml]
  );

  const handlePasteImport = useCallback(() => {
    const value = pasteInputRef.current?.value ?? "";
    if (!value.trim()) {
      setStatus("Provided HTML is empty.");
      return;
    }
    loadHtml(value);
    setIsPasteOpen(false);
    if (pasteInputRef.current) {
      pasteInputRef.current.value = "";
    }
  }, [loadHtml]);

  const handleExport = useCallback(() => {
    const doc = docRef.current;
    if (!doc) {
      setStatus("Import a document before exporting.");
      return;
    }
    if (
      !doc.head.querySelector('meta[data-generated-by="editable-html-poster"]')
    ) {
      const marker = doc.createElement("meta");
      marker.setAttribute("data-generated-by", "editable-html-poster");
      doc.head.insertBefore(marker, doc.head.firstChild);
    }
    const serialized = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
    const blob = new Blob([serialized], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "poster.html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus("Exported poster.html");
  }, []);

  const updateTextContent = useCallback(
    (text: string) => {
      const element = selectedElementRef.current;
      if (!element) {
        return;
      }
      element.textContent = sanitizeInlineContent(text);
      refreshSelectionInfo();
    },
    [refreshSelectionInfo]
  );

  const updateStyle = useCallback(
    (property: string, value: string) => {
      const element = selectedElementRef.current;
      if (!element) {
        return;
      }
      if (value) {
        element.style.setProperty(property, value);
      } else {
        element.style.removeProperty(property);
      }
      refreshSelectionInfo();
    },
    [refreshSelectionInfo]
  );

  const updateImageAttribute = useCallback(
    (attribute: "src" | "alt" | "width" | "height", value: string) => {
      const element = selectedElementRef.current as HTMLImageElement | null;
      if (!element || element.tagName !== "IMG") {
        return;
      }
      const sanitized = sanitizeAttributeValue(value);
      if (attribute === "width" || attribute === "height") {
        if (!sanitized) {
          element.removeAttribute(attribute);
        } else {
          element.setAttribute(attribute, sanitized);
        }
      } else {
        element.setAttribute(attribute, sanitized);
      }
      refreshSelectionInfo();
    },
    [refreshSelectionInfo]
  );

  const handleImageFile = useCallback(
    async (file: File) => {
      const element = selectedElementRef.current as HTMLImageElement | null;
      if (!element || element.tagName !== "IMG") {
        setStatus("Select an image element first.");
        return;
      }
      const dataUrl = await fileToDataUrl(file);
      element.src = dataUrl;
      refreshSelectionInfo();
      setStatus("Image source updated.");
    },
    [refreshSelectionInfo]
  );

  const handleDelete = useCallback(() => {
    const element = selectedElementRef.current;
    if (!element) {
      return;
    }
    if (!window.confirm("Delete the selected element?")) {
      return;
    }
    const parent = element.parentElement;
    if (!parent) {
      setStatus("Cannot delete the root element.");
      return;
    }
    parent.removeChild(element);
    setStatus("Element deleted.");
    clearSelection();
  }, [clearSelection]);

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === "Delete" && selectedElementRef.current) {
        event.preventDefault();
        handleDelete();
      }
      if (event.key === "Escape" && inlineEditingRef.current) {
        event.preventDefault();
        disableInlineEditing();
      }
    };
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, [disableInlineEditing, handleDelete]);

  const addTextBlock = useCallback(() => {
    const doc = docRef.current;
    const root = stageRootRef.current;
    if (!doc || !root) {
      setStatus("Import a document before adding elements.");
      return;
    }
    const block = doc.createElement("div");
    block.textContent = "New text";
    block.style.position = "absolute";
    block.style.top = "100px";
    block.style.left = "100px";
    block.style.fontSize = "24px";
    block.style.fontWeight = "600";
    block.style.color = "#111827";
    block.style.padding = "8px";
    block.style.backgroundColor = "rgba(255,255,255,0.6)";
    block.style.borderRadius = "8px";
    annotateElement(block);
    root.appendChild(block);
    selectElement(block);
    setStatus("Text block added.");
  }, [annotateElement, selectElement]);

  const addImageBlock = useCallback(() => {
    const doc = docRef.current;
    const root = stageRootRef.current;
    if (!doc || !root) {
      setStatus("Import a document before adding elements.");
      return;
    }
    const image = doc.createElement("img");
    image.src = "https://placehold.co/280x200?text=Image";
    image.alt = "Placeholder";
    image.width = 280;
    image.height = 200;
    image.style.position = "absolute";
    image.style.top = "120px";
    image.style.left = "120px";
    image.style.objectFit = "cover";
    image.style.borderRadius = "12px";
    annotateElement(image);
    root.appendChild(image);
    selectElement(image);
    setStatus("Image block added.");
  }, [annotateElement, selectElement]);

  const propertiesPanel = useMemo(() => {
    if (!selectionInfo) {
      return (
        <div className="space-y-3 text-sm text-slate-300">
          <p>Select an element on the canvas to edit its properties.</p>
          <p>
            Double-click text elements for inline editing. Drag elements to
            reposition them.
          </p>
        </div>
      );
    }
    const fontSize = selectionInfo.styles["font-size"] ?? "";
    const fontWeight = selectionInfo.styles["font-weight"] ?? "";
    const color = selectionInfo.styles.color ?? "";
    return (
      <div className="space-y-6 text-sm">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Element
          </h3>
          <div className="mt-2 space-y-1 text-slate-200">
            <p>
              <span className="text-slate-400">Tag:</span>{" "}
              {selectionInfo.tagName}
            </p>
            <p>
              <span className="text-slate-400">Editable ID:</span>{" "}
              {selectionInfo.editableId}
            </p>
            <p>
              <span className="text-slate-400">Classes:</span>{" "}
              {selectionInfo.classes.length
                ? selectionInfo.classes.join(" ")
                : "—"}
            </p>
            <p>
              <span className="text-slate-400">Position:</span>{" "}
              {selectionInfo.position.left}px, {selectionInfo.position.top}px
            </p>
            <p>
              <span className="text-slate-400">Size:</span>{" "}
              {selectionInfo.size.width}px × {selectionInfo.size.height}px
            </p>
          </div>
        </div>

        {selectionInfo.isTextContainer && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                Text
              </label>
              <textarea
                className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                value={selectionInfo.textContent}
                onChange={(event) => updateTextContent(event.target.value)}
                rows={4}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Font Size
                </label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                  value={fontSize.replace(/px$/, "")}
                  onChange={(event) =>
                    updateStyle(
                      "font-size",
                      event.target.value ? `${event.target.value}px` : ""
                    )
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Font Weight
                </label>
                <select
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                  value={fontWeight}
                  onChange={(event) =>
                    updateStyle("font-weight", event.target.value)
                  }
                >
                  <option value="">Default</option>
                  <option value="300">Light</option>
                  <option value="400">Regular</option>
                  <option value="500">Medium</option>
                  <option value="600">Semi Bold</option>
                  <option value="700">Bold</option>
                  <option value="800">Extra Bold</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                Text Color
              </label>
              <input
                type="color"
                className="mt-1 h-10 w-full rounded-md border border-slate-700 bg-slate-900 focus:border-sky-500 focus:outline-none"
                value={color || "#000000"}
                onChange={(event) => updateStyle("color", event.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={
                inlineEditingRef.current
                  ? disableInlineEditing
                  : enableInlineEditing
              }
              className="inline-flex w-full items-center justify-center rounded-md bg-sky-500 px-3 py-2 text-sm font-medium text-white transition hover:bg-sky-400"
            >
              {inlineEditingRef.current
                ? "Finish inline editing"
                : "Edit inline"}
            </button>
          </div>
        )}

        {selectionInfo.isImage && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                Image Source
              </label>
              <input
                type="text"
                className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                value={
                  (selectedElementRef.current as HTMLImageElement | null)
                    ?.src ?? ""
                }
                onChange={(event) =>
                  updateImageAttribute("src", event.target.value)
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Width
                </label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                  value={
                    (selectedElementRef.current as HTMLImageElement | null)
                      ?.width ?? ""
                  }
                  onChange={(event) =>
                    updateImageAttribute("width", event.target.value)
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Height
                </label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                  value={
                    (selectedElementRef.current as HTMLImageElement | null)
                      ?.height ?? ""
                  }
                  onChange={(event) =>
                    updateImageAttribute("height", event.target.value)
                  }
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                Alt Text
              </label>
              <input
                type="text"
                className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-slate-100 focus:border-sky-500 focus:outline-none"
                value={
                  (selectedElementRef.current as HTMLImageElement | null)
                    ?.alt ?? ""
                }
                onChange={(event) =>
                  updateImageAttribute("alt", event.target.value)
                }
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                Replace image
              </label>
              <input
                type="file"
                accept="image/*"
                className="mt-1 w-full text-xs text-slate-300"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    handleImageFile(file);
                    event.target.value = "";
                  }
                }}
              />
            </div>
          </div>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Attributes
          </h3>
          <ul className="mt-2 space-y-1 text-slate-300">
            {selectionInfo.attributes.length === 0 ? (
              <li className="text-slate-500">No additional attributes.</li>
            ) : (
              selectionInfo.attributes.map((attribute) => (
                <li
                  key={attribute.name}
                  className="flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-slate-900/60 px-3 py-1.5"
                >
                  <span className="text-xs uppercase tracking-wide text-slate-500">
                    {attribute.name}
                  </span>
                  <span className="truncate text-sm">{attribute.value}</span>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    );
  }, [
    disableInlineEditing,
    enableInlineEditing,
    handleImageFile,
    selectionInfo,
    updateImageAttribute,
    updateStyle,
    updateTextContent,
  ]);

  useEffect(() => {
    return () => {
      if (listenersCleanupRef.current) {
        listenersCleanupRef.current();
        listenersCleanupRef.current = null;
      }
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950">
      <header className="border-b border-slate-900 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-6 py-4">
          <div className="text-lg font-semibold text-white">
            Editable HTML Poster
          </div>
          <div className="flex items-center gap-2">
            <label className="relative inline-flex">
              <input
                type="file"
                accept="text/html"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    handleFileImport(file);
                    event.target.value = "";
                  }
                }}
              />
              <span className="cursor-pointer rounded-md bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 transition hover:bg-slate-700">
                Import HTML
              </span>
            </label>
            <button
              type="button"
              onClick={() => setIsPasteOpen((value) => !value)}
              className="rounded-md bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 transition hover:bg-slate-700"
            >
              {isPasteOpen ? "Hide Paste" : "Paste HTML"}
            </button>
            <div className="h-6 w-px bg-slate-800" aria-hidden="true" />
            <button
              type="button"
              onClick={addTextBlock}
              className="rounded-md bg-sky-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-sky-400"
            >
              Add Text
            </button>
            <button
              type="button"
              onClick={addImageBlock}
              className="rounded-md bg-sky-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-sky-400"
            >
              Add Image
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="rounded-md bg-rose-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-rose-500"
              disabled={!selectionInfo}
            >
              Delete
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="rounded-md bg-emerald-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-emerald-400"
            >
              Export HTML
            </button>
          </div>
        </div>
      </header>

      {isPasteOpen && (
        <div className="border-b border-slate-900 bg-slate-900/60">
          <div className="mx-auto w-full max-w-7xl px-6 py-4">
            <label className="block text-sm font-semibold text-slate-200">
              Paste raw HTML
            </label>
            <textarea
              ref={pasteInputRef}
              className="mt-2 h-40 w-full rounded-md border border-slate-800 bg-slate-950 p-3 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              placeholder="Paste poster HTML here..."
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 transition hover:bg-slate-700"
                onClick={() => setIsPasteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-sky-500 px-3 py-2 text-sm font-semibold text-white transition hover:bg-sky-400"
                onClick={handlePasteImport}
              >
                Load HTML
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex flex-1 overflow-hidden">
        <aside className="hidden w-72 border-r border-slate-900 bg-slate-950/80 px-6 py-6 text-sm text-slate-200 lg:block">
          <div className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Workflow
            </h2>
            <ol className="space-y-2 text-slate-300">
              <li>1. Import an HTML poster file or paste code.</li>
              <li>2. Click any element to inspect properties.</li>
              <li>
                3. Double-click text to edit inline or use the form controls.
              </li>
              <li>4. Drag elements inside the 720×720 stage to reposition.</li>
              <li>5. Export to download the updated HTML.</li>
            </ol>
          </div>
        </aside>

        <section className="flex flex-1 flex-col items-center justify-start overflow-auto px-6 py-8">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 shadow-lg shadow-slate-950/40">
            <div className="flex items-center justify-center bg-slate-950/80 p-2">
              {frameSrc ? (
                <iframe
                  ref={iframeRef}
                  key={frameSrc}
                  srcDoc={frameSrc}
                  title="Editable poster"
                  width={STAGE_SIZE}
                  height={STAGE_SIZE}
                  className="h-[720px] w-[720px] border border-slate-800 bg-white shadow-inner"
                  onLoad={() => setFrameLoadTick((tick) => tick + 1)}
                />
              ) : (
                <div className="flex h-[720px] w-[720px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-700 text-center text-slate-500">
                  <p className="text-base">No HTML loaded yet.</p>
                  <p className="text-sm">
                    Import a file or paste HTML to begin editing.
                  </p>
                </div>
              )}
            </div>
          </div>
          <div className="mt-4 w-full max-w-2xl rounded-md border border-slate-900 bg-slate-900/40 px-4 py-3 text-sm text-slate-300">
            {status}
          </div>
        </section>

        <aside className="w-96 border-l border-slate-900 bg-slate-950/80 px-6 py-6 text-slate-200">
          <h2 className="text-base font-semibold text-white">Properties</h2>
          <div className="mt-4 max-h-[calc(100vh-200px)] space-y-6 overflow-y-auto pr-2">
            {propertiesPanel}
          </div>
        </aside>
      </main>
    </div>
  );
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file"));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Unknown file error"));
    reader.readAsDataURL(file);
  });
}
