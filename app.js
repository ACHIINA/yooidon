const INDICATOR_META = {
  topix: { label: "TOPIX", unit: "pt", decimals: 0 },
  sp500: { label: "S&P 500", unit: "pt", decimals: 0 },
  nikkei225: { label: "日経平均", unit: "円", decimals: 0 },
  usdjpy: { label: "ドル円", unit: "円", decimals: 1 },
  nasdaq_composite: { label: "ナスダック総合", unit: "pt", decimals: 0 },
  nasdaq100: { label: "ナスダック100", unit: "pt", decimals: 0 },
  gdp_cy: { label: "実質GDP（2027年暦年）", unit: "%", decimals: 2 },
  gdp_fy: { label: "実質GDP（2027年度）", unit: "%", decimals: 2 },
};

const VIEW_INDICATORS = {
  main: ["topix", "sp500"],
  nikkei225: ["nikkei225"],
  usdjpy: ["usdjpy"],
  nasdaq: ["nasdaq_composite", "nasdaq100"],
  gdp: ["gdp_cy", "gdp_fy"],
};

const LANE_LABELS = {
  research: "リサーチ公式",
  ceo: "CEOコメント",
  analyst: "アナリスト個人",
  analyst_comment: "アナリスト個人",
  official: "公的機関・公式",
  other: "その他",
};

const STANCE_COLORS = {
  bull: { bar: "#22c55e", dot: "#4ade80", fill: "rgba(34, 197, 94, 0.24)" },
  neutral: { bar: "#94a3b8", dot: "#cbd5e1", fill: "rgba(148, 163, 184, 0.22)" },
  bear: { bar: "#ef4444", dot: "#f87171", fill: "rgba(239, 68, 68, 0.24)" },
};

const state = {
  forecasts: [],
  market: {},
  view: "main",
  lane: "all",
};

function normalizeLane(lane) {
  if (lane === "analyst_comment") return "analyst";
  return LANE_LABELS[lane] ? lane : "other";
}

function getNumericValue(f) {
  if (f.value != null) return Number(f.value);
  if (f.range_low != null && f.range_high != null) {
    return (Number(f.range_low) + Number(f.range_high)) / 2;
  }
  return null;
}

