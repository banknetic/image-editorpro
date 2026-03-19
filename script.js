const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const analyzeBtn = document.getElementById("analyzeBtn");
const detectedListEl = document.getElementById("detectedList");
const detectedSearchEl = document.getElementById("detectedSearch");
const keepStyleEl = document.getElementById("keepStyle");
const textInputEl = document.getElementById("textInput");
const colorPickerEl = document.getElementById("colorPicker");
const fontSizeEl = document.getElementById("fontSize");
const boldTextEl = document.getElementById("boldText");
const italicTextEl = document.getElementById("italicText");

let image = new Image();
let elements = [];
let selectedOverlay = null;
let draggingOverlay = false;

let baseCanvas = document.createElement("canvas");
let baseCtx = baseCanvas.getContext("2d");

let detectedWords = [];
let selectedDetected = null;
let ocrRunning = false;
let detectedSearchQuery = "";
const MIN_WORD_CONFIDENCE = 20;
const MIN_LINE_CONFIDENCE = 10;
const OCR_MAX_DIMENSION = 1400;
const OCR_FALLBACK_IF_EMPTY = true;
const DEFAULT_FONT_FAMILY = "Arial";
const FONT_CANDIDATES = [
    "Segoe UI",
    "Arial",
    "Calibri",
    "Verdana",
    "Tahoma",
    "Trebuchet MS",
    "Helvetica",
    "Times New Roman",
    "Georgia",
    "Cambria",
    "Garamond",
    "Courier New"
];

document.getElementById("upload").addEventListener("change", function (e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (event) {
        image.onload = function () {
            canvas.width = image.width;
            canvas.height = image.height;
            baseCanvas.width = image.width;
            baseCanvas.height = image.height;
            baseCtx.drawImage(image, 0, 0);
            detectedWords = [];
            selectedDetected = null;
            loadSaved();
            draw();
            renderDetectedList();
            setStatus("Image loaded. Starting automatic text analysis...");
            analyzeImageText();
        };
        image.src = event.target.result;
    };
    reader.readAsDataURL(file);
});

function setStatus(text) {
    statusEl.textContent = text;
}

function draw() {
    if (!canvas.width || !canvas.height) return;

    renderScene(ctx, {
        showDetectedGuides: true,
        showOverlaySelection: true,
        previewInputText: true
    });
    saveProject();
}

function renderScene(targetCtx, options = {}) {
    const {
        showDetectedGuides = true,
        showOverlaySelection = true,
        previewInputText = false
    } = options;

    targetCtx.clearRect(0, 0, canvas.width, canvas.height);
    targetCtx.drawImage(baseCanvas, 0, 0);

    detectedWords.forEach((word, index) => {
        const w = word.x1 - word.x0;
        const h = word.y1 - word.y0;
        if (showDetectedGuides) {
            targetCtx.fillStyle = index === selectedDetected ? "rgba(255, 227, 74, 0.28)" : "rgba(0, 255, 208, 0.14)";
            targetCtx.fillRect(word.x0, word.y0, w, h);
            targetCtx.strokeStyle = index === selectedDetected ? "#ffe34a" : "rgba(0, 255, 208, 0.9)";
            targetCtx.lineWidth = index === selectedDetected ? 3 : 2;
            targetCtx.strokeRect(word.x0, word.y0, w, h);

            // Draw a small label for quick visual targeting.
            targetCtx.fillStyle = index === selectedDetected ? "#ffe34a" : "#00ffd0";
            targetCtx.font = "12px Arial";
            targetCtx.fillText(`${index + 1}`, word.x0 + 2, Math.max(12, word.y0 - 4));
        }

        let textToRender = word.editedText || "";
        let renderColor = word.color || "#ffffff";
        let renderSize = word.size || 30;
        let renderFontFamily = word.fontFamily || DEFAULT_FONT_FAMILY;
        let renderFontStyle = word.fontStyle || "normal";
        let renderFontWeight = word.fontWeight || "normal";

        if (previewInputText && index === selectedDetected) {
            const liveText = (textInputEl.value || "").trim();
            const wasEdited = Boolean(word.editedText);
            const changedFromOriginal = normalizeText(liveText) !== normalizeText(word.text || "");
            const baseWeight = (word.originalFontWeight || word.fontWeight || "normal");
            const baseStyle = (word.originalFontStyle || word.fontStyle || "normal");
            const styleOverrideActive = getCustomFontWeight() !== baseWeight || getCustomFontStyle() !== baseStyle;
            const requestedSize = Number(fontSizeEl.value) || (word.originalSize || word.size || 30);
            const baseSize = Number(word.originalSize || word.size || 30);
            const sizeOverrideActive = Math.abs(requestedSize - baseSize) > 0.5;
            const showLivePreview = Boolean(liveText) && (wasEdited || changedFromOriginal || word.baseCleared || styleOverrideActive || sizeOverrideActive || !keepStyleEl.checked);

            if (showLivePreview) {
                textToRender = liveText;
                const useOriginalStyle = keepStyleEl.checked;
                renderFontFamily = useOriginalStyle
                    ? (word.originalFontFamily || word.fontFamily || DEFAULT_FONT_FAMILY)
                    : (word.fontFamily || DEFAULT_FONT_FAMILY);
                const baseRenderFontStyle = useOriginalStyle
                    ? (word.originalFontStyle || word.fontStyle || "normal")
                    : getCustomFontStyle();
                const baseRenderFontWeight = useOriginalStyle
                    ? (word.originalFontWeight || word.fontWeight || "normal")
                    : getCustomFontWeight();
                renderFontStyle = getCustomFontStyle() === "italic" ? "italic" : baseRenderFontStyle;
                renderFontWeight = getCustomFontWeight() === "bold" ? "bold" : baseRenderFontWeight;
                renderSize = fitTextSizeToBox(textToRender, requestedSize, word, {
                    fontFamily: renderFontFamily,
                    fontStyle: renderFontStyle,
                    fontWeight: renderFontWeight
                });
                renderColor = useOriginalStyle
                    ? (word.originalColor || word.color || "#ffffff")
                    : colorPickerEl.value;

                if (!word.baseCleared) {
                    drawPreviewClearPatch(targetCtx, word);
                }
            }
        }

        if (textToRender) {
            targetCtx.font = buildFontSpec({
                size: renderSize,
                fontFamily: renderFontFamily,
                fontStyle: renderFontStyle,
                fontWeight: renderFontWeight
            });
            targetCtx.fillStyle = renderColor;
            targetCtx.textBaseline = "alphabetic";
            targetCtx.fillText(textToRender, word.x0, word.y1);
        }
    });

    elements.forEach((el, index) => {
        targetCtx.font = buildFontSpec(el);
        targetCtx.fillStyle = el.color;
        targetCtx.fillText(el.text, el.x, el.y);

        if (showOverlaySelection && index === selectedOverlay) {
            const width = targetCtx.measureText(el.text).width;
            targetCtx.strokeStyle = "yellow";
            targetCtx.lineWidth = 2;
            targetCtx.strokeRect(el.x - 5, el.y - el.size, width + 10, el.size + 10);
        }
    });
}

