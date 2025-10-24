export interface SelectionInfo {
  editableId: string;
  tagName: string;
  classes: string[];
  textContent: string;
  inlineHtml: string;
  styles: Record<string, string>;
  attributes: Array<{ name: string; value: string }>;
  position: {
    top: number;
    left: number;
  };
  size: {
    width: number;
    height: number;
  };
  isImage: boolean;
  isTextContainer: boolean;
}
