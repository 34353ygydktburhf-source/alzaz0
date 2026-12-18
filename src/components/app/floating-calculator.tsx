import {
  Calculator as CalcIcon,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Delete,
  History,
  Maximize2,
  Minus,
  Move,
  RotateCcw,
  Sliders,
  X,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "liv:floating-calc-state";

interface HistoryItem {
  id: string;
  expression: string;
  result: string;
  time: string;
}

// Custom event to toggle calculator from anywhere (e.g. header, shortcut)
export const TOGGLE_CALCULATOR_EVENT = "liv:toggle-calculator";
export function toggleGlobalCalculator(open?: boolean) {
  window.dispatchEvent(new CustomEvent(TOGGLE_CALCULATOR_EVENT, { detail: { open } }));
}

/**
 * Safely evaluates math expressions even if they contain Arabic digits or standard math operators.
 */
function evaluateMath(raw: string): number | null {
  if (!raw.trim()) return null;

  // Convert Arabic/Eastern digits to standard digits
  const standardDigits = raw
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString())
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/,/g, ".");

  // Remove notes/words to extract math tokens if the user typed text
  // Extract patterns like "10 + 20 * 5"
  const sanitized = standardDigits.replace(/[^0-9+\-*/().% ]/g, " ");

  // Handle percentages like "200 + 10%" => "200 + (200 * 0.10)" or "10%" => "0.1"
  const cleanTokens = sanitized.trim();
  if (!cleanTokens) return null;

  try {
    // Basic syntax validation to prevent dangerous eval
    if (/[^0-9+\-*/().% \t]/.test(cleanTokens)) return null;

    // Convert percentages: e.g. 50% -> (50/100)
    const exprWithPct = cleanTokens.replace(/(\d+(\.\d+)?)%/g, "($1/100)");

    // Safe recursive-descent math parser (CSP compatible)
    const val = safeEvalMath(exprWithPct);
    if (typeof val === "number" && Number.isFinite(val)) {
      return Math.round((val + Number.EPSILON) * 10000) / 10000;
    }
  } catch {
    return null;
  }
  return null;
}

