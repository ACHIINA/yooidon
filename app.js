const INDICATOR_META = {
  topix: { label: "TOPIX", unit: "pt", decimals: 0 },
  sp500: { label: "S&P 500", unit: "pt", decimals: 0 },
  nikkei225: { label: "日経平均", unit: "円", decimals: 0 },
  usdjpy: { label: "ドル円", unit: "円", decimals: 1 },
  nasdaq_composite: { label: "ナスダック総合", unit: "pt", decimals: 0 },
  nasdaq100: { label: "ナスダック100", unit: "pt", decimals: 0 },
  gdp_cy: { label: "実質GDP成長率（2027年暦年）", unit: "%", decimals: 2 },
  gdp_fy: { label: "実質GDP成長率（2027年度）", unit: "%", decimals: 2 },
};

const VIEW_INDICATORS = {
  main: ["topix", "sp500"],
  nikkei225: ["nikkei225"],
  usdjpy: ["usdjpy"],
  nasdaq: ["nasdaq_composite", "nasdaq100"],
  gdp: ["gdp_cy", "gdp_fy"],
  all: ["topix", "sp500", "nikkei225", "usdjpy", "nasdaq_composite", "nasdaq100", "gdp_cy", "gdp_fy"],
};

const LANE_LABELS = {
  research: "リサーチ公式",
  ceo: "CEOコメント",
  analyst: "アナリスト個人",
  analyst_comment: "アナリスト個人",
  official: "公的機関・公式",
  other: "その他",
};

const state = {
  forecasts: [],
  market: {},
  view: "main",
  lane: "all",
  sortBy: "value_desc",
  query: "",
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
    return { key: "bull", label: "強気" };
  }
  if (/弱気|アンダーウェイト|慎重|下落|警戒|引き下げ/.test(q)) {
    return { key: "bear", label: "慎重・弱気" };
  }
  const num = getNumericValue(f);
  const ref = latestVal ?? medianVal;
  if (num != null && ref != null && ref !== 0) {
    const diff = (num - ref) / Math.abs(ref);
    if (diff >= 0.05) return { key: "bull", label: "強気寄り" };
    if (diff <= -0.05) return { key: "bear", label: "慎重寄り" };
  }
  return { key: "neutral", label: "中立" };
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

