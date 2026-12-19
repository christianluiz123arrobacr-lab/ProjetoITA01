import { loadPdfUnicodeFont } from "./questionPdfUnicodeFont";
import { logPdfStage } from "./questionPdfDiagnostics";
import { QuestionPdfError } from "./questionPdfErrors";
import type { Question } from "@/types/question";
import { normalizeMathSource, renderMathToMathMl } from "./mathRendering";
import { buildPdfFileName, chunkAnswers, fitPdfImage, getQuestionPdfTags, QUESTION_PDF_LAYOUT } from "./questionPdfLayout";
import { buildQuestionRichContent, groupRichQuestionContent, parseRichQuestionText, serializeRichQuestionText } from "./richQuestionContent";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 44;
const CONTENT_TOP = 82;
const CONTENT_BOTTOM = 790;
const NAVY = "#082a4f";
const CYAN = "#16b8cf";
const BODY = "#172033";
const IVORY = "#fffdf4";

type PdfTextSegment = { kind: "text" | "math"; value: string; display: boolean };
type MathTree = { tag: string; text: string; children: MathTree[] };
type MathBox = { width: number; height: number; baseline: number; draw: (pdf: VectorPdf, x: number, top: number, color: string) => void };
type PdfImage = { bytes: Uint8Array; width: number; height: number };
type Page = { commands: string[]; images: Set<number> };

const PDF_MATH_CACHE = new Map<string, MathBox>();
const enc = new TextEncoder();
const concat = (parts: Uint8Array[]) => {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
};

function rgb(hex: string) {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map(char => char + char).join("") : value;
  return [0, 2, 4].map(index => Number.parseInt(full.slice(index, index + 2), 16) / 255).map(value => value.toFixed(3)).join(" ");
}

// WinAnsi is Windows-1252, not a direct truncation of Unicode to one byte.
const winAnsiExtras = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
function winAnsiCode(char: string) {
  const code = char.codePointAt(0)!;
  if (code === 10 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) return code;
  const index = winAnsiExtras.indexOf(char);
  return index >= 0 && !/^[\u0080-\u009f]$/.test(char) ? index + 128 : undefined;
}
function pdfString(value: string, rawBytes = false) {
  return `(${Array.from(value).map(char => {
    const code = rawBytes ? char.charCodeAt(0) : winAnsiCode(char);
    if (code === undefined || code > 255) throw new Error(`Caractere sem codificação PDF: ${char}`);
    if (char === "(" || char === ")" || char === "\\") return `\\${char}`;
    if (code === 10) return "\\n";
    if (code >= 32 && code <= 126) return char;
    return `\\${code.toString(8).padStart(3, "0")}`;
  }).join("")})`;
}

function pdfUnicode(value: string) {
  const bytes = [0xfe, 0xff];
  for (let i = 0; i < value.length; i++) { const code = value.charCodeAt(i); bytes.push(code >> 8, code & 255); }
  return `<${bytes.map(byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}>`;
}

const greekSymbolMap: Record<string, string> = {
  "α": "a", "β": "b", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "h", "θ": "q", "ι": "i", "κ": "k", "λ": "l", "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "τ": "t", "υ": "u", "φ": "f", "χ": "c", "ψ": "y", "ω": "w",
  "Γ": "G", "Δ": "D", "Θ": "Q", "Λ": "L", "Ξ": "X", "Π": "P", "Σ": "S", "Φ": "F", "Ψ": "Y", "Ω": "W", "∑": "å", "∏": "Õ", "∞": "¥", "±": "±", "×": "´", "≤": "£", "≥": "³", "≠": "¹", "∈": "Î", "∉": "Ï", "√": "Ö", "→": "®", "−": "-", "′": "¢", "·": "×",
};

// Widths from Adobe's Helvetica/Helvetica-Bold AFM files, in 1/1000 em. PDF's
// built-in Type1 fonts use these exact metrics, so wrapping and drawing share a
// single source of truth instead of relying on a visual approximation.
const HELVETICA_WIDTHS: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, "$": 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  "{": 334, "|": 260, "}": 334, "~": 584,
};
const HELVETICA_BOLD_WIDTHS: Record<string, number> = {
  ...HELVETICA_WIDTHS, "!": 333, '"': 474, "#": 556, "%": 889, "&": 722, "'": 238, "(": 333, ")": 333, "*": 389, ",": 278, "-": 333, ".": 278, "/": 278, ":": 333, ";": 333, "?": 611, "@": 975,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
};