async function analyzeImageText() {
    if (!canvas.width || !canvas.height) {
        setStatus("Upload an image first.");
        return;
    }
    if (ocrRunning) return;
    if (!window.Tesseract) {
        setStatus("OCR library failed to load. Check internet and refresh.");
        return;
    }

    ocrRunning = true;
    analyzeBtn.disabled = true;
    detectedWords = [];
    selectedDetected = null;
    draw();
    renderDetectedList();
    setStatus("Analyzing text (fast mode)...");

    try {
        const ocrInput = createOCRInputCanvas(baseCanvas, OCR_MAX_DIMENSION);
        const resultA = await Tesseract.recognize(ocrInput.canvas, "eng", {
            logger: (m) => {
                if (m.status === "recognizing text") {
                    const pct = Math.round((m.progress || 0) * 100);
                    setStatus(`Analyzing text... ${pct}%`);
                }
            },
            tessedit_pageseg_mode: "11",
            preserve_interword_spaces: "1"
        });

        const detectionsA = extractDetections(resultA.data, {
            scaleX: ocrInput.scaleX,
            scaleY: ocrInput.scaleY,
            includeLines: false
        });

        let merged = dedupeDetections(detectionsA);

        if (!merged.length && OCR_FALLBACK_IF_EMPTY) {
            setStatus("Fast scan found nothing, trying contrast scan...");
            const preprocessed = createHighContrastCanvas(ocrInput.canvas);
            const resultB = await Tesseract.recognize(preprocessed, "eng", {
                logger: (m) => {
                    if (m.status === "recognizing text") {
                        const pct = Math.round((m.progress || 0) * 100);
                        setStatus(`Fallback scan... ${pct}%`);
                    }
                },
                tessedit_pageseg_mode: "11",
                preserve_interword_spaces: "1"
            });

            const detectionsB = extractDetections(resultB.data, {
                scaleX: ocrInput.scaleX,
                scaleY: ocrInput.scaleY,
                includeLines: false
            });
            merged = dedupeDetections([...detectionsA, ...detectionsB]);
        }

        detectedWords = merged;
        applyDetectedStyles(detectedWords);

        if (detectedWords.length) {
            selectDetectedIndex(0);
            setStatus(`Detected ${detectedWords.length} text items. #1 selected automatically. Start typing to replace.`);
        } else {
            draw();
            renderDetectedList();
            setStatus("No text detected. Try another image or higher contrast.");
        }
    } catch (error) {
        setStatus("OCR failed. Try another image with clearer text.");
    } finally {
        ocrRunning = false;
        analyzeBtn.disabled = false;
    }
}