function safeEvalMath(expr: string): number | null {
  const tokens: string[] = [];
  const re = /\d+(?:\.\d+)?|[+\-*/()]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(expr)) !== null) {
    tokens.push(match[0]);
  }
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parsePrimary = (): number => {
    const tok = peek();
    if (tok === undefined) throw new Error("Unexpected end");
    if (tok === "+") {
      consume();
      return parsePrimary();
    }
    if (tok === "-") {
      consume();
      return -parsePrimary();
    }
    if (tok === "(") {
      consume();
      const val = parseExpression();
      if (peek() !== ")") throw new Error("Missing )");
      consume();
      return val;
    }
    consume();
    const num = Number(tok);
    if (!Number.isFinite(num)) throw new Error("Invalid number");
    return num;
  };

  const parseTerm = (): number => {
    let left = parsePrimary();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parsePrimary();
      if (op === "*") left *= right;
      else left /= right;
    }
    return left;
  };

  const parseExpression = (): number => {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      if (op === "+") left += right;
      else left -= right;
    }
    return left;
  };

  const result = parseExpression();
  if (pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

export function FloatingCalculator() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [opacity, setOpacity] = useState(100); // 40 to 100
  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 24, y: 100 });
  const [expression, setExpression] = useState("");
  const [result, setResult] = useState<string>("0");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Restore state from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.isOpen === "boolean") setIsOpen(parsed.isOpen);
        if (typeof parsed.opacity === "number") setOpacity(parsed.opacity);
        if (parsed.position && typeof parsed.position.x === "number") {
          // Guard against out-of-screen positions
          const x = Math.min(
            Math.max(10, parsed.position.x),
            Math.max(10, window.innerWidth - 320),
          );
          const y = Math.min(
            Math.max(10, parsed.position.y),
            Math.max(10, window.innerHeight - 300),
          );
          setPosition({ x, y });
        }
        if (Array.isArray(parsed.history)) setHistory(parsed.history.slice(0, 20));
        if (typeof parsed.expression === "string") setExpression(parsed.expression);
      }
    } catch {
      // ignore
    }
  }, []);

  // Persist state
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          isOpen,
          opacity,
          position,
          history,
          expression,
        }),
      );
    } catch {
      // ignore
    }
  }, [isOpen, opacity, position, history, expression]);

  // Listen for global toggle events and keyboard shortcuts (Alt+C)
  useEffect(() => {
    const handleToggle = (e: Event) => {
      const customEvent = e as CustomEvent<{ open?: boolean }>;
      if (customEvent.detail && typeof customEvent.detail.open === "boolean") {
        setIsOpen(customEvent.detail.open);
      } else {
        setIsOpen((prev) => !prev);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt + C (or Alt + Calculator shortcut)
      if (e.altKey && (e.key === "c" || e.key === "C" || e.key === "ؤ")) {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    window.addEventListener(TOGGLE_CALCULATOR_EVENT, handleToggle);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener(TOGGLE_CALCULATOR_EVENT, handleToggle);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Real-time evaluation as expression changes
  useEffect(() => {
    if (!expression.trim()) {
      setResult("0");
      return;
    }
    const val = evaluateMath(expression);
    if (val !== null) {
      setResult(String(val));
    }
  }, [expression]);

  // Dragging logic
  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    isDraggingRef.current = true;
    dragOffsetRef.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    };
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  };

  const handleMouseMove = (e: MouseEvent) => {
    if (!isDraggingRef.current) return;
    const newX = Math.min(
      Math.max(10, e.clientX - dragOffsetRef.current.x),
      window.innerWidth - 300,
    );
    const newY = Math.min(
      Math.max(10, e.clientY - dragOffsetRef.current.y),
      window.innerHeight - 200,
    );
    setPosition({ x: newX, y: newY });
  };

  const handleMouseUp = () => {
    isDraggingRef.current = false;
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);
  };

  const appendToken = (token: string) => {
    setExpression((prev) => prev + token);
    inputRef.current?.focus();
  };

  const clearAll = () => {
    setExpression("");
    setResult("0");
    inputRef.current?.focus();
  };

  const backspace = () => {
    setExpression((prev) => prev.slice(0, -1));
    inputRef.current?.focus();
  };

  const commitCalculation = () => {
    const val = evaluateMath(expression);
    if (val !== null && expression.trim()) {
      const resStr = String(val);
      setResult(resStr);
      const newHist: HistoryItem = {
        id: "calc-" + Date.now(),
        expression: expression.trim(),
        result: resStr,
        time: new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }),
      };
      setHistory((prev) => [newHist, ...prev.slice(0, 19)]);
      setExpression(resStr);
    }
  };

  const handleCopyResult = async () => {
    try {
      await navigator.clipboard.writeText(result);
      toast.success(`تم نسخ الناتج: ${result}`);
    } catch {
      toast.error("تعذر النسخ إلى الحافظة");
    }
  };

  const handleCopyFull = async () => {
    try {
      const full = `${expression} = ${result}`;
      await navigator.clipboard.writeText(full);
      toast.success("تم نسخ العملية بالكامل");
    } catch {
      toast.error("تعذر النسخ إلى الحافظة");
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setExpression((prev) => prev + text);
        toast.info("تم لصق النص في الآلة الحاسبة");
      }
    } catch {
      toast.error("تعذر قراءة الحافظة، يرجى اللصق يدوياً عبر Ctrl+V");
    }
  };

  if (!isOpen) return null;

  const effectiveOpacity = isHovered || isFocused ? 1 : Math.max(0.4, Math.min(1, opacity / 100));

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false);
        }
      }}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        opacity: effectiveOpacity,
      }}
      className={cn(
        "fixed z-50 select-none shadow-2xl transition-opacity duration-200",
        "backdrop-blur-xl border rounded-2xl bg-surface/95 border-border/80 text-foreground",
        isMinimized ? "w-64" : "w-84 sm:w-92",
      )}
    >
      {/* ── Header Bar (Draggable handle) ── */}
      <div
        onMouseDown={handleMouseDown}
        className="flex cursor-move items-center justify-between border-b border-border/60 px-3.5 py-2.5 bg-surface-subtle/50 rounded-t-2xl"
      >
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <CalcIcon className="size-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-foreground block leading-tight">
              آلة حاسبة ذكية
            </span>
            <span className="text-[10px] text-muted-foreground">Alt + C</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            onClick={() => setShowSettings((s) => !s)}
            title="إعدادات الشفافية"
          >
            <Sliders className="size-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            onClick={() => setShowHistory((h) => !h)}
            title="سجل العمليات"
          >
            <History className="size-3.5" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            onClick={() => setIsMinimized((m) => !m)}
            title={isMinimized ? "استعادة الحجم" : "تصغير"}
          >
            {isMinimized ? <Maximize2 className="size-3.5" /> : <Minus className="size-3.5" />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-destructive hover:bg-destructive/15"
            onClick={() => setIsOpen(false)}
            title="إغلاق (Alt+C)"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* ── Settings Panel (Opacity slider) ── */}
      {showSettings && (
        <div className="border-b border-border/60 bg-surface/90 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted-foreground">درجة الشفافية:</span>
            <span className="font-mono font-bold text-primary">{opacity}%</span>
          </div>
          <input
            type="range"
            min="30"
            max="100"
            step="5"
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="w-full accent-primary h-1.5 bg-border rounded-lg cursor-pointer"
          />
          <div className="flex justify-between gap-1 pt-1">
            {[40, 60, 80, 100].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setOpacity(v)}
                className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-bold border transition",
                  opacity === v
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border bg-surface-subtle hover:bg-surface text-muted-foreground",
                )}
              >
                {v}%
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── History Panel ── */}
      {showHistory && (
        <div className="border-b border-border/60 bg-surface/95 max-h-48 overflow-y-auto p-2 space-y-1.5 text-xs scrollbar-thin">
          <div className="flex items-center justify-between px-1.5 py-1 text-[11px] text-muted-foreground font-semibold">
            <span>سجل العمليات السابقة ({history.length})</span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-destructive hover:underline text-[10px]"
              >
                مسح السجل
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="text-center py-4 text-muted-foreground text-[11px]">
              لا توجد عمليات سابقة
            </p>
          ) : (
            history.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  setExpression(item.expression);
                  setResult(item.result);
                }}
                className="group flex items-center justify-between rounded-lg border border-border/50 bg-surface-subtle px-2.5 py-1.5 hover:border-primary/50 cursor-pointer transition"
              >
                <div className="min-w-0">
                  <p className="truncate text-foreground font-mono text-[11px]">
                    {item.expression}
                  </p>
                  <span className="text-[9px] text-muted-foreground">{item.time}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-primary font-mono num">{item.result}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigator.clipboard.writeText(item.result);
                      toast.success(`تم نسخ: ${item.result}`);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:text-primary transition"
                    title="نسخ الناتج"
                  >
                    <Copy className="size-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ── Main Display & Controls (Hidden when minimized) ── */}
      {!isMinimized && (
        <div className="p-3 space-y-3">
          {/* Expression & Result Display Box */}
          <div className="rounded-xl border border-border/80 bg-surface-subtle/80 p-3 space-y-1 shadow-inner">
            <div className="flex items-center justify-between text-muted-foreground text-[11px]">
              <span className="font-medium">المعادلة / ملاحظات:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePaste}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold hover:bg-surface hover:text-foreground text-muted-foreground border border-border/40"
                  title="لصق من الحافظة"
                >
                  <Clipboard className="size-2.5" /> لصق
                </button>
                <button
                  type="button"
                  onClick={handleCopyFull}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold hover:bg-surface hover:text-foreground text-muted-foreground border border-border/40"
                  title="نسخ المعادلة كاملة مع الناتج"
                >
                  <Copy className="size-2.5" /> نسخ المعادلة
                </button>
              </div>
            </div>

            {/* Editable expression input allowing words, notes, and numbers */}
            <input
              ref={inputRef}
              type="text"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitCalculation();
                } else if (e.key === "Escape") {
                  clearAll();
                }
              }}
              placeholder="اكتب أرقام أو كلمات مثل: 15 * 20…"
              className="w-full bg-transparent font-mono text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
              dir="ltr"
            />

            {/* Live Computed Result */}
            <div className="flex items-center justify-between pt-1 border-t border-border/40">
              <span className="text-xs text-muted-foreground font-semibold">الناتج:</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xl font-black text-primary num tracking-tight">
                  {result}
                </span>
                <button
                  type="button"
                  onClick={handleCopyResult}
                  className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition shadow-2xs"
                  title="نسخ الناتج فقط"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Keypad Grid */}
          <div className="grid grid-cols-4 gap-1.5 text-xs font-bold">
            {/* Row 1 */}
            <button
              type="button"
              onClick={clearAll}
              className="rounded-xl border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive hover:text-destructive-foreground py-2.5 transition active:scale-95"
            >
              C
            </button>
            <button
              type="button"
              onClick={() => appendToken("(")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95"
            >
              (
            </button>
            <button
              type="button"
              onClick={() => appendToken(")")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95"
            >
              )
            </button>
            <button
              type="button"
              onClick={() => appendToken(" / ")}
              className="rounded-xl border border-primary/20 bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground py-2.5 transition active:scale-95"
            >
              ÷
            </button>

            {/* Row 2 */}
            <button
              type="button"
              onClick={() => appendToken("7")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              7
            </button>
            <button
              type="button"
              onClick={() => appendToken("8")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              8
            </button>
            <button
              type="button"
              onClick={() => appendToken("9")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              9
            </button>
            <button
              type="button"
              onClick={() => appendToken(" * ")}
              className="rounded-xl border border-primary/20 bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground py-2.5 transition active:scale-95"
            >
              ×
            </button>

            {/* Row 3 */}
            <button
              type="button"
              onClick={() => appendToken("4")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              4
            </button>
            <button
              type="button"
              onClick={() => appendToken("5")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              5
            </button>
            <button
              type="button"
              onClick={() => appendToken("6")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              6
            </button>
            <button
              type="button"
              onClick={() => appendToken(" - ")}
              className="rounded-xl border border-primary/20 bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground py-2.5 transition active:scale-95"
            >
              −
            </button>

            {/* Row 4 */}
            <button
              type="button"
              onClick={() => appendToken("1")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              1
            </button>
            <button
              type="button"
              onClick={() => appendToken("2")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              2
            </button>
            <button
              type="button"
              onClick={() => appendToken("3")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              3
            </button>
            <button
              type="button"
              onClick={() => appendToken(" + ")}
              className="rounded-xl border border-primary/20 bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground py-2.5 transition active:scale-95"
            >
              +
            </button>

            {/* Row 5 */}
            <button
              type="button"
              onClick={() => appendToken("0")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => appendToken(".")}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 text-sm"
            >
              .
            </button>
            <button
              type="button"
              onClick={backspace}
              className="rounded-xl border border-border bg-surface hover:bg-surface-subtle py-2.5 transition active:scale-95 flex items-center justify-center text-muted-foreground hover:text-foreground"
              title="حذف آخر خانة"
            >
              <Delete className="size-4" />
            </button>
            <button
              type="button"
              onClick={commitCalculation}
              className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 py-2.5 transition active:scale-95 text-base font-black shadow-xs"
            >
              =
            </button>
          </div>
        </div>
      )}

      {/* Minimized compact row */}
      {isMinimized && (
        <div className="flex items-center justify-between p-2.5">
          <span className="font-mono text-sm font-bold text-primary num">{result}</span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-primary hover:bg-primary/10"
              onClick={handleCopyResult}
              title="نسخ الناتج"
            >
              <Copy className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-muted-foreground hover:text-foreground"
              onClick={() => setIsMinimized(false)}
              title="استعادة"
            >
              <Maximize2 className="size-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