// Drawing advances use the actual base-font metrics between font runs only.
// Wrapping, line heights and pagination continue using textWidth unchanged.
const SYMBOL_WIDTHS: Record<number, number> = {"32":250,"33":333,"34":713,"35":500,"36":549,"37":833,"38":778,"39":439,"40":333,"41":333,"42":500,"43":549,"44":250,"45":549,"46":250,"47":278,"48":500,"49":500,"50":500,"51":500,"52":500,"53":500,"54":500,"55":500,"56":500,"57":500,"58":278,"59":278,"60":549,"61":549,"62":549,"63":444,"64":549,"65":722,"66":667,"67":722,"68":612,"69":611,"70":763,"71":603,"72":722,"73":333,"74":631,"75":722,"76":686,"77":889,"78":722,"79":722,"80":768,"81":741,"82":556,"83":592,"84":611,"85":690,"86":439,"87":768,"88":645,"89":795,"90":611,"91":333,"92":863,"93":333,"94":658,"95":500,"96":500,"97":631,"98":549,"99":549,"100":494,"101":439,"102":521,"103":411,"104":603,"105":329,"106":603,"107":549,"108":549,"109":576,"110":521,"111":549,"112":549,"113":521,"114":549,"115":603,"116":439,"117":576,"118":713,"119":686,"120":493,"121":686,"122":494,"123":480,"124":200,"125":480,"126":549,"160":750,"161":620,"162":247,"163":549,"164":167,"165":713,"166":500,"167":753,"168":753,"169":753,"170":753,"171":1042,"172":987,"173":603,"174":987,"175":603,"176":400,"177":549,"178":411,"179":549,"180":549,"181":713,"182":494,"183":460,"184":549,"185":549,"186":549,"187":549,"188":1000,"189":603,"190":1000,"191":658,"192":823,"193":686,"194":795,"195":987,"196":768,"197":768,"198":823,"199":768,"200":768,"201":713,"202":713,"203":713,"204":713,"205":713,"206":713,"207":713,"208":768,"209":713,"210":790,"211":790,"212":890,"213":823,"214":549,"215":250,"216":713,"217":603,"218":603,"219":1042,"220":987,"221":603,"222":987,"223":603,"224":494,"225":329,"226":790,"227":790,"228":786,"229":713,"230":384,"231":384,"232":384,"233":384,"234":384,"235":384,"236":494,"237":494,"238":494,"239":494,"241":329,"242":274,"243":686,"244":686,"245":686,"246":384,"247":384,"248":384,"249":384,"250":384,"251":384,"252":494,"253":494,"254":494};
const WINANSI_DRAW_WIDTHS: Record<number, number>[] = [{"128":556,"129":350,"130":222,"131":556,"132":333,"133":1000,"134":556,"135":556,"136":333,"137":1000,"138":667,"139":333,"140":1000,"141":350,"142":611,"143":350,"144":350,"145":222,"146":222,"147":333,"148":333,"149":350,"150":556,"151":1000,"152":333,"153":1000,"154":500,"155":333,"156":944,"157":350,"158":500,"159":667,"160":278,"161":333,"162":556,"163":556,"164":556,"165":556,"166":260,"167":556,"168":333,"169":737,"170":370,"171":556,"172":584,"173":333,"174":737,"175":333,"176":400,"177":584,"178":333,"179":333,"180":333,"181":556,"182":537,"183":278,"184":333,"185":333,"186":365,"187":556,"188":834,"189":834,"190":834,"191":611,"192":667,"193":667,"194":667,"195":667,"196":667,"197":667,"198":1000,"199":722,"200":667,"201":667,"202":667,"203":667,"204":278,"205":278,"206":278,"207":278,"208":722,"209":722,"210":778,"211":778,"212":778,"213":778,"214":778,"215":584,"216":778,"217":722,"218":722,"219":722,"220":722,"221":667,"222":667,"223":611,"224":556,"225":556,"226":556,"227":556,"228":556,"229":556,"230":889,"231":500,"232":556,"233":556,"234":556,"235":556,"236":278,"237":278,"238":278,"239":278,"240":556,"241":556,"242":556,"243":556,"244":556,"245":556,"246":556,"247":584,"248":611,"249":556,"250":556,"251":556,"252":556,"253":500,"254":556,"255":500},{"128":556,"129":350,"130":278,"131":556,"132":500,"133":1000,"134":556,"135":556,"136":333,"137":1000,"138":667,"139":333,"140":1000,"141":350,"142":611,"143":350,"144":350,"145":278,"146":278,"147":500,"148":500,"149":350,"150":556,"151":1000,"152":333,"153":1000,"154":556,"155":333,"156":944,"157":350,"158":500,"159":667,"160":278,"161":333,"162":556,"163":556,"164":556,"165":556,"166":280,"167":556,"168":333,"169":737,"170":370,"171":556,"172":584,"173":333,"174":737,"175":333,"176":400,"177":584,"178":333,"179":333,"180":333,"181":611,"182":556,"183":278,"184":333,"185":333,"186":365,"187":556,"188":834,"189":834,"190":834,"191":611,"192":722,"193":722,"194":722,"195":722,"196":722,"197":722,"198":1000,"199":722,"200":667,"201":667,"202":667,"203":667,"204":278,"205":278,"206":278,"207":278,"208":722,"209":722,"210":778,"211":778,"212":778,"213":778,"214":778,"215":584,"216":778,"217":722,"218":722,"219":722,"220":722,"221":667,"222":667,"223":611,"224":556,"225":556,"226":556,"227":556,"228":556,"229":556,"230":889,"231":556,"232":556,"233":556,"234":556,"235":556,"236":278,"237":278,"238":278,"239":278,"240":611,"241":611,"242":611,"243":611,"244":611,"245":611,"246":611,"247":584,"248":611,"249":611,"250":611,"251":611,"252":611,"253":556,"254":611,"255":556}];
function drawnTextWidth(value: string, size: number, bold: boolean) {
  return Array.from(value).reduce((sum, char) => sum + (WINANSI_DRAW_WIDTHS[bold ? 1 : 0][winAnsiCode(char)!] ?? textWidth(char, 1000, bold)) * size / 1000, 0);
}

function winAnsiBaseCharacter(char: string) {
  return char.normalize("NFD").replace(/[\u0300-\u036f]/g, "").charAt(0) || "?";
}

export function wrapQuestionCode(code: string | undefined, width: number, measure: (value: string) => number): string[] {
  if (!code?.trim()) return [];
  const lines: string[] = [];
  let line = "Código: ";
  for (const char of code.trim().replace(/[\r\n\t]+/g, " ")) {
    if (measure(line + char) > width && line) { lines.push(line); line = ""; }
    line += char;
  }
  if (line) lines.push(line);
  return lines;
}

export function textWidth(value: string, size: number, bold = false) {
  const widths = bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  return Array.from(value).reduce((sum, char) => sum + (widths[char] ?? widths[winAnsiBaseCharacter(char)] ?? 556) * size / 1000, 0);
}

function svgAttributes(source: string) {
  return Object.fromEntries(Array.from(source.matchAll(/([\w-]+)="([^"]*)"/g), match => [match[1], match[2]]));
}

function averageHex(first: string, last: string) {
  const channels = [0, 2, 4].map(index => Math.round((Number.parseInt(first.slice(index + 1, index + 3), 16) + Number.parseInt(last.slice(index + 1, index + 3), 16)) / 2));
  return `#${channels.map(value => value.toString(16).padStart(2, "0")).join("")}`;
}

function svgPathToPdf(path: string) {
  const tokens = path.match(/[MmLlHhVvZz]|-?\d+(?:\.\d+)?/g) ?? []; let command = ""; let x = 0; let y = 0; let startX = 0; let startY = 0; const output: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (/^[MmLlHhVvZz]$/.test(token)) { command = token; index += 1; if (/^[Zz]$/.test(command)) { output.push("h"); x = startX; y = startY; } continue; }
    if (command === "H" || command === "h") { x = command === "h" ? x + Number(token) : Number(token); index += 1; output.push(`${x} ${y} l`); continue; }
    if (command === "V" || command === "v") { y = command === "v" ? y + Number(token) : Number(token); index += 1; output.push(`${x} ${y} l`); continue; }
    const nextX = Number(token); const nextY = Number(tokens[index + 1]); index += 2; const relative = command === command.toLowerCase(); x = relative ? x + nextX : nextX; y = relative ? y + nextY : nextY;
    if (command === "M" || command === "m") { output.push(`${x} ${y} m`); startX = x; startY = y; command = command === "m" ? "l" : "L"; } else output.push(`${x} ${y} l`);
  }
  return output.join(" ");
}

