import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

// Colours are the CSS variables from index.css, so the editor follows the page's
// light and dark values without a second theme.
const chrome = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--fg)",
    fontSize: "13px",
    height: "100%",
  },
  ".cm-scroller": {
    fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: "1.7",
    overflow: "auto",
  },
  ".cm-content": { padding: "16px 0", caretColor: "var(--fg)" },
  ".cm-line": { padding: "0 16px 0 12px" },
  "&.cm-focused .cm-cursor": { borderLeftColor: "var(--fg)", borderLeftWidth: "1.5px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection)",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--fg-3)",
    border: "none",
    paddingLeft: "8px",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--sunken)",
    outline: "1px solid var(--line-strong)",
  },
});

// Only strings, constants, comments and function names take a colour; keywords are
// set apart by weight alone.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], fontWeight: "500" },
  { tag: [t.string, t.special(t.string), t.character], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-constant)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--syn-comment)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: "var(--syn-function)" },
  { tag: t.invalid, color: "var(--bad)" },
]);

export const editorTheme = [chrome, syntaxHighlighting(highlight)];