function extractDetections(data, options = {}) {
    const scaleX = options.scaleX || 1;
    const scaleY = options.scaleY || 1;
    const includeLines = options.includeLines || false;
    const scaleBox = (bbox) => ({
        x0: Math.round(bbox.x0 * scaleX),
        y0: Math.round(bbox.y0 * scaleY),
        x1: Math.round(bbox.x1 * scaleX),
        y1: Math.round(bbox.y1 * scaleY)
    });

    const words = (data.words || [])
        .filter((w) => w.text && w.text.trim() && (w.confidence || 0) >= MIN_WORD_CONFIDENCE)
        .map((w) => {
            const bbox = scaleBox(w.bbox);
            const fontMeta = inferFontMeta(w);
            return {
            text: normalizeText(w.text),
            editedText: "",
            edited: false,
            baseCleared: false,
            size: Math.max(14, bbox.y1 - bbox.y0),
            color: "#ffffff",
            originalSize: Math.max(14, bbox.y1 - bbox.y0),
            originalColor: "#ffffff",
            fontFamily: fontMeta.fontFamily,
            fontStyle: fontMeta.fontStyle,
            fontWeight: fontMeta.fontWeight,
            originalFontFamily: fontMeta.fontFamily,
            originalFontStyle: fontMeta.fontStyle,
            originalFontWeight: fontMeta.fontWeight,
            x0: bbox.x0,
            y0: bbox.y0,
            x1: bbox.x1,
            y1: bbox.y1,
            confidence: w.confidence || 0
            };
        });

    const lines = includeLines
        ? (data.lines || [])
            .filter((l) => {
                const text = normalizeText(l.text || "");
                if (!text) return false;
                const conf = l.confidence || 0;
                return conf >= MIN_LINE_CONFIDENCE && (text.includes(" ") || text.length >= 8);
            })
            .map((l) => {
                const bbox = scaleBox(l.bbox);
                const fontMeta = inferFontMeta(l);
                return {
                    text: normalizeText(l.text),
                    editedText: "",
                    edited: false,
                    baseCleared: false,
                    size: Math.max(14, bbox.y1 - bbox.y0),
                    color: "#ffffff",
                    originalSize: Math.max(14, bbox.y1 - bbox.y0),
                    originalColor: "#ffffff",
                    fontFamily: fontMeta.fontFamily,
                    fontStyle: fontMeta.fontStyle,
                    fontWeight: fontMeta.fontWeight,
                    originalFontFamily: fontMeta.fontFamily,
                    originalFontStyle: fontMeta.fontStyle,
                    originalFontWeight: fontMeta.fontWeight,
                    x0: bbox.x0,
                    y0: bbox.y0,
                    x1: bbox.x1,
                    y1: bbox.y1,
                    confidence: l.confidence || 0
                };
            })
        : [];

    return [...words, ...lines].filter((d) => d.x1 > d.x0 && d.y1 > d.y0);
}

function createOCRInputCanvas(sourceCanvas, maxDimension) {
    const maxSide = Math.max(sourceCanvas.width, sourceCanvas.height);
    if (maxSide <= maxDimension) {
        return { canvas: sourceCanvas, scaleX: 1, scaleY: 1 };
    }

    const scale = maxDimension / maxSide;
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(sourceCanvas.width * scale));
    out.height = Math.max(1, Math.round(sourceCanvas.height * scale));
    const outCtx = out.getContext("2d");
    outCtx.drawImage(sourceCanvas, 0, 0, out.width, out.height);

    return {
        canvas: out,
        scaleX: sourceCanvas.width / out.width,
        scaleY: sourceCanvas.height / out.height
    };
}

function dedupeDetections(list) {
    const sorted = [...list].sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
    const kept = [];

    sorted.forEach((item) => {
        const textA = normalizeText(item.text);
        const duplicate = kept.some((k) => {
            const textB = normalizeText(k.text);
            const sameText = textA === textB && textA.length > 0;
            const overlap = iou(item, k) > 0.55;
            return overlap && (sameText || Math.abs(centerX(item) - centerX(k)) < 16);
        });
        if (!duplicate) kept.push(item);
    });

    return kept;
}

function iou(a, b) {
    const xLeft = Math.max(a.x0, b.x0);
    const yTop = Math.max(a.y0, b.y0);
    const xRight = Math.min(a.x1, b.x1);
    const yBottom = Math.min(a.y1, b.y1);
    const interW = Math.max(0, xRight - xLeft);
    const interH = Math.max(0, yBottom - yTop);
    const inter = interW * interH;
    if (!inter) return 0;
    const areaA = (a.x1 - a.x0) * (a.y1 - a.y0);
    const areaB = (b.x1 - b.x0) * (b.y1 - b.y0);
    const union = areaA + areaB - inter;
    if (!union) return 0;
    return inter / union;
}

function centerX(box) {
    return (box.x0 + box.x1) / 2;
}

function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
}