/** Converts the real public brand SVG into a reusable vector PDF form. */
export function buildPdfLogoForm(svg: string) {
  if (!/<svg\b/.test(svg)) throw new Error("Logo SVG do Projeto Vetor inválido.");
  const gradients = new Map<string, string>();
  for (const match of Array.from(svg.matchAll(/<(?:linearGradient|radialGradient)\b([^>]*)>([\s\S]*?)<\/(?:linearGradient|radialGradient)>/g))) {
    const id = svgAttributes(match[1]).id; const colors = Array.from(match[2].matchAll(/stop-color="(#[0-9a-fA-F]{6})"/g)).map(item => item[1]);
    if (id && colors.length) gradients.set(id, averageHex(colors[0], colors.at(-1)!));
  }
  const color = (value = "#000000") => value.startsWith("url(#") ? gradients.get(value.slice(5, -1)) ?? "#000000" : value;
  const commands = ["q 1 0 0 -1 0 512 cm"];
  for (const match of Array.from(svg.matchAll(/<(circle|path|text)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g))) {
    const [, tag, raw, body = ""] = match; const attrs = svgAttributes(raw); const fill = attrs.fill && attrs.fill !== "none" ? `${rgb(color(attrs.fill))} rg` : ""; const stroke = attrs.stroke && attrs.stroke !== "none" ? `${rgb(color(attrs.stroke))} RG ${Number(attrs["stroke-width"] || 1)} w` : "";
    if (tag === "circle") {
      const cx = Number(attrs.cx); const cy = Number(attrs.cy); const radius = Number(attrs.r); const k = radius * 0.5522847498;
      commands.push(`${fill} ${stroke} ${cx + radius} ${cy} m ${cx + radius} ${cy + k} ${cx + k} ${cy + radius} ${cx} ${cy + radius} c ${cx - k} ${cy + radius} ${cx - radius} ${cy + k} ${cx - radius} ${cy} c ${cx - radius} ${cy - k} ${cx - k} ${cy - radius} ${cx} ${cy - radius} c ${cx + k} ${cy - radius} ${cx + radius} ${cy - k} ${cx + radius} ${cy} c ${fill && stroke ? "B" : fill ? "f" : "S"}`);
    } else if (tag === "path") commands.push(`${fill} ${stroke} ${svgPathToPdf(attrs.d || "")} ${fill && stroke ? "B" : fill ? "f" : "S"}`);
    else {
      const size = Number(attrs["font-size"] || 12); const spacing = Number(attrs["letter-spacing"] || 0); const value = body.replace(/<[^>]+>/g, "").trim(); let x = Number(attrs.x || 0); if (attrs["text-anchor"] === "middle") x -= (textWidth(value, size, true) + Math.max(0, value.length - 1) * spacing) / 2;
      commands.push(`q 1 0 0 -1 0 0 cm BT /FB ${size} Tf ${spacing} Tc ${fill} 1 0 0 1 ${x} ${-Number(attrs.y || 0)} Tm ${pdfString(value)} Tj ET Q`);
    }
  }
  commands.push("Q"); return commands.join("\n");
}

export class VectorPdf {
  pages: Page[] = [];
  images: PdfImage[] = [];
  private unicodeChars = new Map<string, number>();
  private unicodeRuns: { marker: string; char: string; width: number }[] = [];
  page!: Page;
  constructor(private readonly logoForm: string) {}

