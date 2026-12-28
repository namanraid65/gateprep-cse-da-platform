import React, { useState } from "react";
import { X, Calculator } from "lucide-react";

function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

export default function ScientificCalculatorModal({ open, onClose }) {
  const [expr, setExpr] = useState("");
  const [result, setResult] = useState("0");
  const [degMode, setDegMode] = useState(true);
  const [memory, setMemory] = useState(0);
  const [hasMemory, setHasMemory] = useState(false);

  if (!open) return null;

  const toRad = (x) => (degMode ? (x * Math.PI) / 180 : x);
  const fromRad = (x) => (degMode ? (x * 180) / Math.PI : x);

  const evaluateRaw = (rawStr) => {
    const s = String(rawStr || "").trim();
    if (!s) return 0;
    const scope = {
      sin: (x) => Math.sin(toRad(x)),
      cos: (x) => Math.cos(toRad(x)),
      tan: (x) => Math.tan(toRad(x)),
      asin: (x) => fromRad(Math.asin(x)),
      acos: (x) => fromRad(Math.acos(x)),
      atan: (x) => fromRad(Math.atan(x)),
      sinh: Math.sinh,
      cosh: Math.cosh,
      tanh: Math.tanh,
      ln: Math.log,
      log10: Math.log10,
      log2: Math.log2,
      sqrt: Math.sqrt,
      cbrt: Math.cbrt,
      abs: Math.abs,
      exp: Math.exp,
      fact: factorial,
      pow: Math.pow,
      PI: Math.PI,
      E: Math.E,
    };
    const sanitized = s
      .replace(/π/g, "PI")
      .replace(/\be\b/g, "E")
      .replace(/\^/g, "**");
    if (!/^[0-9+\-*/().,\sA-Za-z_]*$/.test(sanitized)) return NaN;
    const keys = Object.keys(scope);
    const vals = Object.values(scope);
    // eslint-disable-next-line no-new-func
    const fn = Function(...keys, `"use strict"; return (${sanitized});`);
    return fn(...vals);
  };

  const evalExpr = () => {
    try {
      const val = evaluateRaw(expr || result);
      setResult(Number.isFinite(val) ? String(Number(val.toFixed(8))) : "Error");
    } catch {
      setResult("Error");
    }
  };

  const applyUnary = (fnName) => {
    try {
      const cur = expr ? evaluateRaw(expr) : Number(result);
      let out = NaN;
      if (fnName === "inv") out = 1 / cur;
      else if (fnName === "sq") out = cur * cur;
      else if (fnName === "cube") out = cur * cur * cur;
      else if (fnName === "pow10") out = Math.pow(10, cur);
      else if (fnName === "exp") out = Math.exp(cur);
      else if (fnName === "sqrt") out = Math.sqrt(cur);
      else if (fnName === "fact") out = factorial(cur);
      else if (fnName === "neg") out = -cur;
      if (Number.isFinite(out)) {
        const formatted = String(Number(out.toFixed(8)));
        setResult(formatted);
        setExpr(formatted);
      } else {
        setResult("Error");
      }
    } catch {
      setResult("Error");
    }
  };

  const handleMemory = (op) => {
    const val = Number(result);
    if (op === "MC") {
      setMemory(0);
      setHasMemory(false);
    } else if (op === "MR") {
      setExpr((e) => e + String(memory));
      setResult(String(memory));
    } else if (op === "MS" && Number.isFinite(val)) {
      setMemory(val);
      setHasMemory(true);
    } else if (op === "M+" && Number.isFinite(val)) {
      setMemory((m) => m + val);
      setHasMemory(true);
    } else if (op === "M-" && Number.isFinite(val)) {
      setMemory((m) => m - val);
      setHasMemory(true);
    }
  };

  const handleToken = (tok) => {
    if (tok === "C") {
      setExpr("");
      setResult("0");
    } else if (tok === "DEL") {
      setExpr((s) => s.slice(0, -1));
    } else if (tok === "=") {
      evalExpr();
    } else {
      setExpr((s) => s + tok);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Scientific Calculator"
      className="fixed bottom-4 right-2 sm:right-4 z-50 w-[340px] max-w-[calc(100vw-1rem)] bg-slate-900 text-white rounded-xl shadow-2xl border border-slate-700 overflow-hidden select-none"
    >
      <div className="px-3 py-2 bg-blue-900 flex items-center justify-between text-xs font-bold">
        <span className="flex items-center gap-1.5">
          <Calculator className="w-3.5 h-3.5" aria-hidden="true" /> Scientific Calculator (GATE)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDegMode((d) => !d)}
            className="px-2 py-0.5 rounded bg-blue-950 border border-blue-600 text-[10px] font-bold text-amber-300"
            title="Switch Degree / Radian mode"
            aria-label={`Switch angle mode, currently ${degMode ? "Degrees" : "Radians"}`}
          >
            {degMode ? "DEG" : "RAD"}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scientific calculator"
            className="hover:text-slate-200 p-0.5"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="p-3 space-y-2">
        <div className="bg-slate-950 border border-slate-700 rounded-lg p-2">
          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
            <span>{hasMemory ? `M = ${Number(memory.toFixed(6))}` : " "}</span>
            <span>{degMode ? "Degrees" : "Radians"}</span>
          </div>
          <input
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && evalExpr()}
            placeholder="0"
            className="w-full bg-transparent text-right font-mono text-xs text-slate-300 outline-none"
          />
          <div className="text-right font-mono text-lg font-bold text-emerald-400 truncate">{result}</div>
        </div>

        {/* Memory Row */}
        <div className="grid grid-cols-5 gap-1">
          {["MC", "MR", "MS", "M+", "M-"].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => handleMemory(m)}
              className="py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-sky-300"
            >
              {m}
            </button>
          ))}
        </div>

        {/* Scientific & Arithmetic Grid */}
        <div className="grid grid-cols-5 gap-1">
          {[
            { lbl: "sin", act: () => handleToken("sin(") },
            { lbl: "cos", act: () => handleToken("cos(") },
            { lbl: "tan", act: () => handleToken("tan(") },
            { lbl: "asin", act: () => handleToken("asin(") },
            { lbl: "acos", act: () => handleToken("acos(") },

            { lbl: "atan", act: () => handleToken("atan(") },
            { lbl: "ln", act: () => handleToken("ln(") },
            { lbl: "log10", act: () => handleToken("log10(") },
            { lbl: "log2", act: () => handleToken("log2(") },
            { lbl: "n!", act: () => applyUnary("fact") },

            { lbl: "x²", act: () => applyUnary("sq") },
            { lbl: "x³", act: () => applyUnary("cube") },
            { lbl: "1/x", act: () => applyUnary("inv") },
            { lbl: "eˣ", act: () => applyUnary("exp") },
            { lbl: "10ˣ", act: () => applyUnary("pow10") },

            { lbl: "(", act: () => handleToken("(") },
            { lbl: ")", act: () => handleToken(")") },
            { lbl: "√", act: () => handleToken("sqrt(") },
            { lbl: "xʸ", act: () => handleToken("^") },
            { lbl: "C", act: () => handleToken("C"), cls: "bg-rose-700 hover:bg-rose-600" },

            { lbl: "7", act: () => handleToken("7") },
            { lbl: "8", act: () => handleToken("8") },
            { lbl: "9", act: () => handleToken("9") },
            { lbl: "÷", act: () => handleToken("/") },
            { lbl: "DEL", act: () => handleToken("DEL"), cls: "bg-amber-700 hover:bg-amber-600" },

            { lbl: "4", act: () => handleToken("4") },
            { lbl: "5", act: () => handleToken("5") },
            { lbl: "6", act: () => handleToken("6") },
            { lbl: "×", act: () => handleToken("*") },
            { lbl: "π", act: () => handleToken("π") },

            { lbl: "1", act: () => handleToken("1") },
            { lbl: "2", act: () => handleToken("2") },
            { lbl: "3", act: () => handleToken("3") },
            { lbl: "−", act: () => handleToken("-") },
            { lbl: "e", act: () => handleToken("e") },

            { lbl: "0", act: () => handleToken("0") },
            { lbl: ".", act: () => handleToken(".") },
            { lbl: "±", act: () => applyUnary("neg") },
            { lbl: "+", act: () => handleToken("+") },
            { lbl: "=", act: () => handleToken("="), cls: "bg-emerald-600 hover:bg-emerald-500" },
          ].map((btn) => (
            <button
              key={btn.lbl}
              type="button"
              onClick={btn.act}
              className={`py-1.5 rounded text-xs font-semibold transition ${
                btn.cls || "bg-slate-800 hover:bg-slate-700 text-slate-100"
              }`}
            >
              {btn.lbl}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