function createHighContrastCanvas(sourceCanvas) {
    const out = document.createElement("canvas");
    out.width = sourceCanvas.width;
    out.height = sourceCanvas.height;
    const outCtx = out.getContext("2d");
    outCtx.drawImage(sourceCanvas, 0, 0);
    const img = outCtx.getImageData(0, 0, out.width, out.height);
    const d = img.data;

    for (let i = 0; i < d.length; i += 4) {
        const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const contrast = clamp((gray - 128) * 1.7 + 128, 0, 255);
        const boosted = contrast > 150 ? 255 : contrast < 110 ? 0 : contrast;
        d[i] = boosted;
        d[i + 1] = boosted;
        d[i + 2] = boosted;
    }
    outCtx.putImageData(img, 0, 0);
    return out;
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function applyDetectedStyles(items) {
    items.forEach((item) => {
        const detectedColor = sampleTextColor(item);
        item.originalColor = detectedColor;
        item.color = detectedColor;
        item.originalSize = clamp(item.size || 30, 10, 220);
        item.fontFamily = item.fontFamily || DEFAULT_FONT_FAMILY;
        item.fontStyle = item.fontStyle || "normal";
        item.fontWeight = item.fontWeight || "normal";
        item.originalFontFamily = item.originalFontFamily || item.fontFamily;
        item.originalFontStyle = item.originalFontStyle || item.fontStyle;
        item.originalFontWeight = item.originalFontWeight || item.fontWeight;
    });
}

function fitTextSizeToBox(text, startSize, box, fontMeta = {}) {
    const boxWidth = Math.max(8, box.x1 - box.x0);
    const boxHeight = Math.max(8, box.y1 - box.y0);
    let size = clamp(Math.round(startSize || boxHeight), 8, 220);
    const maxHeight = boxHeight * 1.15;
    const fontFamily = fontMeta.fontFamily || box.fontFamily || DEFAULT_FONT_FAMILY;
    const fontStyle = fontMeta.fontStyle || box.fontStyle || "normal";
    const fontWeight = fontMeta.fontWeight || box.fontWeight || "normal";

    ctx.textBaseline = "alphabetic";
    while (size > 8) {
        ctx.font = buildFontSpec({ size, fontFamily, fontStyle, fontWeight });
        const width = ctx.measureText(text).width;
        if (width <= boxWidth * 1.02 && size <= maxHeight) break;
        size -= 1;
    }
    return size;
}

function sampleTextColor(box) {
    const bgLum = sampleSurroundingLuminance(box);
    const x0 = Math.max(0, Math.floor(box.x0));
    const y0 = Math.max(0, Math.floor(box.y0));
    const x1 = Math.min(baseCanvas.width, Math.ceil(box.x1));
    const y1 = Math.min(baseCanvas.height, Math.ceil(box.y1));
    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);
    const data = baseCtx.getImageData(x0, y0, w, h).data;

    let bright = { r: 0, g: 0, b: 0, n: 0 };
    let dark = { r: 0, g: 0, b: 0, n: 0 };

    for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const diff = lum - bgLum;

        if (diff > 18) {
            bright.r += r;
            bright.g += g;
            bright.b += b;
            bright.n += 1;
        } else if (diff < -18) {
            dark.r += r;
            dark.g += g;
            dark.b += b;
            dark.n += 1;
        }
    }

    let chosen = null;
    if (bright.n && dark.n) {
        chosen = bright.n >= dark.n ? bright : dark;
    } else if (bright.n) {
        chosen = bright;
    } else if (dark.n) {
        chosen = dark;
    }

    if (!chosen || !chosen.n) {
        return bgLum > 128 ? "#111111" : "#f5f5f5";
    }

    const r = Math.round(chosen.r / chosen.n);
    const g = Math.round(chosen.g / chosen.n);
    const b = Math.round(chosen.b / chosen.n);
    return rgbToHex(r, g, b);
}

function sampleSurroundingLuminance(box) {
    const pad = 6;
    const x0 = Math.max(0, Math.floor(box.x0 - pad));
    const y0 = Math.max(0, Math.floor(box.y0 - pad));
    const x1 = Math.min(baseCanvas.width, Math.ceil(box.x1 + pad));
    const y1 = Math.min(baseCanvas.height, Math.ceil(box.y1 + pad));
    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);
    const data = baseCtx.getImageData(x0, y0, w, h).data;

    const innerX0 = Math.floor(box.x0) - x0;
    const innerY0 = Math.floor(box.y0) - y0;
    const innerX1 = Math.ceil(box.x1) - x0;
    const innerY1 = Math.ceil(box.y1) - y0;

    let sum = 0;
    let count = 0;
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            if (x >= innerX0 && x < innerX1 && y >= innerY0 && y < innerY1) continue;
            const i = (y * w + x) * 4;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            sum += 0.299 * r + 0.587 * g + 0.114 * b;
            count += 1;
        }
    }
    if (!count) return 128;
    return sum / count;
}

