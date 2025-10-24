import DOMPurify from "dompurify";

type SanitizeOptions = Parameters<typeof DOMPurify.sanitize>[1];

const docSanitizeOptions: SanitizeOptions = {
  WHOLE_DOCUMENT: true,
  ADD_TAGS: ["style"],
  FORBID_TAGS: ["script", "iframe"],
  FORBID_ATTR: ["onerror", "onclick", "onload"],
};

const inlineSanitizeOptions: SanitizeOptions = {
  ALLOWED_TAGS: [],
  ALLOWED_ATTR: [],
  KEEP_CONTENT: true,
};

const attributeSanitizeOptions: SanitizeOptions = {
  ALLOWED_TAGS: [],
  ALLOWED_ATTR: [],
};

export function sanitizeDocument(html: string): string {
  return DOMPurify.sanitize(html, docSanitizeOptions);
}

export function sanitizeInlineContent(content: string): string {
  return DOMPurify.sanitize(content, inlineSanitizeOptions);
}

export function sanitizeAttributeValue(value: string): string {
  return DOMPurify.sanitize(value, attributeSanitizeOptions);
}
