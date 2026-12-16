import React, { useMemo } from "react";
import katex from "katex";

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

  // Replace display math $$...$$
  html = html.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
    const cleanExpr = decodeMathEntities(expr).trim();
    try {
      return `<div class="my-2 overflow-x-auto">${katex.renderToString(cleanExpr, {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return `<code>${expr}</code>`;
    }
  });

  // Replace inline math $...$ (supports escaped \$ inside expressions like $\$$)
  html = html.replace(/(^|[^\\])\$((?:\\.|[^$\\<\n]){1,400}?)\$/g, (full, prefix, expr) => {
    if (/^\s*$/.test(expr)) return full;
    const cleanExpr = decodeMathEntities(expr).trim();
    try {
      return `${prefix}${katex.renderToString(cleanExpr, {
        displayMode: false,
        throwOnError: false,
      })}`;
    } catch {
      return full;
    }
  });

  // Restore protected code blocks
  if (codePlaceholders.length > 0) {
    html = html.replace(/__GATE_CODE_BLOCK_(\d+)__/g, (_, idx) => codePlaceholders[Number(idx)] ?? "");
  }

  return html;
}

export default function RichContent({ html, className = "" }) {
  const rendered = useMemo(() => renderRichHtmlWithKatex(html), [html]);
  return <div className={`gate-content ${className}`} dangerouslySetInnerHTML={{ __html: rendered }} />;
}