function rgbToHex(r, g, b) {
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function toHex(n) {
    return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
}

function sanitizeFontFamily(family) {
    if (!family) return "";
    const cleaned = String(family).replace(/["']/g, "").replace(/[^\w\s,-]/g, "").trim();
    if (!cleaned) return "";
    return cleaned.includes(" ") ? `"${cleaned}"` : cleaned;
}

function inferFontMeta(source) {
    const rawFamily = source && (source.font_name || source.fontName || source.font);
    const fontFamily = sanitizeFontFamily(rawFamily) || DEFAULT_FONT_FAMILY;
    const rawWeight = String((source && (source.font_weight || source.fontWeight)) || "").toLowerCase();
    const rawStyle = String((source && (source.font_style || source.fontStyle)) || "").toLowerCase();
    const fontWeight = rawWeight.includes("bold") || Boolean(source && source.bold) ? "bold" : "normal";
    const fontStyle = rawStyle.includes("italic") || Boolean(source && source.italic) ? "italic" : "normal";
    return { fontFamily, fontStyle, fontWeight };
}

function buildFontSpec(fontSource) {
    const size = Math.max(1, Number((fontSource && fontSource.size) || 16));
    const fontStyle = (fontSource && fontSource.fontStyle) || "normal";
    const fontWeight = (fontSource && fontSource.fontWeight) || "normal";
    const fontFamily = (fontSource && fontSource.fontFamily) || DEFAULT_FONT_FAMILY;
    return `${fontStyle} ${fontWeight} ${size}px ${fontFamily}`;
}

function ensureMatchedStyle(box) {
    if (!box || box.styleMatched) return;
    const matched = estimateFontFromPixels(box);
    if (matched) {
        box.fontFamily = matched.fontFamily;
        box.fontStyle = matched.fontStyle;
        box.fontWeight = matched.fontWeight;
        box.originalFontFamily = matched.fontFamily;
        box.originalFontStyle = matched.fontStyle;
        box.originalFontWeight = matched.fontWeight;
        box.size = matched.size;
        box.originalSize = matched.size;
    }
    box.styleMatched = true;
}

function estimateFontFromPixels(box) {
    const text = normalizeText(box.text || "");
    if (!text) return null;

    const x0 = Math.max(0, Math.floor(box.x0));
    const y0 = Math.max(0, Math.floor(box.y0));
    const x1 = Math.min(baseCanvas.width, Math.ceil(box.x1));
    const y1 = Math.min(baseCanvas.height, Math.ceil(box.y1));
    const w = Math.max(1, x1 - x0);
    const h = Math.max(1, y1 - y0);
    if (w < 6 || h < 6) return null;

    const data = baseCtx.getImageData(x0, y0, w, h).data;
    const bgLum = sampleSurroundingLuminance(box);
    const lum = new Float32Array(w * h);
    let darkCount = 0;
    let lightCount = 0;

    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        lum[p] = l;
        if (l < bgLum - 16) darkCount += 1;
        if (l > bgLum + 16) lightCount += 1;
    }

    const total = w * h;
    const darkRatio = darkCount / total;
    const lightRatio = lightCount / total;
    const targetRatio = 0.18;
    const darkDelta = Math.abs(darkRatio - targetRatio);
    const lightDelta = Math.abs(lightRatio - targetRatio);
    const useDarkMask = darkDelta <= lightDelta;

    const sourceMask = new Uint8Array(total);
    let sourceCount = 0;
    for (let i = 0; i < total; i += 1) {
        const isText = useDarkMask ? lum[i] < bgLum - 16 : lum[i] > bgLum + 16;
        if (isText) {
            sourceMask[i] = 1;
            sourceCount += 1;
        }
    }
    if (sourceCount < total * 0.01) return null;

    const testCanvas = document.createElement("canvas");
    testCanvas.width = w;
    testCanvas.height = h;
    const testCtx = testCanvas.getContext("2d");

    let best = null;

    FONT_CANDIDATES.forEach((familyName) => {
        ["normal", "bold"].forEach((weight) => {
            ["normal", "italic"].forEach((style) => {
                const fontFamily = sanitizeFontFamily(familyName) || DEFAULT_FONT_FAMILY;
                const size = fitTextSizeToBox(text, h, box, { fontFamily, fontStyle: style, fontWeight: weight });
                testCtx.clearRect(0, 0, w, h);
                testCtx.font = buildFontSpec({ size, fontFamily, fontStyle: style, fontWeight: weight });
                testCtx.textBaseline = "alphabetic";
                testCtx.fillStyle = "#ffffff";
                testCtx.fillText(text, 0, h - 1);

                const rendered = testCtx.getImageData(0, 0, w, h).data;
                let renderCount = 0;
                let overlap = 0;
                for (let i = 0, p = 0; i < rendered.length; i += 4, p += 1) {
                    const on = rendered[i + 3] > 20;
                    if (on) renderCount += 1;
                    if (on && sourceMask[p]) overlap += 1;
                }
                if (!renderCount) return;
                const union = renderCount + sourceCount - overlap;
                const iou = union ? overlap / union : 0;

                testCtx.font = buildFontSpec({ size, fontFamily, fontStyle: style, fontWeight: weight });
                const measuredWidth = testCtx.measureText(text).width;
                const widthScore = 1 - Math.min(1, Math.abs(measuredWidth - w) / Math.max(1, w));
                const densityScore = 1 - Math.min(1, Math.abs(renderCount - sourceCount) / Math.max(1, sourceCount));
                const score = iou * 0.62 + widthScore * 0.23 + densityScore * 0.15;

                if (!best || score > best.score) {
                    best = { score, fontFamily, fontStyle: style, fontWeight: weight, size };
                }
            });
        });
    });

    return best;
}

function cssColorToHex(color) {
    if (!color) return null;
    const normalized = String(color).trim().toLowerCase();
    if (normalized.startsWith("#")) {
        if (normalized.length === 4) {
            const r = normalized[1];
            const g = normalized[2];
            const b = normalized[3];
            return `#${r}${r}${g}${g}${b}${b}`;
        }
        return normalized.slice(0, 7);
    }

    const rgbMatch = normalized.match(/rgb\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/);
    if (!rgbMatch) return null;
    return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]));
}

function replaceSelectedDetectedText(options = {}) {
    const silent = Boolean(options.silent);
    if (selectedDetected === null) {
        if (!silent) setStatus("Select detected text first.");
        return;
    }

    const newText = textInputEl.value.trim();
    if (!newText) {
        if (!silent) setStatus("Enter replacement text first.");
        return;
    }

    const box = detectedWords[selectedDetected];
    const useOriginalStyle = keepStyleEl.checked;
    if (useOriginalStyle) ensureMatchedStyle(box);
    const chosenColor = useOriginalStyle ? (box.originalColor || box.color || "#ffffff") : colorPickerEl.value;
    const requestedSize = Number(fontSizeEl.value) || (box.originalSize || box.size || 30);
    const chosenFontFamily = useOriginalStyle
        ? (box.originalFontFamily || box.fontFamily || DEFAULT_FONT_FAMILY)
        : (box.fontFamily || DEFAULT_FONT_FAMILY);
    const baseChosenFontStyle = useOriginalStyle
        ? (box.originalFontStyle || box.fontStyle || "normal")
        : getCustomFontStyle();
    const baseChosenFontWeight = useOriginalStyle
        ? (box.originalFontWeight || box.fontWeight || "normal")
        : getCustomFontWeight();
    const chosenFontStyle = getCustomFontStyle() === "italic" ? "italic" : baseChosenFontStyle;
    const chosenFontWeight = getCustomFontWeight() === "bold" ? "bold" : baseChosenFontWeight;
    const fittedSize = fitTextSizeToBox(newText, requestedSize, box, {
        fontFamily: chosenFontFamily,
        fontStyle: chosenFontStyle,
        fontWeight: chosenFontWeight
    });

    if (!box.baseCleared) {
        eraseBoxOnBase(box);
        box.baseCleared = true;
    }

    box.editedText = newText;
    box.edited = true;
    box.size = fittedSize;
    box.color = chosenColor;
    box.fontFamily = chosenFontFamily;
    box.fontStyle = chosenFontStyle;
    box.fontWeight = chosenFontWeight;
    box.text = newText;

    draw();
    if (!silent) {
        renderDetectedList();
        setStatus(`Selected text replaced with ${useOriginalStyle ? "original" : "custom"} style.`);
    }
}