function formatNumber(val, decimals = 0) {
  if (val == null || Number.isNaN(val)) return "—";
  return Number(val).toLocaleString("ja-JP", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatForecastValue(f) {
  const meta = INDICATOR_META[f.indicator] || { unit: f.unit || "", decimals: 0 };
  if (f.value != null) {
    return `${formatNumber(f.value, meta.decimals)}${meta.unit ? " " + meta.unit : ""}`;
  }
  if (f.range_low != null && f.range_high != null) {
    return `${formatNumber(f.range_low, meta.decimals)}〜${formatNumber(f.range_high, meta.decimals)}${meta.unit ? " " + meta.unit : ""}`;
  }
  return f.value_text || "—";
}

function computeScore(f, latestVal) {
  if (!latestVal || (f.value == null && (f.range_low == null || f.range_high == null))) {
    return null;
  }
  if (f.range_low != null && f.range_high != null) {
    const inRange = f.range_low <= latestVal && latestVal <= f.range_high;
    const widthPct = ((f.range_high - f.range_low) / latestVal) * 100;
    const errorPct = inRange
      ? 0
      : (Math.min(Math.abs(f.range_low - latestVal), Math.abs(f.range_high - latestVal)) / latestVal) * 100;
    return { inRange, errorPct, absError: Math.abs(errorPct), widthPct, isRange: true };
  }
  const errorPct = ((f.value - latestVal) / latestVal) * 100;
  return { inRange: false, errorPct, absError: Math.abs(errorPct), widthPct: 0, isRange: false };
}

function inferStance(f, medianVal, latestVal) {
  const q = (f.qualitative || "") + " " + (f.value_text || "");
  if (/強気|オーバーウェイト|魅力的|上昇|買い|強め/.test(q) && !/弱気|アンダーウェイト|引き下げ/.test(q)) {
    return "bull";
  }
  if (/弱気|アンダーウェイト|慎重|下落|警戒|引き下げ/.test(q)) {
    return "bear";
  }
  const num = getNumericValue(f);
  const ref = latestVal ?? medianVal;
  if (num != null && ref != null && ref !== 0) {
    const diff = (num - ref) / Math.abs(ref);
    if (diff >= 0.05) return "bull";
    if (diff <= -0.05) return "bear";
  }
  return "neutral";
}

function computeMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortName(name, maxLen = 12) {
  const s = String(name || "");
  return s.length > maxLen ? s.slice(0, maxLen - 1) + "…" : s;
}

function renderChartPanel(ind) {
  const meta = INDICATOR_META[ind] || { label: ind, unit: "", decimals: 0 };
  const allList = state.forecasts.filter((f) => f.indicator === ind);
  const list = allList.filter((f) => state.lane === "all" || normalizeLane(f.lane) === state.lane);

  const latestObj = state.market?.[ind];
  const latestVal = latestObj?.value != null ? Number(latestObj.value) : null;

  const nums = list.map(getNumericValue).filter((v) => v != null);
  const median = computeMedian(nums);
  const minVal = nums.length ? Math.min(...nums) : null;
  const maxVal = nums.length ? Math.max(...nums) : null;

  // ソート：予想値が高い順、数値なしは末尾
  const sorted = [...list].sort((a, b) => {
    const va = getNumericValue(a);
    const vb = getNumericValue(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    return vb - va;
  });

  // スケール範囲（余白込み）
  const scalePts = [];
  sorted.forEach((f) => {
    if (f.value != null) scalePts.push(Number(f.value));
    if (f.range_low != null) scalePts.push(Number(f.range_low));
    if (f.range_high != null) scalePts.push(Number(f.range_high));
  });
  if (latestVal != null) scalePts.push(latestVal);
  const rawMin = scalePts.length ? Math.min(...scalePts) : 0;
  const rawMax = scalePts.length ? Math.max(...scalePts) : 1;
  const pad = (rawMax - rawMin || 1) * 0.08;
  const sMin = rawMin - pad;
  const sMax = rawMax + pad;
  const sSpan = sMax - sMin || 1;

  // SVG 座標系（viewBox を固定比率で大きく描き、パネルいっぱいにフィット）
  const W = 720;
  const topMargin = 26;
  const bottomMargin = 24;
  const leftMargin = 158;
  const rightMargin = 86;
  const plotW = W - leftMargin - rightMargin;
  const rowCount = Math.max(sorted.length, 1);
  const rowH = Math.max(22, Math.min(38, Math.floor(480 / rowCount)));
  const H = topMargin + rowCount * rowH + bottomMargin;

  const xOf = (val) => leftMargin + ((val - sMin) / sSpan) * plotW;

  // グリッド線（4本）
  const gridTicks = [0, 0.33, 0.67, 1].map((t) => sMin + sSpan * t);
  const gridHtml = gridTicks
    .map((v) => {
      const x = xOf(v).toFixed(1);
      return `
        <line x1="${x}" y1="${topMargin}" x2="${x}" y2="${H - bottomMargin}" stroke="#1f2937" stroke-width="1" />
        <text x="${x}" y="${H - 7}" text-anchor="middle" class="svg-axis-label">${formatNumber(v, meta.decimals)}</text>
      `;
    })
    .join("");

  // 中央値ライン
  let medianLineSvg = "";
  if (median != null) {
    const mx = xOf(median).toFixed(1);
    medianLineSvg = `
      <line x1="${mx}" y1="${topMargin - 4}" x2="${mx}" y2="${H - bottomMargin}" stroke="#94a3b8" stroke-width="1.8" stroke-dasharray="4 3" />
      <text x="${mx}" y="14" text-anchor="middle" class="svg-ref-label" fill="#cbd5e1">中央値 ${formatNumber(median, meta.decimals)}</text>
    `;
  }

  // 現在値ライン
  let latestLineSvg = "";
  if (latestVal != null) {
    const lx = xOf(latestVal).toFixed(1);
    latestLineSvg = `
      <line x1="${lx}" y1="${topMargin - 4}" x2="${lx}" y2="${H - bottomMargin}" stroke="#60a5fa" stroke-width="2.2" />
      <text x="${lx}" y="14" text-anchor="middle" class="svg-ref-label" fill="#60a5fa">現在値 ${formatNumber(latestVal, meta.decimals)}</text>
    `;
  }

  // 各機関の行（バー＋ドット＋ラベル）
  const baseX = latestVal != null ? xOf(latestVal) : leftMargin;
  const rowsSvg = sorted
    .map((f, idx) => {
      const yTop = topMargin + idx * rowH;
      const yMid = yTop + rowH / 2;
      const stance = inferStance(f, median, latestVal);
      const colors = STANCE_COLORS[stance];
      const isCeo = normalizeLane(f.lane) === "ceo";

      let shapeSvg = "";
      if (f.range_low != null && f.range_high != null) {
        const x1 = xOf(Number(f.range_low));
        const x2 = xOf(Number(f.range_high));
        const bw = Math.max(4, x2 - x1);
        const barH = Math.min(12, rowH * 0.45);
        shapeSvg = `
          <rect x="${x1.toFixed(1)}" y="${(yMid - barH / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${colors.fill}" stroke="${colors.bar}" stroke-width="1.5" />
          <circle cx="${x1.toFixed(1)}" cy="${yMid.toFixed(1)}" r="4" fill="${colors.dot}" />
          <circle cx="${x2.toFixed(1)}" cy="${yMid.toFixed(1)}" r="4" fill="${colors.dot}" />
          <text x="${(x2 + 8).toFixed(1)}" y="${(yMid + 4).toFixed(1)}" class="svg-val-text">${formatNumber(f.range_low, meta.decimals)}〜${formatNumber(f.range_high, meta.decimals)}</text>
        `;
      } else if (f.value != null) {
        const x = xOf(Number(f.value));
        const xStart = Math.min(baseX, x);
        const bw = Math.max(2, Math.abs(x - baseX));
        const barH = Math.min(10, rowH * 0.36);
        shapeSvg = `
          <rect x="${xStart.toFixed(1)}" y="${(yMid - barH / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${colors.fill}" />
          <line x1="${xStart.toFixed(1)}" y1="${yMid.toFixed(1)}" x2="${(xStart + bw).toFixed(1)}" y2="${yMid.toFixed(1)}" stroke="${colors.bar}" stroke-width="2.5" />
          <circle cx="${x.toFixed(1)}" cy="${yMid.toFixed(1)}" r="5.5" fill="${colors.dot}" stroke="#0f172a" stroke-width="1.5" />
          <text x="${(x + 9).toFixed(1)}" y="${(yMid + 4).toFixed(1)}" class="svg-val-text">${formatNumber(f.value, meta.decimals)}</text>
        `;
      } else {
        shapeSvg = `
          <text x="${leftMargin + 6}" y="${(yMid + 4).toFixed(1)}" class="svg-val-muted">${escapeHtml(shortName(f.value_text || f.qualitative || "目標値なし", 28))}</text>
        `;
      }

      return `
        <g class="svg-row-group" data-space-id="${f.space_id}">
          <rect x="0" y="${yTop}" width="${W}" height="${rowH}" rx="4" class="svg-row-bg" />
          <text x="${leftMargin - 10}" y="${(yMid + 4).toFixed(1)}" text-anchor="end" class="svg-inst-text">
            ${isCeo ? `<tspan class="svg-lane-ceo">[CEO] </tspan>` : ""}${escapeHtml(shortName(f.institution, isCeo ? 9 : 12))}
          </text>
          ${shapeSvg}
        </g>
      `;
    })
    .join("");

  let diffPill = "";
  if (median != null && latestVal != null) {
    const diff = ((median - latestVal) / latestVal) * 100;
    const sign = diff > 0 ? "+" : "";
    diffPill = `<span class="kpi-diff-pill ${diff < 0 ? "neg" : ""}">${sign}${diff.toFixed(1)}%</span>`;
  }

  return `
    <section class="chart-panel">
      <div class="panel-head">
        <div class="panel-title-group">
          <h2 class="panel-title">${escapeHtml(meta.label)}</h2>
          <span class="panel-count">${list.length}件</span>
        </div>
        <div class="panel-kpis">
          <div class="kpi-inline">
            <span class="kpi-inline-label">中央値</span>
            <span class="kpi-inline-val">${formatNumber(median, meta.decimals)}<small style="font-size:0.72em;margin-left:2px">${escapeHtml(meta.unit)}</small></span>
            ${diffPill}
          </div>
          <div class="kpi-inline">
            <span class="kpi-inline-label">幅</span>
            <span class="kpi-inline-sub">${minVal != null ? `${formatNumber(minVal, meta.decimals)}〜${formatNumber(maxVal, meta.decimals)}` : "—"}</span>
          </div>
          <div class="kpi-inline">
            <span class="kpi-inline-label">現在値</span>
            <span class="kpi-inline-sub">${latestVal != null ? formatNumber(latestVal, meta.decimals) : "未取得"}</span>
          </div>
        </div>
      </div>
      <div class="chart-body">
        <div class="chart-legend-bar">
          <span>各機関をクリックで詳細（前提・論理・出典）</span>
          <div class="legend-items">
            <span class="legend-item"><i class="legend-dot" style="background:var(--stance-bull-bar)"></i>強気</span>
            <span class="legend-item"><i class="legend-dot" style="background:var(--stance-neutral-bar)"></i>中立</span>
            <span class="legend-item"><i class="legend-dot" style="background:var(--stance-bear-bar)"></i>慎重</span>
            <span class="legend-item"><i class="legend-line-median"></i>中央値</span>
            <span class="legend-item"><i class="legend-line-latest"></i>現在値</span>
          </div>
        </div>
        <div class="chart-svg-wrap">
          <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
            ${gridHtml}
            ${medianLineSvg}
            ${latestLineSvg}
            ${rowsSvg}
          </svg>
        </div>
      </div>
    </section>
  `;
}

function render() {
  const inds = VIEW_INDICATORS[state.view] || VIEW_INDICATORS.main;
  const stage = document.getElementById("chart-stage");
  stage.className = inds.length === 1 ? "stage single" : "stage";
  stage.innerHTML = inds.map(renderChartPanel).join("");
}

function openModal(spaceId) {
  const f = state.forecasts.find((x) => String(x.space_id) === String(spaceId));
  if (!f) return;

  const meta = INDICATOR_META[f.indicator] || { label: f.indicator, unit: "" };
  const laneKey = normalizeLane(f.lane);
  const latestObj = state.market?.[f.indicator];
  const latestVal = latestObj?.value != null ? Number(latestObj.value) : null;
  const score = computeScore(f, latestVal);

  document.getElementById("modal-badges").innerHTML = `
    <span class="badge badge-lane-${laneKey}">${escapeHtml(LANE_LABELS[laneKey] || laneKey)}</span>
    <span class="badge badge-lane-other">${escapeHtml(meta.label)}</span>
  `;
  document.getElementById("modal-title").textContent = f.institution;
  document.getElementById("modal-presenter").textContent = f.presenter || "";

  const errText = score
    ? score.isRange && score.inRange
      ? `レンジ内（幅 ${score.widthPct.toFixed(1)}%）`
      : `${score.errorPct > 0 ? "+" : ""}${score.errorPct.toFixed(1)}%`
    : "—";

  const blocks = [
    ["定性主張", f.qualitative],
    ["前提条件", f.assumptions],
    ["論理・見通し", f.logic],
    ["リスク要因", f.risks],
    ["改定理由", f.revision_reason],
    ["備考・出典注記", f.notes],
  ]
    .filter(([, text]) => text && String(text).trim())
    .map(
      ([label, text]) => `
      <div class="detail-block">
        <h3>${escapeHtml(label)}</h3>
        <p>${escapeHtml(text)}</p>
      </div>`
    )
    .join("");

  const sourceHtml = f.source_url
    ? `<div class="detail-block detail-source">
        <h3>出典</h3>
        <p><a href="${escapeHtml(f.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(f.source_title || f.source_url)}</a></p>
      </div>`
    : f.source_title
    ? `<div class="detail-block"><h3>出典</h3><p>${escapeHtml(f.source_title)}</p></div>`
    : "";

  document.getElementById("modal-body").innerHTML = `
    <div class="modal-kv">
      <div class="modal-kv-item">
        <span>予想値（${escapeHtml(f.target || "—")}）</span>
        <strong>${escapeHtml(formatForecastValue(f))}</strong>
      </div>
      <div class="modal-kv-item">
        <span>最新値との乖離（暫定）</span>
        <strong>${escapeHtml(errText)}</strong>
      </div>
      <div class="modal-kv-item">
        <span>発表日</span>
        <strong>${escapeHtml(f.published || "—")}</strong>
      </div>
    </div>
    ${blocks}
    ${sourceHtml}
  `;

  document.getElementById("detail-modal").hidden = false;
}

function closeModals() {
  document.getElementById("detail-modal").hidden = true;
  document.getElementById("rules-modal").hidden = true;
}

function bindEvents() {
  document.getElementById("indicator-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    state.view = btn.dataset.view;
    render();
  });

  document.getElementById("filter-lane").addEventListener("change", (e) => {
    state.lane = e.target.value;
    render();
  });

  document.getElementById("btn-rules").addEventListener("click", () => {
    document.getElementById("rules-modal").hidden = false;
  });

  document.addEventListener("click", (e) => {
    const row = e.target.closest(".svg-row-group[data-space-id]");
    if (row) {
      openModal(row.dataset.spaceId);
      return;
    }
  });

  document.getElementById("modal-close").addEventListener("click", closeModals);
  document.getElementById("rules-close").addEventListener("click", closeModals);
  document.getElementById("detail-modal").addEventListener("click", (e) => {
    if (e.target.id === "detail-modal") closeModals();
  });
  document.getElementById("rules-modal").addEventListener("click", (e) => {
    if (e.target.id === "rules-modal") closeModals();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModals();
  });
}

async function init() {
  try {
    const [forecastsRes, marketRes] = await Promise.all([
      fetch("data/forecasts.json"),
      fetch("data/market.json"),
    ]);
    state.forecasts = forecastsRes.ok ? await forecastsRes.json() : [];
    state.market = marketRes.ok ? await marketRes.json() : {};

    document.getElementById("meta-badge").textContent = `${state.forecasts.length}件`;
    document.getElementById("rules-updated").textContent = `市場データ更新: ${state.market.updated_at || "—"}`;

    bindEvents();
    render();
  } catch (err) {
    document.getElementById("chart-stage").innerHTML =
      `<div style="padding:24px;color:#b91c1c">データの読み込みに失敗しました: ${escapeHtml(err.message)}</div>`;
  }
}

init();