  addPage() { this.page = { commands: [], images: new Set() }; this.pages.push(this.page); }
  command(value: string) { this.page.commands.push(value); }
  text(value: string, x: number, top: number, size = 10.5, bold = false, color = BODY, symbol = false) {
    if (!value) return;
    if (!symbol && Array.from(value).some(char => winAnsiCode(char) === undefined)) {
      let cursor = x; let buffer = "";
      const flush = () => { if (buffer) { this.text(buffer, cursor, top, size, bold, color); cursor += drawnTextWidth(buffer, size, bold); buffer = ""; } };
      for (const char of value) {
        if (winAnsiCode(char) !== undefined) { buffer += char; continue; }
        flush();
        const mapped = greekSymbolMap[char];
        this.command(`/Span << /ActualText ${pdfUnicode(char)} >> BDC`);
        if (mapped) this.symbolText(mapped, cursor, top, size, color, textWidth(char, size, bold));
        else this.unicodeText(char, cursor, top, size, bold, color);
        this.command("EMC");
        cursor += textWidth(char, size, bold);
      }
      flush(); return;
    }
    this.command(`BT /${symbol ? "FS" : bold ? "FB" : "FR"} ${size.toFixed(2)} Tf ${rgb(color)} rg 1 0 0 1 ${x.toFixed(2)} ${(PAGE_HEIGHT - top).toFixed(2)} Tm ${pdfString(value, symbol)} Tj ET`);
  }
  private symbolText(mapped: string, x: number, top: number, size: number, color: string, advance: number) {
    const width = SYMBOL_WIDTHS[mapped.charCodeAt(0)];
    this.command(`q BT ${(advance / (width * size / 1000) * 100).toFixed(5)} Tz ET`);
    this.text(mapped, x, top, size, false, color, true);
    this.command("Q");
  }
  private unicodeText(char: string, x: number, top: number, size: number, bold: boolean, color: string) {
    let cid = this.unicodeChars.get(char);
    if (cid === undefined) { cid = this.unicodeChars.size + 1; this.unicodeChars.set(char, cid); }
    const marker = `__unicode_scale_${this.unicodeRuns.length}__`;
    this.unicodeRuns.push({ marker, char, width: textWidth(char, 1000, bold) });
    this.command(`q BT /FU ${size.toFixed(2)} Tf ${marker} Tz ${rgb(color)} rg 1 0 0 1 ${x.toFixed(2)} ${(PAGE_HEIGHT - top).toFixed(2)} Tm <${cid.toString(16).padStart(4, "0")}> Tj ET Q`);
  }
  mixedText(value: string, x: number, top: number, size: number, color: string) {
    let cursor = x; let buffer = "";
    const flush = () => { if (buffer) { this.text(buffer, cursor, top, size, false, color); cursor += textWidth(buffer, size); buffer = ""; } };
    for (const char of value) {
      const mapped = greekSymbolMap[char];
      if (mapped) {
        flush(); this.command(`/Span << /ActualText ${pdfUnicode(char)} >> BDC`);
        this.symbolText(mapped, cursor, top, size, color, size * 0.6); this.command("EMC"); cursor += size * 0.6;
      } else buffer += char;
    }
    flush();
  }
  line(x1: number, top1: number, x2: number, top2: number, color = BODY, width = 0.7) {
    this.command(`${rgb(color)} RG ${width.toFixed(2)} w ${x1.toFixed(2)} ${(PAGE_HEIGHT - top1).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_HEIGHT - top2).toFixed(2)} l S`);
  }
  rect(x: number, top: number, width: number, height: number, color: string) {
    this.command(`${rgb(color)} rg ${x.toFixed(2)} ${(PAGE_HEIGHT - top - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`);
  }
  watermark() {
    this.logo(139, 294, 318, 318, true);
  }
  logo(x: number, top: number, width: number, height = width, translucent = false) {
    this.command(`q${translucent ? " /GS1 gs" : ""} ${(width / 512).toFixed(5)} 0 0 ${(height / 512).toFixed(5)} ${x.toFixed(2)} ${(PAGE_HEIGHT - top - height).toFixed(2)} cm /Logo Do Q`);
  }
  addImage(image: PdfImage, x: number, top: number, width: number, height: number) {
    const index = this.images.push(image) - 1;
    this.page.images.add(index);
    this.command(`q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${(PAGE_HEIGHT - top - height).toFixed(2)} cm /Im${index} Do Q`);
  }
  async blob(subject: string, onFontLoaded?: (durationMs: number, error?: unknown) => void) {
    const fontStarted = performance.now();
    let unicodeFont: Awaited<ReturnType<typeof loadPdfUnicodeFont>> | null;
    try { unicodeFont = this.unicodeChars.size ? await loadPdfUnicodeFont() : null; }
    catch (error) { onFontLoaded?.(performance.now() - fontStarted, error); throw error; }
    onFontLoaded?.(performance.now() - fontStarted);
    const unicodeGlyphs = Array.from(this.unicodeChars, ([char, cid]) => ({ char, cid, ...unicodeFont!.glyph(char) }));
    const objects: Uint8Array[] = [];
    const put = (id: number, value: string | Uint8Array) => { objects[id - 1] = typeof value === "string" ? enc.encode(value) : value; };
    put(1, "<< /Type /Catalog /Pages 2 0 R >>");
    put(3, `<< /Title ${pdfUnicode("Projeto Vetor - Lista personalizada de questões")} /Author ${pdfUnicode("Projeto Vetor")} /Subject ${pdfUnicode(subject)} >>`);
    put(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    put(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    put(6, "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>");
    put(7, "<< /Type /ExtGState /ca 0.055 /CA 0.055 >>");
    put(8, `<< /Type /XObject /Subtype /Form /BBox [0 0 512 512] /Resources << /Font << /FB 5 0 R >> >> /Length ${enc.encode(this.logoForm).length} >>\nstream\n${this.logoForm}\nendstream`);
    const imageStart = 9;
    this.images.forEach((image, index) => {
      const header = enc.encode(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`);
      put(imageStart + index, concat([header, image.bytes, enc.encode("\nendstream")]));
    });
    let pageStart = imageStart + this.images.length;
    const streamObject = (id: number, bytes: Uint8Array, extra = "") => put(id, concat([enc.encode(`<< /Length ${bytes.length} ${extra} >>\nstream\n`), bytes, enc.encode("\nendstream")]));
    const cmap = (entries: string[], bytes: number) => enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Unicode def /CMapType 2 def 1 begincodespacerange <${"00".repeat(bytes)}> <${"ff".repeat(bytes)}> endcodespacerange\n${Array.from({ length: Math.ceil(entries.length / 100) }, (_, i) => { const batch = entries.slice(i * 100, i * 100 + 100); return `${batch.length} beginbfchar\n${batch.join("\n")}\nendbfchar`; }).join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`);
    // Symbol has its own encoding; map the visible glyphs back to Unicode.
    const symbolCmapId = pageStart++;
    const symbolEntries = new Map<string, string>();
    for (const [char, byte] of Object.entries(greekSymbolMap)) if (!symbolEntries.has(byte)) symbolEntries.set(byte, char);
    streamObject(symbolCmapId, cmap(Array.from(symbolEntries, ([byte, char]) => `<${byte.charCodeAt(0).toString(16).padStart(2, "0")}> ${pdfUnicode(char).replace("FEFF", "")}`), 1));
    put(6, `<< /Type /Font /Subtype /Type1 /BaseFont /Symbol /ToUnicode ${symbolCmapId} 0 R >>`);
    let unicodeResource = "";
    if (unicodeFont) {
      const fontId = pageStart; const descendantId = pageStart + 1; const descriptorId = pageStart + 2;
      const fileId = pageStart + 3; const mapId = pageStart + 4; const cmapId = pageStart + 5; pageStart += 6;
      unicodeResource = `/FU ${fontId} 0 R`;
      put(fontId, `<< /Type /Font /Subtype /Type0 /BaseFont /DejaVuSans /Encoding /Identity-H /DescendantFonts [${descendantId} 0 R] /ToUnicode ${cmapId} 0 R >>`);
      put(descendantId, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /DejaVuSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /CIDToGIDMap ${mapId} 0 R /W [1 [${unicodeGlyphs.map(g => g.width.toFixed(4)).join(" ")}]] >>`);
      put(descriptorId, `<< /Type /FontDescriptor /FontName /DejaVuSans /Flags 32 /FontBBox [-1021 -463 1793 1233] /ItalicAngle 0 /Ascent 928 /Descent -236 /CapHeight 729 /StemV 80 /FontFile2 ${fileId} 0 R >>`);
      streamObject(fileId, unicodeFont.bytes, `/Length1 ${unicodeFont.bytes.length}`);
      const gids = new Uint8Array((unicodeGlyphs.length + 1) * 2);
      for (const glyph of unicodeGlyphs) { gids[glyph.cid * 2] = glyph.id >> 8; gids[glyph.cid * 2 + 1] = glyph.id & 255; }
      streamObject(mapId, gids);
      streamObject(cmapId, cmap(unicodeGlyphs.map(g => `<${g.cid.toString(16).padStart(4, "0")}> ${pdfUnicode(g.char).replace("FEFF", "")}`), 2));
    }
    const scales = new Map(this.unicodeRuns.map(run => [run.marker, (unicodeFont!.glyph(run.char).width ? run.width / unicodeFont!.glyph(run.char).width * 100 : 100).toFixed(5)]));
    const pageIds: number[] = [];
    this.pages.forEach((page, index) => {
      const contentId = pageStart + index * 2;
      const pageId = contentId + 1; pageIds.push(pageId);
      const stream = page.commands.join("\n").replace(/__unicode_scale_\d+__/g, marker => scales.get(marker)!);
      put(contentId, `<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}\nendstream`);
      const xObjects = Array.from(page.images).map(image => `/Im${image} ${imageStart + image} 0 R`).join(" ");
      put(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /FR 4 0 R /FB 5 0 R /FS 6 0 R ${unicodeResource} >> /ExtGState << /GS1 7 0 R >> /XObject << /Logo 8 0 R ${xObjects} >> >> /Contents ${contentId} 0 R >>`);
    });
    put(2, `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] >>`);
    const header = enc.encode("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n"); const parts = [header]; const offsets = [0]; let cursor = header.length;
    objects.forEach((object, index) => { offsets.push(cursor); const wrapped = concat([enc.encode(`${index + 1} 0 obj\n`), object, enc.encode("\nendobj\n")]); parts.push(wrapped); cursor += wrapped.length; });
    const xrefOffset = cursor;
    const xref = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n", ...offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`)].join("");
    parts.push(enc.encode(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));
    return new Blob([concat(parts)], { type: "application/pdf" });
  }
}

export function splitPdfMathSegments(value: string, formulaOnly = false): PdfTextSegment[] {
  if (formulaOnly) return [{ kind: "math", value: normalizeMathSource(value).replace(/^\s*(?:\$\$?|\\\[)/, "").replace(/(?:\$\$?|\\\])\s*$/, ""), display: true }];
  return parseRichQuestionText(value).map(node => {
    if (node.type === "inlineMath") return { kind: "math", value: node.value, display: false };
    if (node.type === "blockMath") return { kind: "math", value: node.value, display: true };
    if (node.type === "lineBreak") return { kind: "text", value: "\n", display: false };
    if (node.type === "image") return { kind: "text", value: "", display: false };
    return { kind: "text", value: node.value, display: false };
  });
}

function parseMathMl(value: string): MathTree {
  const root: MathTree = { tag: "root", text: "", children: [] }; const stack = [root];
  for (const token of value.replace(/<annotation[\s\S]*?<\/annotation>/gi, "").match(/<[^>]+>|[^<]+/g) ?? []) {
    if (token.startsWith("</")) { if (stack.length > 1) stack.pop(); continue; }
    if (token.startsWith("<")) { if (token.startsWith("<!")) continue; const tag = token.match(/^<\s*([\w:-]+)/)?.[1]?.split(":").pop()?.toLowerCase() ?? "span"; const node = { tag, text: "", children: [] } as MathTree; stack.at(-1)!.children.push(node); if (!token.endsWith("/>")) stack.push(node); continue; }
    stack.at(-1)!.text += token.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  }
  return root;
}

// KaTeX represents stretchy braces as U+23DF/U+23DE in MathML. The embedded
// prose font lacks those glyphs; draw the actual brace to the expression width.
function horizontalBraceBox(width: number, size: number, under: boolean): MathBox {
  const height = size * 0.45;
  const half = width / 2;
  const bend = Math.min(size * 0.55, width / 4);
  return { width, height, baseline: height, draw: (pdf, x, top, color) => {
    const y = PAGE_HEIGHT - top - (under ? 0 : height);
    pdf.command(`q 1 0 0 ${under ? -1 : 1} ${x.toFixed(2)} ${y.toFixed(2)} cm ${rgb(color)} RG 0.65 w
0 0 m 0 ${height * 0.4} ${bend * 0.4} ${height * 0.5} ${bend} ${height * 0.5} c
${half - bend} ${height * 0.5} l ${half - bend * 0.3} ${height * 0.5} ${half} ${height * 0.65} ${half} ${height} c
${half} ${height * 0.65} ${half + bend * 0.3} ${height * 0.5} ${half + bend} ${height * 0.5} c
${width - bend} ${height * 0.5} l ${width - bend * 0.4} ${height * 0.5} ${width} ${height * 0.4} ${width} 0 c S Q`);
  } };
}

function hasHorizontalBrace(node: MathTree) {
  return node.children.length === 2 && node.children[1].tag === "mo"
    && ((node.tag === "munder" && node.children[1].text.trim() === "⏟")
      || (node.tag === "mover" && node.children[1].text.trim() === "⏞"));
}

function mathBox(node: MathTree, size: number): MathBox {
  if (["munder", "mover"].includes(node.tag) && node.children.length === 2
    && (hasHorizontalBrace(node) || hasHorizontalBrace(node.children[0]))) {
    const under = node.tag === "munder";
    const base = mathBox(node.children[0], size);
    const decoration = node.children[1];
    const brace = decoration.tag === "mo" && decoration.text.trim() === (under ? "⏟" : "⏞");
    const annotation = brace ? horizontalBraceBox(base.width, size, under) : mathBox(decoration, size * 0.7);
    const width = Math.max(base.width, annotation.width);
    const gap = brace ? 1 : 2;
    const offset = annotation.height + gap;
    return { width, height: base.height + offset, baseline: base.baseline + (under ? 0 : offset), draw: (pdf, x, top, color) => {
      base.draw(pdf, x + (width - base.width) / 2, top + (under ? 0 : offset), color);
      annotation.draw(pdf, x + (width - annotation.width) / 2, top + (under ? base.height + gap : 0), color);
    } };
  }
  const childSize = node.tag === "mfrac" ? size * 0.82 : ["msup", "msub", "msubsup"].includes(node.tag) ? size * 0.7 : size;
  const children = node.children.map((child, index) => mathBox(child, index === 0 && ["msup", "msub", "msubsup"].includes(node.tag) ? size : childSize)); const leaf = node.tag === "mtext" ? node.text : node.text.trim();
  if (leaf && !children.length) {
    const width = Math.max(size * 0.28, textWidth(leaf, size));
    return { width, height: size * 1.18, baseline: size * 0.88, draw: (pdf, x, top, color) => pdf.mixedText(leaf, x, top + size * 0.88, size, color) };
  }
  if (node.tag === "mfrac") {
    const numerator = children[0] ?? mathBox({ tag: "mn", text: "", children: [] }, size * 0.82); const denominator = children[1] ?? numerator; const width = Math.max(numerator.width, denominator.width) + 6; const gap = 3;
    return { width, height: numerator.height + denominator.height + gap * 2, baseline: numerator.height + gap, draw: (pdf, x, top, color) => { numerator.draw(pdf, x + (width - numerator.width) / 2, top, color); const lineTop = top + numerator.height + gap; pdf.line(x, lineTop, x + width, lineTop, color, 0.65); denominator.draw(pdf, x + (width - denominator.width) / 2, lineTop + gap, color); } };
  }
  if (node.tag === "msqrt" || node.tag === "mroot") {
    const radicand = children[0] ?? sequence(children, size); const index = node.tag === "mroot" ? children[1] : null; const lead = size * 0.7 + (index?.width ?? 0) * 0.45; const height = Math.max(radicand.height + 3, size * 1.3);
    return { width: lead + radicand.width + 2, height, baseline: Math.max(radicand.baseline + 3, size), draw: (pdf, x, top, color) => { if (index) index.draw(pdf, x, top, color); const rootX = x + (index?.width ?? 0) * 0.45; pdf.line(rootX, top + height * 0.58, rootX + size * 0.18, top + height * 0.78, color); pdf.line(rootX + size * 0.18, top + height * 0.78, rootX + size * 0.38, top + 3, color); pdf.line(rootX + size * 0.38, top + 3, rootX + lead + radicand.width, top + 3, color); radicand.draw(pdf, rootX + lead, top + 3, color); } };
  }
  if (["msup", "msub", "msubsup"].includes(node.tag)) {
    const base = children[0] ?? sequence([], size); const sub = node.tag !== "msup" ? children[1] : null; const sup = node.tag === "msup" ? children[1] : node.tag === "msubsup" ? children[2] : null; const scriptWidth = Math.max(sub?.width ?? 0, sup?.width ?? 0); const topExtra = sup ? sup.height * 0.58 : 0; const bottomExtra = sub ? sub.height * 0.52 : 0;
    return { width: base.width + scriptWidth, height: topExtra + base.height + bottomExtra, baseline: topExtra + base.baseline, draw: (pdf, x, top, color) => { base.draw(pdf, x, top + topExtra, color); if (sup) sup.draw(pdf, x + base.width, top, color); if (sub) sub.draw(pdf, x + base.width, top + topExtra + base.baseline * 0.65, color); } };
  }
  if (node.tag === "mtable") {
    const rows = children; const width = Math.max(0, ...rows.map(row => row.width)) + 10; const height = rows.reduce((sum, row) => sum + row.height + 2, 0);
    return { width, height, baseline: height / 2 + size * 0.35, draw: (pdf, x, top, color) => { pdf.line(x + 3, top, x, top, color); pdf.line(x, top, x, top + height, color); pdf.line(x, top + height, x + 3, top + height, color); let rowTop = top; rows.forEach(row => { row.draw(pdf, x + 5, rowTop, color); rowTop += row.height + 2; }); pdf.line(x + width - 3, top, x + width, top, color); pdf.line(x + width, top, x + width, top + height, color); pdf.line(x + width, top + height, x + width - 3, top + height, color); } };
  }
  return sequence(children, size, leaf);
}

function sequence(children: MathBox[], size: number, own = ""): MathBox {
  const ownBox = own ? mathBox({ tag: "mtext", text: own, children: [] }, size) : null; const items = ownBox ? [ownBox, ...children] : children; const baseline = Math.max(size * 0.88, ...items.map(item => item.baseline)); const descent = Math.max(size * 0.25, ...items.map(item => item.height - item.baseline));
  return { width: items.reduce((sum, item) => sum + item.width, 0), height: baseline + descent, baseline, draw: (pdf, x, top, color) => { let cursor = x; items.forEach(item => { item.draw(pdf, cursor, top + baseline - item.baseline, color); cursor += item.width; }); } };
}

export function measurePdfMath(value: string, fontSize = 10.5) {
  try {
    const key = `${fontSize}|${value}`; const cached = PDF_MATH_CACHE.get(key); if (cached) return cached;
    const tree = parseMathMl(renderMathToMathMl(normalizeMathSource(value)));
    const rendered = mathBox(tree, fontSize);
    const box: MathBox = { ...rendered, draw: (pdf, x, top, color) => {
      pdf.command(`/Span << /ActualText ${pdfUnicode(mathTreeToText(tree))} >> BDC`);
      rendered.draw(pdf, x, top, color);
      pdf.command("EMC");
    } };
    PDF_MATH_CACHE.set(key, box); return box;
  } catch (error) {
    if (import.meta.env?.DEV) console.warn("Fórmula inválida no PDF; usando texto seguro.", { formula: value, error });
    return mathBox({ tag: "mtext", text: value, children: [] }, fontSize);
  }
}

export function estimatePdfRichTextHeight(value: string, width: number, size = 10.5, formulaOnly = false) {
  let total = 0; let used = 0; let ascent = size * 0.82; let descent = size * 0.25;
  const flush = () => { if (used > 0) total += ascent + descent + 4; used = 0; ascent = size * 0.82; descent = size * 0.25; };
  const add = (itemWidth: number, itemAscent = size * 0.82, itemDescent = size * 0.25) => {
    if (used > 0 && used + itemWidth > width) flush();
    used += itemWidth; ascent = Math.max(ascent, itemAscent); descent = Math.max(descent, itemDescent);
  };
  for (const segment of splitPdfMathSegments(value, formulaOnly)) {
    if (segment.kind === "math") {
      const box = measurePdfMath(segment.value, size);
      if (segment.display || formulaOnly) { flush(); total += box.height + 10; }
      else add(box.width, box.baseline, box.height - box.baseline);
      continue;
    }
    for (const run of segment.value.match(/[^\s]+[ \t]*|[ \t]+|\n/g) ?? []) {
      if (run === "\n") { flush(); total += size * 0.35; }
      else add(textWidth(run, size));
    }
  }
  flush(); return total;
}

const superscriptMap: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", "′": "′" };
const subscriptMap: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎" };
function mappedScript(value: string, map: Record<string, string>, fallback: "^" | "_") { const converted = Array.from(value).map(char => map[char]).join(""); return converted.length === value.length ? converted : `${fallback}(${value})`; }
function mathTreeToText(node: MathTree): string {
  if (node.tag === "annotation" || node.tag === "annotation-xml") return "";
  const children = node.children.map(mathTreeToText); const own = node.tag === "mtext" ? node.text : node.text.trim();
  if (node.tag === "mspace") return " ";
  if (node.tag === "mfrac") return `(${children[0] ?? ""})/(${children[1] ?? ""})`;
  if (node.tag === "msqrt") return `√(${children.join("")})`;
  if (node.tag === "mroot") return `√[${children[1] ?? ""}](${children[0] ?? ""})`;
  if (node.tag === "msup") return `${children[0] ?? ""}${mappedScript(children[1] ?? "", superscriptMap, "^")}`;
  if (node.tag === "msub") return `${children[0] ?? ""}${mappedScript(children[1] ?? "", subscriptMap, "_")}`;
  if (node.tag === "msubsup") return `${children[0] ?? ""}${mappedScript(children[1] ?? "", subscriptMap, "_")}${mappedScript(children[2] ?? "", superscriptMap, "^")}`;
  return own + children.join("");
}

export function latexToPdfText(value: string, formulaOnly = false) {
  const render = (formula: string) => {
    try { return mathTreeToText(parseMathMl(renderMathToMathMl(formula))).replace(/\u2061/g, "").replace(/\s+/g, " ").trim() || formula; }
    catch { return formula.replace(/\\([a-zA-Z]+)/g, "$1").replace(/[{}$]/g, ""); }
  };
  const normalized = normalizeMathSource(value);
  if (formulaOnly) return render(normalized.replace(/^\s*(?:\$\$?|\\\[|\\\()/, "").replace(/(?:\$\$?|\\\]|\\\))\s*$/, ""));
  return normalized.replace(/\$\$([\s\S]+?)\$\$/g, (_, formula) => `\n${render(formula)}\n`).replace(/\$([^$]+?)\$/g, (_, formula) => render(formula)).replace(/\\\[([\s\S]+?)\\\]/g, (_, formula) => `\n${render(formula)}\n`).replace(/\\\((.+?)\\\)/g, (_, formula) => render(formula)).replace(/([^\n]{3,})\.\1(?=\s|$)/g, "$1");
}

export function isSafePdfMathSvg(value: string) { return !/<foreignObject\b/i.test(value) && !/(?:href|src)\s*=\s*["']https?:/i.test(value) && /^<svg\b/i.test(value.trim()); }
export function getPdfMathVectorSize(viewBoxWidth: number, viewBoxHeight: number, fontSize: number) { const height = Math.max(fontSize, (viewBoxHeight / 1000) * fontSize); return { width: height * (viewBoxWidth / viewBoxHeight), height }; }

export async function buildVectorPdfTestDocument(text = "Enunciado selecionável", pageCount = 1, logoSvg = '<svg viewBox="0 0 512 512"><circle cx="256" cy="256" r="238" fill="#04284d"/></svg>') {
  const pdf = new VectorPdf(buildPdfLogoForm(logoSvg));
  for (let page = 0; page < pageCount; page += 1) { pdf.addPage(); pdf.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, IVORY); pdf.watermark(); pdf.logo(MARGIN, 19, 34); pdf.text(text, MARGIN, 100, 11, false, BODY); }
  return new Uint8Array(await (await pdf.blob("Teste vetorial")).arrayBuffer());
}

async function loadPdfImage(url?: string): Promise<PdfImage | null> {
  if (!url) return null;
  try {
    const parsed = new URL(url, window.location.origin); if (parsed.origin !== window.location.origin && !parsed.hostname.endsWith(".supabase.co")) return null;
    const image = await new Promise<HTMLImageElement>((resolve, reject) => { const item = new Image(); item.crossOrigin = "anonymous"; item.onload = () => resolve(item); item.onerror = reject; item.src = parsed.href; });
    // Canvas is used only to encode the individual question image as JPEG; no
    // page, text, formula, header, or watermark is ever rasterized.
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const context = canvas.getContext("2d"); if (!context) return null; context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9)); if (!blob) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch { return null; }
}

type QuestionPdfInput = { questions: Question[]; filterSummary: string; logoUrl?: string; correlationId?: string };
export async function generateQuestionPdf(input: QuestionPdfInput) {
  const correlationId = input.correlationId ?? crypto.randomUUID();
  const started = performance.now();
  try { return await generateQuestionPdfDocument({ ...input, correlationId }); }
  catch (error) {
    logPdfStage("generation", correlationId, performance.now() - started, error);
    throw error;
  }
}

async function generateQuestionPdfDocument(input: QuestionPdfInput) {
  const correlationId = input.correlationId ?? crypto.randomUUID();
  const started = performance.now();
  let resourceDurationMs = 0;
  const resource = async <T,>(load: () => Promise<T>): Promise<T> => {
    const resourceStarted = performance.now();
    try { return await load(); }
    catch (error) {
      logPdfStage("resources", correlationId, performance.now() - resourceStarted, error);
      throw error;
    } finally { resourceDurationMs += performance.now() - resourceStarted; }
  };
  if (!input.questions.length) throw new Error("Nenhuma questão encontrada para exportar.");
  const logoSvg = await resource(async () => {
    const response = await fetch(input.logoUrl ?? "/brand/projeto-vetor-logo.svg");
    if (!response.ok) throw new QuestionPdfError("Não foi possível carregar o logo do Projeto Vetor para o PDF. Verifique sua conexão e tente novamente.");
    return response.text();
  });
  const pdf = new VectorPdf(buildPdfLogoForm(logoSvg)); let y = CONTENT_TOP; let pageNumber = 0;
  const startPage = () => { pdf.addPage(); pageNumber += 1; pdf.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, IVORY); pdf.watermark(); pdf.logo(MARGIN, 19, 34); pdf.text("PROJETO VETOR", MARGIN + 43, 31, 13, true, NAVY); pdf.text("LISTA PERSONALIZADA", MARGIN + 43, 48, 8.5, true, CYAN); pdf.line(MARGIN, 61, PAGE_WIDTH - MARGIN, 61, "#b9d8df", 0.8); y = CONTENT_TOP; };
  const footer = () => { pdf.text("projetovetor • lista personalizada", MARGIN, 812, 7.5, false, NAVY); pdf.text(`Página ${pageNumber}`, PAGE_WIDTH - 78, 812, 7.5, false, NAVY); };
  const ensure = (height: number) => { if (y + height > CONTENT_BOTTOM) { footer(); startPage(); } };

  const layoutRichText = (value: string, width: number, size = 10.5) => {
    type Token = { kind: "text"; text: string; width: number } | { kind: "math"; box: MathBox; display: boolean; source: string };
    const blocks: { height: number; draw?: (x: number, top: number, color: string) => void }[] = [];
    const tokens: Token[] = [];
    splitPdfMathSegments(value).forEach(segment => {
      if (segment.kind === "math") tokens.push({ kind: "math", box: measurePdfMath(segment.value, size), display: segment.display, source: segment.value });
      else {
        // Keep normal prose in the largest practical runs. A run ends only at
        // a wrap opportunity or an explicit newline and includes its trailing
        // spaces, so words cannot be glued together around an inline formula.
        for (const text of segment.value.match(/[^\s]+[ \t]*|[ \t]+|\n/g) ?? []) {
          tokens.push({ kind: "text", text, width: textWidth(text, size) });
        }
      }
    });
    let line: Token[] = []; let used = 0;
    const flush = () => {
      if (!line.length) return;
      const ascent = Math.max(size * 0.82, ...line.map(token => token.kind === "math" ? token.box.baseline : size * 0.82));
      const descent = Math.max(size * 0.25, ...line.map(token => token.kind === "math" ? token.box.height - token.box.baseline : size * 0.25));
      const items = line;
      blocks.push({
        height: ascent + descent + 4,
        draw: (x, top, color) => {
          let cursor = x;
          const baseline = top + 2 + ascent;
          let prose = "";
          const drawProse = () => {
            if (!prose) return;
            pdf.text(prose, cursor, baseline, size, false, color);
            cursor += textWidth(prose, size);
            prose = "";
          };
          for (const token of items) {
            if (token.kind === "text") prose += token.text;
            else {
              drawProse();
              token.box.draw(pdf, cursor, baseline - token.box.baseline, color);
              cursor += token.box.width;
            }
          }
          drawProse();
        },
      });
      line = [];
      used = 0;
    };
    for (const token of tokens) {
      if (token.kind === "math" && token.display) {
        flush();
        const box = token.box.width > width
          ? measurePdfMath(token.source, Math.max(6.5, size * width / token.box.width))
          : token.box;
        blocks.push({
          height: box.height + 10,
          draw: (x, top, color) => box.draw(pdf, x + Math.max(0, (width - box.width) / 2), top + 5, color),
        });
        continue;
      }
      if (token.kind === "text" && token.text === "\n") {
        flush();
        blocks.push({ height: size * 0.35 });
        continue;
      }
      const tokenWidth = token.kind === "text" ? token.width : token.box.width;
      if (line.length && used + tokenWidth > width) {
        // Trailing whitespace belongs to the previous run visually, but it
        // must not consume the beginning of the wrapped line.
        flush();
        if (token.kind === "text") {
          token.text = token.text.replace(/^[ \t]+/, "");
          token.width = textWidth(token.text, size);
          if (!token.text) continue;
        }
      }
      line.push(token); used += token.kind === "text" ? token.width : token.box.width;
    }
    flush();
    return { blocks, height: blocks.reduce((height, block) => height + block.height, 0) };
  };

  const drawBlocks = (layout: ReturnType<typeof layoutRichText>, x: number, color = BODY) => {
    for (const block of layout.blocks) {
      ensure(block.height);
      block.draw?.(x, y, color);
      y += block.height;
    }
  };

  const layoutImage = async (url: string | undefined, maxWidth: number, maxHeight: number) => {
    const image = await resource(() => loadPdfImage(url));
    if (!image) return {
      height: 18,
      draw: (x: number, top: number) => pdf.text("Imagem indisponível", x, top + 11, 8.5, false, "#64748b"),
    };
    const fitted = fitPdfImage(image.width, image.height, maxWidth, maxHeight);
    return {
      height: fitted.height + 8,
      draw: (x: number, top: number) => pdf.addImage(image, x, top, fitted.width, fitted.height),
    };
  };

  const contentWidth = PAGE_WIDTH - MARGIN * 2;
  const usableHeight = CONTENT_BOTTOM - CONTENT_TOP;
  const resolutionHeight = QUESTION_PDF_LAYOUT.resolutionSpaceHeight;

  startPage();
  pdf.rect(MARGIN, y - 5, contentWidth, 45, "#e8f7f8");
  pdf.text("Filtros aplicados", MARGIN + 10, y + 10, 8.5, true, NAVY);
  y += 22;
  drawBlocks(layoutRichText(input.filterSummary, contentWidth - 20, 8.5), MARGIN + 10, "#29465e");
  y += 12;
  for (let index = 0; index < input.questions.length; index += 1) {
    const question = input.questions[index];
    const statement = [];
    for (const group of groupRichQuestionContent(buildQuestionRichContent(question))) {
      if (group.type === "image") {
        const image = await layoutImage(group.url, QUESTION_PDF_LAYOUT.statementImageMaxWidth, QUESTION_PDF_LAYOUT.statementImageMaxHeight);
        const caption = layoutRichText(group.caption ?? "", contentWidth, 8.5);
        statement.push({ image, text: caption, height: image.height + caption.height });
      } else {
        const text = layoutRichText(serializeRichQuestionText(group.nodes), contentWidth);
        statement.push({ image: null, text, height: text.height });
      }
    }
    const alternatives = [];
    for (const option of question.options) {
      const text = layoutRichText(option.text ?? "", contentWidth - 29, 10);
      const image = option.imageUrl
        ? await layoutImage(option.imageUrl, QUESTION_PDF_LAYOUT.optionImageMaxWidth, QUESTION_PDF_LAYOUT.optionImageMaxHeight)
        : null;
      const bodyHeight = (text.height || 15) + (image?.height ?? 0);
      const padding = Math.max(0, 18 - bodyHeight) + 6;
      alternatives.push({ label: option.label, text, image, padding, height: bodyHeight + padding });
    }

    const codeLines = wrapQuestionCode(question.codigo, contentWidth, value => textWidth(value, 8.5));
    let tagX = MARGIN;
    let tagTop = 0;
    const tags = getQuestionPdfTags(question).map(tag => {
      const label = tag.toUpperCase();
      const width = Math.min(textWidth(label, 7, true) + 12, 145);
      if (tagX + width > PAGE_WIDTH - MARGIN) {
        tagX = MARGIN;
        tagTop += 17;
      }
      const placement = { label, width, x: tagX, top: tagTop };
      tagX += width + 5;
      return placement;
    });
    const headingHeight = 43 + codeLines.length * 14 + tagTop;
    const alternativesHeight = alternatives.reduce((height, option) => height + option.height, 0);
    const statementHeight = statement.reduce((height, group) => height + group.height, 0);
    const completeHeight = headingHeight + statementHeight + 7 + alternativesHeight + resolutionHeight;
    const firstGroup = statement.find(group => group.height > 0);
    const openingHeight = firstGroup?.image?.height ?? firstGroup?.text.blocks[0]?.height ?? 17;
    ensure(completeHeight <= usableHeight ? completeHeight : headingHeight + openingHeight);

    pdf.text(`${index + 1}.`, MARGIN, y + 12, 12, true, NAVY);
    y += 20;
    for (const line of codeLines) {
      ensure(14);
      pdf.text(line, MARGIN, y + 10, 8.5, false, "#52677b");
      y += 14;
    }
    ensure(tagTop + 23);
    for (const tag of tags) {
      pdf.rect(tag.x, y + tag.top, tag.width, 14, "#dff5f7");
      pdf.text(tag.label, tag.x + 6, y + tag.top + 10, 7, true, NAVY);
    }
    y += tagTop + 23;
    for (const group of statement) {
      if (group.image) {
        ensure(group.image.height);
        group.image.draw(MARGIN, y);
        y += group.image.height;
      }
      drawBlocks(group.text, MARGIN, group.image ? "#52677b" : BODY);
    }
    y += 7;

    const optionsFitTogether = alternativesHeight <= usableHeight;
    if (alternatives.length && optionsFitTogether) {
      const withResolution = alternativesHeight + resolutionHeight;
      ensure(withResolution <= usableHeight ? withResolution : alternativesHeight);
    }
    for (let optionIndex = 0; optionIndex < alternatives.length; optionIndex += 1) {
      const option = alternatives[optionIndex];
      const isLast = optionIndex === alternatives.length - 1;
      const withResolution = option.height + resolutionHeight;
      if (!optionsFitTogether && isLast && withResolution <= usableHeight) {
        ensure(withResolution);
      } else if (option.height <= usableHeight) {
        ensure(option.height);
      } else {
        // An option taller than a full page may split across text blocks.
        ensure(Math.max(18, option.text.blocks[0]?.height ?? 0));
      }
      pdf.text(`${option.label})`, MARGIN + 8, y + 10, 10, true, NAVY);
      drawBlocks(option.text, MARGIN + 29);
      if (!option.text.height) y += 15;
      if (option.image) {
        ensure(option.image.height);
        option.image.draw(MARGIN + 29, y);
        y += option.image.height;
      }
      y += option.padding;
    }
    ensure(resolutionHeight);
    pdf.text("ESPAÇO PARA RESOLUÇÃO", MARGIN, y + 10, 7, true, "#52677b");
    y += resolutionHeight;
  }
  footer();
  for (const columns of chunkAnswers(input.questions.map(question => question.correctOptionId), 5, 12)) {
    startPage(); pdf.text("GABARITO", MARGIN, y + 15, 16, true, NAVY); y += 34; const columnWidth = (PAGE_WIDTH - MARGIN * 2) / 5;
    columns.forEach((column, columnIndex) => column.forEach((item, row) => { const top = y + row * 21; if (row % 2) pdf.rect(MARGIN + columnIndex * columnWidth, top - 11, columnWidth - 5, 18, "#f0f8f8"); pdf.text(`${item.number}. ${item.answer}`, MARGIN + columnIndex * columnWidth + 6, top + 2, 10, true, NAVY); })); footer();
  }
  const blob = await pdf.blob(input.filterSummary, (durationMs, error) => {
    resourceDurationMs += durationMs;
    if (error) logPdfStage("resources", correlationId, durationMs, error);
  });
  const generationDurationMs = performance.now() - started - resourceDurationMs;
  logPdfStage("resources", correlationId, resourceDurationMs);
  logPdfStage("generation", correlationId, generationDurationMs);
  const downloadStarted = performance.now();
  const fileName = buildPdfFileName();
  let url: string | undefined;
  try {
    url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = fileName; link.hidden = true;
    document.body.appendChild(link); link.click(); link.remove();
    logPdfStage("download", correlationId, performance.now() - downloadStarted);
  } catch (error) {
    logPdfStage("download", correlationId, performance.now() - downloadStarted, error);
    throw new QuestionPdfError("Download do PDF não iniciado", "O PDF foi montado, mas não foi possível iniciar o download. Tente novamente.");
  } finally {
    if (url) window.setTimeout(() => URL.revokeObjectURL(url!), 1_000);
  }
  return { fileName, pages: pdf.pages.length, questions: input.questions.length, resourceDurationMs, generationDurationMs };
}