function autoApplySelectedDetectedText() {
    if (selectedDetected === null) {
        draw();
        return;
    }
    if (!textInputEl.value.trim()) {
        draw();
        return;
    }
    replaceSelectedDetectedText({ silent: true });
}

function eraseSelectedDetectedText() {
    if (selectedDetected === null) {
        setStatus("Select detected text first.");
        return;
    }

    const box = detectedWords[selectedDetected];
    eraseBoxOnBase(box);
    detectedWords.splice(selectedDetected, 1);
    selectedDetected = null;
    draw();
    renderDetectedList();
    setStatus("Selected text erased.");
}

function eraseAllDetectedText() {
    if (!detectedWords.length) {
        setStatus("No detected text to erase. Analyze first.");
        return;
    }

    detectedWords.forEach((box) => eraseBoxOnBase(box));
    detectedWords = [];
    selectedDetected = null;
    draw();
    renderDetectedList();
    setStatus("All detected text erased. You can now rewrite the image.");
}

function eraseBoxOnBase(box) {
    fillBoxFromBorderPixels(baseCtx, box, 3);
}

function sampleBackgroundColor(box) {
    const pad = 8;
    const x0 = Math.max(0, box.x0 - pad);
    const y0 = Math.max(0, box.y0 - pad);
    const x1 = Math.min(baseCanvas.width - 1, box.x1 + pad);
    const y1 = Math.min(baseCanvas.height - 1, box.y1 + pad);
    const width = Math.max(1, x1 - x0 + 1);
    const height = Math.max(1, y1 - y0 + 1);
    const data = baseCtx.getImageData(x0, y0, width, height).data;
    const innerX0 = Math.floor(box.x0) - x0;
    const innerY0 = Math.floor(box.y0) - y0;
    const innerX1 = Math.ceil(box.x1) - x0;
    const innerY1 = Math.ceil(box.y1) - y0;

    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const insideInner = x >= innerX0 && x < innerX1 && y >= innerY0 && y < innerY1;
            if (insideInner) continue;
            const i = (y * width + x) * 4;
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count += 1;
        }
    }

    if (!count) return "#ffffff";
    r = Math.round(r / count);
    g = Math.round(g / count);
    b = Math.round(b / count);
    return `rgb(${r}, ${g}, ${b})`;
}

function addText() {
    const text = textInputEl.value;
    let color = colorPickerEl.value;
    let size = Number(fontSizeEl.value);
    let x = 50;
    let y = 50;
    let fontFamily = DEFAULT_FONT_FAMILY;
    let fontStyle = getCustomFontStyle();
    let fontWeight = getCustomFontWeight();

    if (!text.trim()) {
        setStatus("Enter text before adding.");
        return;
    }

    if (selectedDetected !== null && selectedDetected < detectedWords.length) {
        const source = detectedWords[selectedDetected];
        if (keepStyleEl.checked) ensureMatchedStyle(source);
        x = source.x0;
        y = source.y1;
        if (keepStyleEl.checked) {
            color = source.originalColor || source.color || color;
            fontFamily = source.originalFontFamily || source.fontFamily || DEFAULT_FONT_FAMILY;
            const sourceStyle = source.originalFontStyle || source.fontStyle || "normal";
            const sourceWeight = source.originalFontWeight || source.fontWeight || "normal";
            fontStyle = getCustomFontStyle() === "italic" ? "italic" : sourceStyle;
            fontWeight = getCustomFontWeight() === "bold" ? "bold" : sourceWeight;
            size = fitTextSizeToBox(text, source.originalSize || source.size || size, source, {
                fontFamily,
                fontStyle,
                fontWeight
            });
        } else {
            fontFamily = source.fontFamily || DEFAULT_FONT_FAMILY;
            fontStyle = getCustomFontStyle();
            fontWeight = getCustomFontWeight();
        }
    }

    elements.push({ text, x, y, color, size, fontFamily, fontStyle, fontWeight });
    draw();
    setStatus("Overlay text added.");
}

function addEmoji() {
    elements.push({ text: "😀", x: 60, y: 60, color: "#fff", size: 40, fontFamily: DEFAULT_FONT_FAMILY, fontStyle: "normal", fontWeight: "normal" });
    draw();
}

function addSticker() {
    elements.push({ text: "🔥", x: 70, y: 70, color: "#fff", size: 50, fontFamily: DEFAULT_FONT_FAMILY, fontStyle: "normal", fontWeight: "normal" });
    draw();
}