function renderSummaryCard(ind) {
  const meta = INDICATOR_META[ind] || { label: ind, unit: "", decimals: 0 };
  const list = state.forecasts.filter((f) => f.indicator === ind);
  const latestObj = state.market?.[ind];
  const latestVal = latestObj?.value != null ? Number(latestObj.value) : null;

  const numericItems = list
    .map((f) => ({ f, num: getNumericValue(f) }))
    .filter((x) => x.num != null);
  const nums = numericItems.map((x) => x.num);
  const median = computeMedian(nums);
  const minVal = nums.length ? Math.min(...nums) : null;
  const maxVal = nums.length ? Math.max(...nums) : null;

  // 分布ドットのスケール範囲（最新値も含める）
  const scalePoints = [...nums];
  if (latestVal != null) scalePoints.push(latestVal);
  const scaleMin = scalePoints.length ? Math.min(...scalePoints) : 0;
  const scaleMax = scalePoints.length ? Math.max(...scalePoints) : 1;
  const span = scaleMax - scaleMin || 1;

  const dotsHtml = numericItems
    .map(({ f, num }) => {
      const pct = ((num - scaleMin) / span) * 100;
      const stance = inferStance(f, median, latestVal);
      const title = `${f.institution}: ${formatForecastValue(f)}（${f.target}）`;
      return `<button type="button" class="dist-dot stance-${stance.key}" style="left:${pct.toFixed(2)}%" data-space-id="${f.space_id}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"></button>`;
    })
    .join("");

  let latestLineHtml = "";
  if (latestVal != null && scalePoints.length) {
    const latestPct = ((latestVal - scaleMin) / span) * 100;
    latestLineHtml = `<div class="dist-latest-line" style="left:${latestPct.toFixed(2)}%"><span class="dist-latest-tag">現在値</span></div>`;
  }

  let medianDiffHtml = "—";
  if (median != null && latestVal != null) {
    const diff = ((median - latestVal) / latestVal) * 100;
    const sign = diff > 0 ? "+" : "";
    medianDiffHtml = `${sign}${diff.toFixed(1)}%`;
  }

  return `
    <article class="summary-card">
      <div class="summary-top">
        <h2 class="summary-title">${escapeHtml(meta.label)}</h2>
        <span class="summary-count">予想 ${list.length}件（数値 ${numericItems.length}件）</span>
      </div>
      <div class="summary-metrics">
        <div class="metric-main">
          <span class="metric-label">中央値</span>
          <span class="metric-value">${formatNumber(median, meta.decimals)}<span class="metric-unit">${escapeHtml(meta.unit)}</span></span>
        </div>
        <div class="metric-sub-group">
          <div class="metric-sub">
            <span class="metric-label">最小 〜 最大</span>
            <span class="metric-sub-val">${minVal != null ? `${formatNumber(minVal, meta.decimals)} 〜 ${formatNumber(maxVal, meta.decimals)}` : "—"}</span>
          </div>
          <div class="metric-sub">
            <span class="metric-label">最新値（乖離）</span>
            <span class="metric-sub-val">${latestVal != null ? `${formatNumber(latestVal, meta.decimals)} (${medianDiffHtml})` : "未取得"}</span>
            <span class="metric-sub-note">${latestVal != null ? `${escapeHtml(latestObj.as_of)} / ${escapeHtml(latestObj.source)}` : escapeHtml(latestObj?.source || "手動更新枠")}</span>
          </div>
        </div>
      </div>
      ${
        numericItems.length
          ? `
        <div class="dist-wrap">
          <div class="dist-header">
            <span>予想分布（ドットをクリックで詳細）</span>
            <div class="dist-legend">
              <span class="legend-item"><i class="legend-dot" style="background:var(--stance-bull)"></i>強気</span>
              <span class="legend-item"><i class="legend-dot" style="background:var(--stance-neutral)"></i>中立</span>
              <span class="legend-item"><i class="legend-dot" style="background:var(--stance-bear)"></i>慎重</span>
            </div>
          </div>
          <div class="dist-track">
            <div class="dist-axis"></div>
            ${latestLineHtml}
            ${dotsHtml}
          </div>
          <div class="dist-scale">
            <span>${formatNumber(scaleMin, meta.decimals)}${escapeHtml(meta.unit)}</span>
            <span>${formatNumber(scaleMax, meta.decimals)}${escapeHtml(meta.unit)}</span>
          </div>
        </div>`
          : ""
      }
    </article>
  `;
}

