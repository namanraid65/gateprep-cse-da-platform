import React, { useState } from "react";
import { X, Calculator } from "lucide-react";

export default function ScientificCalculatorModal({ open, onClose }) {
  const [expr, setExpr] = useState("");
  const [result, setResult] = useState("0");

  if (!open) return null;

  const evalExpr = () => {
    try {
      const sanitized = expr
        .replace(/π/g, "Math.PI")
        .replace(/\be\b/g, "Math.E")
        .replace(/sqrt\(/g, "Math.sqrt(")
        .replace(/sin\(/g, "Math.sin(")
        .replace(/cos\(/g, "Math.cos(")
        .replace(/tan\(/g, "Math.tan(")
        .replace(/ln\(/g, "Math.log(")
        .replace(/log10\(/g, "Math.log10(")
        .replace(/log2\(/g, "Math.log2(")
        .replace(/\^/g, "**");
      // Validate strictly safe math characters
      if (!/^[0-9+\-*/().,\sA-Za-z_]*$/.test(sanitized)) {
        setResult("Err");
        return;
      }
      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${sanitized})`)();
      setResult(Number.isFinite(val) ? String(Number(val.toFixed(8))) : "Err");
    } catch {
      setResult("Err");
    }
  };

  const keys = [
    ["(", ")", "sqrt(", "log2(", "C"],
    ["sin(", "cos(", "tan(", "ln(", "log10("],
    ["7", "8", "9", "/", "^"],
    ["4", "5", "6", "*", "π"],
    ["1", "2", "3", "-", "e"],
    ["0", ".", "DEL", "+", "="],
  ];

  const handleKey = (k) => {
    if (k === "C") {
      setExpr("");
      setResult("0");
    } else if (k === "DEL") {
      setExpr((s) => s.slice(0, -1));
    } else if (k === "=") {
      evalExpr();
    } else {
      setExpr((s) => s + k);
    }
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 w-80 bg-slate-900 text-white rounded-xl shadow-2xl border border-slate-700 overflow-hidden">
      <div className="px-3 py-2 bg-blue-900 flex items-center justify-between text-xs font-semibold">
        <span className="flex items-center gap-1.5">
          <Calculator className="w-3.5 h-3.5" /> GATE Virtual Scientific Calculator
        </span>
        <button onClick={onClose} className="hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-3 space-y-2">
        <input
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && evalExpr()}
          placeholder="0"
          className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-right font-mono text-xs text-slate-300"
        />
        <div className="text-right font-mono text-lg font-bold text-emerald-400 px-1 truncate">{result}</div>
        <div className="grid grid-cols-5 gap-1.5">
          {keys.flat().map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => handleKey(k)}
              className={`py-1.5 rounded text-xs font-semibold transition ${
                k === "="
                  ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                  : k === "C" || k === "DEL"
                  ? "bg-rose-700 hover:bg-rose-600 text-white"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
