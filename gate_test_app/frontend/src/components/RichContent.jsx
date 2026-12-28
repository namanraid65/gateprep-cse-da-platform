import React, { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import DOMPurify from "dompurify";

/**
 * Renders question statements, options, code blocks, tables, diagrams, and explanations.
 * - Rewrites relative "assets/..." image paths to "/assets/..."
 * - Converts $$...$$ display math and $...$ inline math cleanly via KaTeX
 * - Preserves existing pre-rendered math PNGs and SVG/PNG diagrams seamlessly
 */
const ASSET_ORIGIN = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

export function resolveAssetUrl(pathStr) {
  if (!pathStr) return null;
  if (pathStr.startsWith("http")) return pathStr;
  if (pathStr.startsWith("/assets/")) return `${ASSET_ORIGIN}${pathStr}`;
  if (pathStr.startsWith("assets/")) return `${ASSET_ORIGIN}/${pathStr}`;
  return `${ASSET_ORIGIN}/assets/${pathStr.replace(/^\/+/, "")}`;
}

function decodeMathEntities(expr) {
  return String(expr)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&#x0*27;/gi, "'");
}

export function renderRichHtmlWithKatex(rawHtml) {
  if (!rawHtml) return "";
  let html = String(rawHtml).replace(/src=["']assets\//g, `src="${ASSET_ORIGIN}/assets/`);

  // Temporarily protect <pre> and <code> blocks from KaTeX delimiter parsing
  const codePlaceholders = [];
  html = html.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, (match) => {
    const token = `__GATE_CODE_BLOCK_${codePlaceholders.length}__`;
    codePlaceholders.push(match);
    return token;
  });

  // Single-pass left-to-right alternation so inline expressions like $\$$ are never split as display $$...$$
  html = html.replace(
    /(^|[^\\])(?:\$\$([\s\S]+?)\$\$|\$((?:\\.|[^$\\<\n]){1,400}?)\$)/g,
    (full, prefix, displayExpr, inlineExpr) => {
      if (displayExpr !== undefined) {
        // Guard against stray delimiters spanning across HTML block structure
        if (/<\/?(?:p|div|li|ul|ol|table|tr|td|th|h[1-6]|pre)\b/i.test(displayExpr)) {
          return full;
        }
        const cleanExpr = decodeMathEntities(displayExpr).trim();
        try {
          return `${prefix}<div class="my-2 overflow-x-auto">${katex.renderToString(cleanExpr, {
            displayMode: true,
            throwOnError: false,
          })}</div>`;
        } catch {
          return `${prefix}<code>${displayExpr}</code>`;
        }
      }
      if (!inlineExpr || /^\s*$/.test(inlineExpr)) return full;
      const cleanExpr = decodeMathEntities(inlineExpr).trim();
      try {
        return `${prefix}${katex.renderToString(cleanExpr, {
          displayMode: false,
          throwOnError: false,
        })}`;
      } catch {
        return full;
      }
    }
  );

  // Restore protected code blocks
  if (codePlaceholders.length > 0) {
    html = html.replace(/__GATE_CODE_BLOCK_(\d+)__/g, (_, idx) => codePlaceholders[Number(idx)] ?? "");
  }

  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|\/|data:image\/(?:png|jpe?g|gif|webp);base64,)/i,
    ADD_ATTR: ["target", "rel", "aria-hidden", "focusable", "role", "style", "class", "src", "alt", "width", "height", "viewBox", "preserveAspectRatio", "d", "fill", "stroke", "stroke-width", "xmlns"],
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button", "link", "meta"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus", "onanimationstart"],
  });
}

function RichContentInner({ html, className = "", isCode = false }) {
  const rendered = useMemo(() => {
    if (!html) return "";
    if (isCode && !/<pre\b/i.test(String(html))) {
      const decoded = decodeMathEntities(String(html)).replace(/&nbsp;/g, " ");
      const esc = decoded
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return `<pre><code>${esc}</code></pre>`;
    }
    return renderRichHtmlWithKatex(html);
  }, [html, isCode]);
  return <div className={`gate-content ${className}`} dangerouslySetInnerHTML={{ __html: rendered }} />;
}

const RichContent = React.memo(RichContentInner);
export default RichContent;