canvas.addEventListener("mousedown", startDrag);
canvas.addEventListener("mousemove", dragOverlay);
canvas.addEventListener("mouseup", stopDrag);
canvas.addEventListener("mouseleave", stopDrag);

canvas.addEventListener("touchstart", startDrag, { passive: false });
canvas.addEventListener("touchmove", dragTouch, { passive: false });
canvas.addEventListener("touchend", stopDrag);

function startDrag(e) {
    if (!canvas.width || !canvas.height) return;

    const p = pointerPosition(e);
    // Prioritize overlay text selection so dragging newly added text feels natural.
    selectedOverlay = null;
    draggingOverlay = false;
    for (let i = elements.length - 1; i >= 0; i -= 1) {
        const el = elements[i];
        ctx.font = buildFontSpec(el);
        const width = ctx.measureText(el.text).width;
        const top = el.y - el.size;
        if (p.x > el.x && p.x < el.x + width && p.y > top && p.y < el.y) {
            selectedOverlay = i;
            draggingOverlay = true;
            selectedDetected = null;
            textInputEl.value = el.text || "";
            fontSizeEl.value = Math.max(10, Math.min(220, Math.round(el.size || 30)));
            const colorHex = cssColorToHex(el.color || "#ffffff");
            if (colorHex) colorPickerEl.value = colorHex;
            boldTextEl.checked = (el.fontWeight || "normal") === "bold";
            italicTextEl.checked = (el.fontStyle || "normal") === "italic";
            draw();
            renderDetectedList();
            return;
        }
    }

    let hitDetected = false;
    selectedDetected = null;
    for (let i = detectedWords.length - 1; i >= 0; i -= 1) {
        const d = detectedWords[i];
        if (p.x >= d.x0 && p.x <= d.x1 && p.y >= d.y0 && p.y <= d.y1) {
            selectedOverlay = null;
            hitDetected = true;
            selectDetectedIndex(i);
            break;
        }
    }

    if (hitDetected) {
        return;
    }

    draw();
    renderDetectedList();
}

function dragOverlay(e) {
    if (!draggingOverlay || selectedOverlay === null) return;
    const p = pointerPosition(e);
    elements[selectedOverlay].x = p.x;
    elements[selectedOverlay].y = p.y;
    draw();
}

function dragTouch(e) {
    e.preventDefault();
    dragOverlay(e);
}

function stopDrag() {
    draggingOverlay = false;
}

function pointerPosition(e) {
    const rect = canvas.getBoundingClientRect();
    if (e.touches && e.touches.length) {
        return {
            x: e.touches[0].clientX - rect.left,
            y: e.touches[0].clientY - rect.top
        };
    }
    return {
        x: e.offsetX !== undefined ? e.offsetX : e.clientX - rect.left,
        y: e.offsetY !== undefined ? e.offsetY : e.clientY - rect.top
    };
}

function deleteText() {
    if (selectedOverlay !== null) {
        elements.splice(selectedOverlay, 1);
        selectedOverlay = null;
        draw();
        setStatus("Overlay text deleted.");
    }
}

function downloadImage() {
    if (!canvas.width || !canvas.height) {
        setStatus("Upload an image first.");
        return;
    }
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const exportCtx = exportCanvas.getContext("2d");
    renderScene(exportCtx, {
        showDetectedGuides: false,
        showOverlaySelection: false,
        previewInputText: false
    });
    const link = document.createElement("a");
    link.download = "edited.png";
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
}

function saveProject() {
    const payload = {
        overlays: elements
    };
    localStorage.setItem("imageEditorProject", JSON.stringify(payload));
}

function loadSaved() {
    const saved = localStorage.getItem("imageEditorProject");
    if (!saved) {
        elements = [];
        return;
    }
    try {
        const data = JSON.parse(saved);
        elements = Array.isArray(data.overlays)
            ? data.overlays.map((el) => ({
                ...el,
                fontFamily: el.fontFamily || DEFAULT_FONT_FAMILY,
                fontStyle: el.fontStyle || "normal",
                fontWeight: el.fontWeight || "normal"
            }))
            : [];
    } catch {
        elements = [];
    }
}

function selectDetectedIndex(index) {
    if (index < 0 || index >= detectedWords.length) return;
    const d = detectedWords[index];
    ensureMatchedStyle(d);
    selectedDetected = index;
    selectedOverlay = null;
    textInputEl.value = d.text || "";
    fontSizeEl.value = Math.max(10, Math.min(220, Math.round(d.originalSize || d.size || 30)));
    const colorHex = cssColorToHex(d.originalColor || d.color || "#ffffff");
    if (colorHex) colorPickerEl.value = colorHex;
    boldTextEl.checked = (d.originalFontWeight || d.fontWeight || "normal") === "bold";
    italicTextEl.checked = (d.originalFontStyle || d.fontStyle || "normal") === "italic";
    draw();
    renderDetectedList();
    setStatus(`Selected detected text #${index + 1}: "${d.text}". Edit input and click Replace.`);
}