function renderIndicatorTable(ind) {
  const meta = INDICATOR_META[ind] || { label: ind, unit: "", decimals: 0 };
  const latestObj = state.market?.[ind];
  const latestVal = latestObj?.value != null ? Number(latestObj.value) : null;

  const allIndList = state.forecasts.filter((f) => f.indicator === ind);
  const median = computeMedian(allIndList.map(getNumericValue).filter((v) => v != null));

  // 暫定順位を計算（指標全体で固定ルール通り）
  const scoredAll = allIndList
    .map((f) => ({ f, score: computeScore(f, latestVal) }))
    .filter((x) => x.score != null)
    .sort((a, b) => a.score.absError - b.score.absError || a.score.widthPct - b.score.widthPct);
  const rankMap = new Map();
  scoredAll.forEach((x, idx) => rankMap.set(x.f.space_id, idx + 1));

  // フィルタ適用
  const q = state.query.trim().toLowerCase();
  let filtered = allIndList.filter((f) => {
    if (state.lane !== "all" && normalizeLane(f.lane) !== state.lane) return false;
    if (q) {
      const hay = [f.institution, f.presenter, f.target, f.qualitative, f.logic, f.notes]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // ソート適用
  filtered.sort((a, b) => {
    const va = getNumericValue(a);
    const vb = getNumericValue(b);
    if (state.sortBy === "value_desc") {
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return vb - va;
    }
    if (state.sortBy === "value_asc") {
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return va - vb;
    }
    if (state.sortBy === "error_asc") {
      const ra = rankMap.get(a.space_id) ?? 9999;
      const rb = rankMap.get(b.space_id) ?? 9999;
      return ra - rb;
    }
    if (state.sortBy === "published_desc") {
      return (b.published || "").localeCompare(a.published || "");
    }
    return (a.institution || "").localeCompare(b.institution || "", "ja");
  });

  const rowsHtml = filtered
    .map((f) => {
      const laneKey = normalizeLane(f.lane);
      const laneLabel = LANE_LABELS[laneKey] || laneKey;
      const stance = inferStance(f, median, latestVal);
      const score = computeScore(f, latestVal);
      const rank = rankMap.get(f.space_id);

      let errCell = "—";
      let errClass = "";
      if (score) {
        if (score.isRange && score.inRange) {
          errCell = `レンジ内 (幅${score.widthPct.toFixed(1)}%)`;
          errClass = "err-in";
        } else {
          const sign = score.errorPct > 0 ? "+" : "";
          errCell = `${sign}${score.errorPct.toFixed(1)}%`;
          errClass = score.errorPct >= 0 ? "err-pos" : "err-neg";
        }
      }

      return `
        <tr data-space-id="${f.space_id}">
          <td class="inst-cell">
            ${escapeHtml(f.institution)}
            ${f.presenter ? `<span class="presenter-sub">${escapeHtml(f.presenter)}</span>` : ""}
          </td>
          <td><span class="badge badge-lane-${laneKey}">${escapeHtml(laneLabel)}</span></td>
          <td>${escapeHtml(f.target || "—")}</td>
          <td class="num"><strong>${escapeHtml(formatForecastValue(f))}</strong></td>
          <td><span class="badge badge-stance-${stance.key}">${escapeHtml(stance.label)}</span></td>
          <td class="num ${errClass}">${errCell}</td>
          <td class="num">${rank ? `${rank}位` : "—"}</td>
          <td class="num">${escapeHtml(f.published || "—")}</td>
          <td><button type="button" class="detail-btn" data-space-id="${f.space_id}">詳細</button></td>
        </tr>
      `;
    })
    .join("");

  return `
    <section class="indicator-section">
      <div class="indicator-section-header">
        <h2>${escapeHtml(meta.label)}（${filtered.length} / ${allIndList.length}件）</h2>
        <span class="indicator-section-meta">
          ${latestVal != null ? `最新値: ${formatNumber(latestVal, meta.decimals)} ${escapeHtml(meta.unit)}（${escapeHtml(latestObj.as_of)}）` : "最新値なし（採点待ち）"}
        </span>
      </div>
      ${
        filtered.length
          ? `
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>機関・担当者</th>
                <th>レーン</th>
                <th>対象期間</th>
                <th class="num">予想値</th>
                <th>スタンス</th>
                <th class="num">最新値との乖離</th>
                <th class="num">暫定順位</th>
                <th class="num">発表日</th>
                <th></th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`
          : `<div class="empty-state">条件に一致する予想はありません。</div>`
      }
    </section>
  `;
}

function render() {
  const inds = VIEW_INDICATORS[state.view] || VIEW_INDICATORS.main;
  const summaryEl = document.getElementById("summary-panels");
  summaryEl.className = inds.length === 1 ? "summary-grid single" : "summary-grid";
  summaryEl.innerHTML = inds.map(renderSummaryCard).join("");

  const tablesEl = document.getElementById("tables-container");
  tablesEl.innerHTML = inds.map(renderIndicatorTable).join("");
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

function closeModal() {
  document.getElementById("detail-modal").hidden = true;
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

  document.getElementById("sort-by").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    render();
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    state.query = e.target.value;
    render();
  });

  document.addEventListener("click", (e) => {
    const dot = e.target.closest(".dist-dot");
    if (dot) {
      openModal(dot.dataset.spaceId);
      return;
    }
    const row = e.target.closest("tbody tr[data-space-id]");
    if (row) {
      openModal(row.dataset.spaceId);
      return;
    }
  });

  document.getElementById("modal-close").addEventListener("click", closeModal);
  document.getElementById("detail-modal").addEventListener("click", (e) => {
    if (e.target.id === "detail-modal") closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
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

    document.getElementById("meta-count").textContent = `登録予想: ${state.forecasts.length}件`;
    document.getElementById("meta-updated").textContent = `市場データ更新: ${state.market.updated_at || "—"}`;

    bindEvents();
    render();
  } catch (err) {
    document.getElementById("tables-container").innerHTML =
      `<div class="empty-state">データの読み込みに失敗しました: ${escapeHtml(err.message)}</div>`;
  }
}

init();
