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

export function renderRichHtmlWithKatex(rawHtml) {
  if (!rawHtml) return "";
  let html = String(rawHtml).replace(/src=["']assets\//g, `src="${ASSET_ORIGIN}/assets/`);

  // Replace display math $$...$$
  html = html.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => {
    try {
      return `<div class="my-2 overflow-x-auto">${katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return `<code>${expr}</code>`;
    }
  });

  // Replace inline math $...$ (avoid matching inside HTML attributes or lone currency)
  html = html.replace(/(^|[^\\])\$([^$\n<]{1,200}?)\$/g, (full, prefix, expr) => {
    // Keep literal binary operator $ in GATE questions if single token or code-like
    if (/^\s*$/.test(expr)) return full;
    try {
      return `${prefix}${katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: false,
      })}`;
    } catch {
      return full;
    }
  });

  return html;
}

export default function RichContent({ html, className = "" }) {
  const rendered = useMemo(() => renderRichHtmlWithKatex(html), [html]);
  return <div className={`gate-content ${className}`} dangerouslySetInnerHTML={{ __html: rendered }} />;
}