function renderDetectedList() {
    if (!detectedWords.length) {
        detectedListEl.innerHTML = '<div class="detected-item"><span class="detected-meta">No detected text yet.</span></div>';
        return;
    }

    const query = detectedSearchQuery.trim().toLowerCase();
    const rows = detectedWords
        .map((word, index) => ({ word, index }))
        .filter((entry) => {
            if (!query) return true;
            return (entry.word.text || "").toLowerCase().includes(query);
        });

    if (!rows.length) {
        detectedListEl.innerHTML = '<div class="detected-item"><span class="detected-meta">No match for current search.</span></div>';
        return;
    }

    detectedListEl.innerHTML = rows
        .map(({ word, index }) => {
            const safeText = escapeHtml(word.text || "");
            const w = Math.max(0, Math.round(word.x1 - word.x0));
            const h = Math.max(0, Math.round(word.y1 - word.y0));
            const active = index === selectedDetected ? "active" : "";
            return `
                <button type="button" class="detected-item ${active}" data-index="${index}">
                    <span class="detected-text">#${index + 1} ${safeText || "(blank)"}</span>
                    <span class="detected-meta">Box: ${w}x${h}px</span>
                </button>
            `;
        })
        .join("");

    const buttons = detectedListEl.querySelectorAll(".detected-item[data-index]");
    buttons.forEach((btn) => {
        btn.addEventListener("click", () => {
            const index = Number(btn.getAttribute("data-index"));
            selectDetectedIndex(index);
        });
    });
}

function escapeHtml(text) {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function drawPreviewClearPatch(targetCtx, box) {
    const pad = 2;
    const x = Math.max(0, box.x0 - pad);
    const y = Math.max(0, box.y0 - pad);
    const w = Math.min(baseCanvas.width - x, box.x1 - box.x0 + pad * 2);
    const h = Math.min(baseCanvas.height - y, box.y1 - box.y0 + pad * 2);
    targetCtx.fillStyle = sampleBackgroundColor(box);
    targetCtx.fillRect(x, y, w, h);
}

function getCustomFontWeight() {
    return boldTextEl.checked ? "bold" : "normal";
}

function getCustomFontStyle() {
    return italicTextEl.checked ? "italic" : "normal";
}

function fillBoxFromBorderPixels(targetCtx, box, pad = 2) {
    const x0 = Math.max(0, Math.floor(box.x0 - pad));
    const y0 = Math.max(0, Math.floor(box.y0 - pad));
    const x1 = Math.min(baseCanvas.width - 1, Math.ceil(box.x1 + pad));
    const y1 = Math.min(baseCanvas.height - 1, Math.ceil(box.y1 + pad));
    const width = Math.max(1, x1 - x0 + 1);
    const height = Math.max(1, y1 - y0 + 1);
    const image = targetCtx.getImageData(x0, y0, width, height);
    const data = image.data;
    const innerX0 = Math.max(0, Math.floor(box.x0) - x0);
    const innerY0 = Math.max(0, Math.floor(box.y0) - y0);
    const innerX1 = Math.min(width, Math.ceil(box.x1) - x0);
    const innerY1 = Math.min(height, Math.ceil(box.y1) - y0);
    const pixelOffset = (x, y) => (y * width + x) * 4;

    for (let y = innerY0; y < innerY1; y += 1) {
        for (let x = innerX0; x < innerX1; x += 1) {
            const samples = [];
            if (innerX0 - 1 >= 0) samples.push(pixelOffset(innerX0 - 1, y));
            if (innerX1 < width) samples.push(pixelOffset(innerX1, y));
            if (innerY0 - 1 >= 0) samples.push(pixelOffset(x, innerY0 - 1));
            if (innerY1 < height) samples.push(pixelOffset(x, innerY1));
            if (!samples.length) continue;

            let r = 0;
            let g = 0;
            let b = 0;
            samples.forEach((idx) => {
                r += data[idx];
                g += data[idx + 1];
                b += data[idx + 2];
            });

            const i = pixelOffset(x, y);
            data[i] = Math.round(r / samples.length);
            data[i + 1] = Math.round(g / samples.length);
            data[i + 2] = Math.round(b / samples.length);
        }
    }

    targetCtx.putImageData(image, x0, y0);
}

detectedSearchEl.addEventListener("input", function () {
    detectedSearchQuery = detectedSearchEl.value || "";
    renderDetectedList();
});

textInputEl.addEventListener("input", function () {
    if (selectedDetected !== null) {
        autoApplySelectedDetectedText();
        return;
    }

    if (selectedOverlay !== null) {
        elements[selectedOverlay].text = textInputEl.value;
        draw();
    }
});

keepStyleEl.addEventListener("change", function () {
    if (selectedDetected !== null) autoApplySelectedDetectedText();
});

colorPickerEl.addEventListener("input", function () {
    if (selectedDetected !== null) {
        autoApplySelectedDetectedText();
        return;
    }
    if (selectedOverlay !== null) {
        elements[selectedOverlay].color = colorPickerEl.value;
        draw();
    }
});

fontSizeEl.addEventListener("input", function () {
    const size = Math.max(1, Number(fontSizeEl.value) || 30);
    if (selectedDetected !== null) {
        autoApplySelectedDetectedText();
        return;
    }
    if (selectedOverlay !== null) {
        elements[selectedOverlay].size = size;
        draw();
    }
});

boldTextEl.addEventListener("change", function () {
    if (selectedDetected !== null) {
        autoApplySelectedDetectedText();
        return;
    }
    if (selectedOverlay !== null) {
        elements[selectedOverlay].fontWeight = getCustomFontWeight();
        draw();
    }
});

italicTextEl.addEventListener("change", function () {
    if (selectedDetected !== null) {
        autoApplySelectedDetectedText();
        return;
    }
    if (selectedOverlay !== null) {
        elements[selectedOverlay].fontStyle = getCustomFontStyle();
        draw();
    }
});

renderDetectedList();
