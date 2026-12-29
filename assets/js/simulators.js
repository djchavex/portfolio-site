/* Eight deterministic, client-side simulator engines.
   No network calls; every result comes from sanitized case fixtures. */

const ENGINE_LABELS = {
  policy: "Access boundary simulator",
  telemetry: "Telemetry & trace console",
  controls: "Control coverage mapper",
  evals: "Evaluation gate",
  network: "Reachability lab",
  docs: "Documentation drift console",
  router: "Routing inspector",
  labcontrol: "Lab control and cutover validator",
};

const STATUS_LABELS = {
  pass: "pass",
  fail: "fail",
  skip: "skip",
  queued: "queued",
  drift: "drift",
  missing: "missing",
  obsolete: "obsolete",
  match: "match",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function localTime() {
  return new Date().toISOString().slice(11, 19) + "Z";
}

function fmtNumber(value) {
  return Number(value).toLocaleString("en-US");
}

function fmtMs(value) {
  const numeric = Number(value);
  if (numeric >= 1000) {
    return `${(numeric / 1000).toFixed(numeric >= 10000 ? 1 : 2)} s`;
  }
  return `${Math.round(numeric)} ms`;
}

function maskSensitivePreview(value) {
  let text = String(value ?? "");
  text = text.replace(
    /^(\s*(?:authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie|x-auth-token|x-refund-signature)\s*[:=]\s*).*$/gim,
    "$1[REDACTED]",
  );
  text = text.replace(/\bBearer\s+(?!\[REDACTED)[A-Za-z0-9][A-Za-z0-9._~+/=-]{5,}/gi, "Bearer [REDACTED]");
  text = text.replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED-AWS-KEY]");
  text = text.replace(/\bsk-ant-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED-KEY]");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED-KEY]");
  text = text.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED-JWT]");
  return text;
}

function shell(ctx, engineBadge = "LOCAL STATE MACHINE") {
  const { config, container } = ctx;
  container.innerHTML = `
    <div class="sim-shell">
      <header class="sim-head">
        <div>
          <span class="sim-engine">[ ${escapeHtml(ENGINE_LABELS[config.engine] || "Interactive lab")} ]</span>
          <h3>${escapeHtml(config.title)}</h3>
          <p>${escapeHtml(config.description || "")}</p>
        </div>
        <span class="sim-badge">${escapeHtml(engineBadge)}</span>
      </header>
      <div class="sim-body">
        <div class="sim-controls"></div>
        <div class="sim-stage" aria-live="polite"></div>
      </div>
      <div class="sim-footer-note">Fixture-driven and local: no requests leave this tab. Results show the case model, not a live service.</div>
    </div>
  `;
  ctx.controls = container.querySelector(".sim-controls");
  ctx.stage = container.querySelector(".sim-stage");
}

function optionsHtml(items, selected) {
  return items
    .map(
      (item) =>
        `<option value="${escapeHtml(item.value)}"${item.value === selected ? " selected" : ""}>${escapeHtml(item.label)}</option>`,
    )
    .join("");
}

function auditEntryHtml(entry) {
  return `
    <div class="audit-entry ${entry.allowed ? "is-allow" : "is-deny"}">
      <b>${escapeHtml(entry.time)}</b> · ${escapeHtml(entry.subject)} → <b>${escapeHtml(entry.decision)}</b><br>
      ${escapeHtml(entry.operation)} — ${escapeHtml(entry.reason)}
    </div>
  `;
}

export function initSimulator(container, caseData) {
  const ctx = { container, caseData, config: caseData.simulator, state: {} };
  const dispatcher = {
    policy: mountPolicy,
    telemetry: mountTelemetry,
    controls: mountControls,
    evals: mountEvals,
    network: mountNetwork,
    docs: mountDocs,
    router: mountRouter,
    labcontrol: mountLabControl,
  };
  const mount = dispatcher[ctx.config.engine];
  if (!mount) {
    container.innerHTML = '<div class="app-loading">This simulator engine is not available.</div>';
    return;
  }
  mount(ctx);
}

/* ==========================================================================
   Policy / request boundary
   ========================================================================== */

function mountPolicy(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  const allowLabel = config.allowedLabel || "ALLOW";
  const denyLabel = config.deniedLabel || "DENY";
  const resultTitle = config.resultTitle || "Policy decision";
  state.subject = config.initial.subject;
  state.resource = config.initial.resource;
  state.action = config.initial.action;
  state.payload = config.initial.payload || "";
  state.logs = [];
  state.result = null;
  shell(ctx, "DETERMINISTIC POLICY");
  const { controls, stage } = ctx;

  const subjectOptions = optionsHtml(config.subjects.map((s) => ({ value: s.id, label: s.label })), state.subject);
  const resourceOptions = optionsHtml(config.resources.map((r) => ({ value: r.id, label: r.label })), state.resource);

  controls.innerHTML = `
    <form class="sim-form" data-policy-form>
      <div class="sim-field">
        <label for="policy-subject">${escapeHtml(config.subjectLabel)}</label>
        <select id="policy-subject" data-field="subject">${subjectOptions}</select>
        <span class="sim-field-hint" data-subject-hint></span>
      </div>
      <div class="sim-field">
        <label for="policy-resource">${escapeHtml(config.resourceLabel)}</label>
        <select id="policy-resource" data-field="resource">${resourceOptions}</select>
      </div>
      <div class="sim-field">
        <label for="policy-action">${escapeHtml(config.actionLabel)}</label>
        <select id="policy-action" data-field="action"></select>
      </div>
      <div class="sim-field">
        <label for="policy-payload">${escapeHtml(config.payloadLabel || "Payload")}</label>
        <textarea id="policy-payload" data-field="payload" spellcheck="false"></textarea>
        <span class="sim-field-hint">${escapeHtml(config.payloadNote || "Sensitive header names and token patterns are masked before request details are shown.")}</span>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="submit">${escapeHtml(config.executeLabel || "Execute request")}</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
    </form>
    <p class="sim-note">${escapeHtml(config.evidenceLabel || "Evidence")}: ${escapeHtml(config.evidence || "See case artifacts above.")}</p>
  `;

  const form = controls.querySelector("[data-policy-form]");
  const subjectEl = controls.querySelector("#policy-subject");
  const resourceEl = controls.querySelector("#policy-resource");
  const actionEl = controls.querySelector("#policy-action");
  const payloadEl = controls.querySelector("#policy-payload");
  const subjectHint = controls.querySelector("[data-subject-hint]");

  function subject() {
    return config.subjects.find((item) => item.id === state.subject) || config.subjects[0];
  }
  function resource() {
    return config.resources.find((item) => item.id === state.resource) || config.resources[0];
  }
  function action() {
    return config.actions.find((item) => item.id === state.action) || config.actions[0];
  }

  function updateSubjectHint() {
    subjectHint.textContent = subject()?.detail || "";
  }

  function refreshActionOptions(selected) {
    const available = config.actions.filter((item) => item.resource === state.resource);
    if (!available.some((item) => item.id === state.action)) {
      state.action = available[0]?.id || "";
    }
    actionEl.innerHTML = available
      .map((item) => `<option value="${escapeHtml(item.id)}"${item.id === state.action ? " selected" : ""}>${escapeHtml(item.label)}</option>`)
      .join("");
    if (selected) actionEl.value = selected;
  }

  function syncControls() {
    subjectEl.value = state.subject;
    resourceEl.value = state.resource;
    payloadEl.value = state.payload;
    refreshActionOptions(state.action);
    updateSubjectHint();
  }

  function emptyStage() {
    stage.innerHTML = `
      <div class="sim-empty">
        <div>
          <p class="sim-kicker">[ waiting for a request ]</p>
          <p style="margin-top:8px">Choose an actor, surface and operation, then execute the request to see the policy decision, redacted preview and audit entry.</p>
        </div>
      </div>
    `;
  }

  function execute() {
    const currentSubject = subject();
    const currentAction = action();
    const currentResource = resource();
    const allowed = currentSubject.grants.includes(currentAction.id);
    const reason = allowed
      ? currentSubject.allowReasons?.[currentAction.id] || currentAction.allowReason || `Granted under ${currentAction.required}.`
      : currentSubject.denyReasons?.[currentAction.id] || currentAction.denyReason || config.defaultDenyReason;
    state.logs.unshift({
      time: localTime(),
      subject: currentSubject.label,
      operation: `${currentAction.label}${currentResource ? ` · ${currentResource.label}` : ""}`,
      decision: allowed ? allowLabel : denyLabel,
      allowed,
      reason,
    });
    state.logs = state.logs.slice(0, 6);
    state.result = { allowed, reason };
    renderPolicyStage(ctx);
  }

  function renderPolicyStage(innerContext) {
    const current = innerContext.state.result;
    if (!current) {
      emptyStage();
      return;
    }
    const currentSubject = subject();
    const currentAction = action();
    const currentResource = resource();
    const payload = state.payload || "";
    const redacted = maskSensitivePreview(payload);
    stage.innerHTML = `
      <div class="result-panel">
        <div class="result-head">
          <h4>${escapeHtml(resultTitle)}</h4>
          <span class="mini-label">${escapeHtml(currentAction.required || "policy check")}</span>
        </div>
        <div class="result-body">
          <div class="verdict">
            <span class="verdict-mark ${current.allowed ? "is-allow" : "is-deny"}">${escapeHtml(current.allowed ? allowLabel : denyLabel)}</span>
            <div class="verdict-copy">
              <strong>${escapeHtml(currentAction.label)}</strong>
              <p>${escapeHtml(current.reason)}</p>
            </div>
          </div>
          <dl class="meta-grid">
            <div class="meta-item"><dt>${escapeHtml(config.subjectLabel)}</dt><dd>${escapeHtml(currentSubject.label)}</dd></div>
            <div class="meta-item"><dt>${escapeHtml(config.resourceLabel)}</dt><dd>${escapeHtml(currentResource?.label || "—")}</dd></div>
            <div class="meta-item"><dt>Required proof</dt><dd><code>${escapeHtml(currentAction.required || "—")}</code></dd></div>
            <div class="meta-item"><dt>Risk / sensitivity</dt><dd>${escapeHtml((currentAction.risk || "medium").toUpperCase())}</dd></div>
            <div class="meta-item" style="grid-column:1/-1"><dt>Blast radius</dt><dd>${escapeHtml(currentSubject.blastRadius || "Not recorded for this actor.")}</dd></div>
          </dl>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Request preview</h4><span class="mini-label">${escapeHtml(config.payloadPreviewLabel || "HEADERS / INPUT REDACTED")}</span></div>
        <div class="result-body">
          ${payload.trim() ? `<pre class="mini-code">${escapeHtml(redacted)}</pre>` : '<p class="sim-note">No extra header or argument payload was supplied.</p>'}
          <p class="privacy-note">${escapeHtml(config.payloadNote || "Sensitive header names and token patterns are masked before request details are shown.")}</p>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Structured audit trail</h4><span class="mini-label">${state.logs.length} EVENT${state.logs.length === 1 ? "" : "S"}</span></div>
        <div class="result-body">
          <div class="audit-log">${state.logs.map(auditEntryHtml).join("")}</div>
        </div>
      </div>
      <p class="source-note">${escapeHtml(config.evidenceLabel || "Evidence")}: ${escapeHtml(config.evidence || "")}</p>
    `;
  }

  subjectEl.addEventListener("change", () => {
    state.subject = subjectEl.value;
    updateSubjectHint();
  });
  resourceEl.addEventListener("change", () => {
    state.resource = resourceEl.value;
    refreshActionOptions();
  });
  actionEl.addEventListener("change", () => {
    state.action = actionEl.value;
  });
  payloadEl.addEventListener("input", () => {
    state.payload = payloadEl.value;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.subject = subjectEl.value;
    state.resource = resourceEl.value;
    state.action = actionEl.value;
    state.payload = payloadEl.value;
    execute();
  });
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const name = button.dataset.action;
    if (name === "failure") {
      state.subject = config.failure.subject;
      state.resource = config.failure.resource;
      state.action = config.failure.action;
      state.payload = config.failure.payload ?? "";
      state.logs = [];
      syncControls();
      execute();
    } else if (name === "reset") {
      state.subject = config.initial.subject;
      state.resource = config.initial.resource;
      state.action = config.initial.action;
      state.payload = config.initial.payload || "";
      state.logs = [];
      state.result = null;
      syncControls();
      renderPolicyStage(ctx);
    }
  });
  syncControls();
  emptyStage();
}

/* ==========================================================================
   Telemetry & trace console
   ========================================================================== */

function chartSvg(config, scenario) {
  const labels = config.labels || [];
  const series = scenario.series || {};
  const all = ["p50", "p95", "p99"].flatMap((key) => series[key] || []);
  const maxValue = Math.max(1, ...all);
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  const step = magnitude / 2;
  const yMax = Math.ceil(maxValue / step) * step;
  const W = 760;
  const H = 270;
  const left = 48;
  const right = 18;
  const top = 26;
  const bottom = 36;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const x = (index) => left + (labels.length <= 1 ? plotW / 2 : (index / (labels.length - 1)) * plotW);
  const y = (value) => top + plotH - (value / yMax) * plotH;
  const gridCount = 4;
  let grid = "";
  for (let tick = 0; tick <= gridCount; tick += 1) {
    const value = (yMax / gridCount) * tick;
    const py = y(value);
    grid += `<line class="chart-grid-line" x1="${left}" y1="${py}" x2="${W - right}" y2="${py}"></line>`;
    grid += `<text class="chart-axis-label" x="${left - 8}" y="${py + 3}" text-anchor="end">${escapeHtml(fmtMs(value))}</text>`;
  }
  const labelEvery = labels.length > 10 ? 2 : 1;
  const xLabels = labels
    .map((label, index) =>
      index % labelEvery === 0
        ? `<text class="chart-axis-label" x="${x(index)}" y="${H - 15}" text-anchor="middle">${escapeHtml(label)}</text>`
        : "",
    )
    .join("");

  const colors = { p50: "var(--muted)", p95: "var(--accent)", p99: "var(--crimson)" };
  const lines = ["p50", "p95", "p99"]
    .map((key) => {
      const values = series[key] || [];
      if (!values.length) return "";
      const points = values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
      const dots = values
        .map(
          (value, index) =>
            `<circle cx="${x(index)}" cy="${y(value)}" r="2.2" fill="${colors[key]}" opacity="0.86"><title>${key} · ${escapeHtml(labels[index] || index)} · ${fmtMs(value)}</title></circle>`,
        )
        .join("");
      return `<polyline class="chart-series ${key}" points="${points}"></polyline>${dots}`;
    })
    .join("");

  const markers = (scenario.markers || [])
    .map((marker) => {
      const mx = x(Math.max(0, Math.min(labels.length - 1, marker.index)));
      const anchor = mx > W - 180 ? "end" : "start";
      const tx = anchor === "end" ? mx - 6 : mx + 6;
      return `
        <line class="chart-marker tone-${escapeHtml(marker.tone || "warn")}" x1="${mx}" y1="${top}" x2="${mx}" y2="${top + plotH}"></line>
        <text class="chart-marker-label" x="${tx}" y="${top + 10}" text-anchor="${anchor}">${escapeHtml(marker.label)}</text>
      `;
    })
    .join("");

  return `
    <svg class="telemetry-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(config.title)}: modeled p50, p95 and p99 latency by ${escapeHtml(config.xTitle || "buckets")}. ${escapeHtml(scenario.caption || "")}">
      <text class="chart-axis-label" x="8" y="14">${escapeHtml(config.unit || "ms")} · modeled view</text>
      ${grid}
      ${xLabels}
      ${markers}
      ${lines}
    </svg>
  `;
}

function mountTelemetry(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  state.scenario = config.initial;
  let current = config.scenarios.find((item) => item.id === state.scenario) || config.scenarios[0];
  state.spanIndex = Math.max(0, current.spans.findIndex((span) => span.status === "error" || span.status === "warn"));
  shell(ctx, "SIMULATED TELEMETRY");
  const { controls, stage } = ctx;

  controls.innerHTML = `
    <div class="sim-form">
      <div class="sim-field">
        <label for="telemetry-scenario">Scenario</label>
        <select id="telemetry-scenario" data-field="scenario">
          ${optionsHtml(config.scenarios.map((item) => ({ value: item.id, label: item.label })), state.scenario)}
        </select>
        <span class="sim-field-hint">Switch between the observed incident view and the documented target. Headline numbers are anchored to the case.</span>
      </div>
      <div class="sim-actions">
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset view</button>
      </div>
    </div>
    <p class="sim-note">The chart is a modeled operator view. Headline metrics, error counts and trace ids come from the case evidence; the target series is explicitly a what-if.</p>
  `;
  const scenarioEl = controls.querySelector("#telemetry-scenario");

  function scenario(id) {
    return config.scenarios.find((item) => item.id === id) || config.scenarios[0];
  }

  function setScenario(id) {
    state.scenario = id;
    const next = scenario(id);
    state.spanIndex = Math.max(0, next.spans.findIndex((span) => span.status === "error" || span.status === "warn"));
    if (state.spanIndex < 0) state.spanIndex = 0;
    scenarioEl.value = id;
    renderStage();
  }

  function renderStage() {
    const active = scenario(state.scenario);
    const spans = active.spans || [];
    const activeSpan = spans[state.spanIndex] || spans[0] || { name: "", detail: "", service: "", duration: 0, status: "ok" };
    const maxSpan = Math.max(1, ...spans.map((span) => span.start + span.duration));
    stage.innerHTML = `
      <div class="scenario-tabs" role="tablist" aria-label="Telemetry scenarios">
        ${config.scenarios
          .map(
            (item) =>
              `<button type="button" class="scenario-tab${item.id === state.scenario ? " is-active" : ""}" role="tab" aria-selected="${item.id === state.scenario}" data-scenario="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`,
          )
          .join("")}
      </div>
      <div class="metric-row">
        ${(active.metrics || [])
          .map(
            (metric) => `
              <div class="metric-box">
                <span class="metric-value">${escapeHtml(metric.value)}</span>
                <span class="metric-label">${escapeHtml(metric.label)}</span>
                <span class="metric-note">${escapeHtml(metric.note || "")}</span>
              </div>`,
          )
          .join("")}
      </div>
      <div class="chart-card">
        <div class="chart-card-head">
          <h4>${escapeHtml(config.xTitle || "Latency view")}</h4>
          <div class="chart-legend" aria-hidden="true">
            <span><i class="legend-p50"></i>p50</span>
            <span><i class="legend-p95"></i>p95</span>
            <span><i class="legend-p99"></i>p99</span>
          </div>
        </div>
        ${chartSvg(config, active)}
        <p class="chart-caption">${escapeHtml(active.caption || "")}</p>
      </div>
      <div class="trace-card">
        <div class="chart-card-head">
          <h4>Trace waterfall</h4>
          <span class="mini-label">click a span</span>
        </div>
        <div class="trace-list">
          ${spans
            .map(
              (span, index) => `
                <button type="button" class="span-row${index === state.spanIndex ? " is-active" : ""}" data-span-index="${index}" aria-pressed="${index === state.spanIndex}">
                  <span class="span-name is-${escapeHtml(span.status || "ok")}">${escapeHtml(span.name)}</span>
                  <span class="span-track" aria-hidden="true"><span class="span-bar is-${escapeHtml(span.status || "ok")}" style="left:${(span.start / maxSpan) * 100}%; width:${Math.max(1.5, (span.duration / maxSpan) * 100)}%"></span></span>
                  <span class="span-duration">${fmtNumber(span.duration)} ms</span>
                </button>
              `,
            )
            .join("")}
        </div>
        <div class="trace-detail">
          <strong>${escapeHtml(activeSpan.name)} · ${escapeHtml(activeSpan.service || "")}</strong>
          <p>${escapeHtml(activeSpan.detail || "")}</p>
        </div>
      </div>
      <div class="timeline-card">
        <div class="chart-card-head"><h4>Context timeline</h4><span class="mini-label">${config.engine === "telemetry" ? "case evidence" : ""}</span></div>
        <div class="timeline-list">
          ${(config.timeline || [])
            .map(
              (item) => `
                <div class="timeline-item">
                  <span class="timeline-when"><i class="tone-${escapeHtml(item.state || "info")}"></i>${escapeHtml(item.time)}</span>
                  <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.detail)}</p></div>
                </div>`,
            )
            .join("")}
        </div>
      </div>
      <div class="result-panel" style="margin-top:13px">
        <div class="result-head"><h4>Reproduce / verify</h4><span class="mini-label">${escapeHtml(config.evidenceLabel || "EVIDENCE")}</span></div>
        <div class="result-body">
          <div class="verify-list">
            ${(config.verification || [])
              .map((item) => `<div><code>${escapeHtml(item.label)}</code><span>${escapeHtml(item.note)}</span></div>`)
              .join("")}
          </div>
        </div>
      </div>
      <p class="source-note">${escapeHtml(config.disclaimer || "")}</p>
    `;
  }

  scenarioEl.addEventListener("change", () => setScenario(scenarioEl.value));
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "failure") setScenario(config.failure);
    if (button.dataset.action === "reset") setScenario(config.initial);
  });
  stage.addEventListener("click", (event) => {
    const scenarioButton = event.target.closest("[data-scenario]");
    if (scenarioButton) {
      setScenario(scenarioButton.dataset.scenario);
      stage.querySelector(".scenario-tab.is-active")?.focus({ preventScroll: true });
      return;
    }
    const spanButton = event.target.closest("[data-span-index]");
    if (spanButton) {
      state.spanIndex = Number(spanButton.dataset.spanIndex);
      renderStage();
      stage.querySelector(".span-row.is-active")?.focus({ preventScroll: true });
    }
  });
  renderStage();
}

/* ==========================================================================
   Evaluation gate
   ========================================================================== */

function gateScoresFor(config, result) {
  if (result.gateScores) return result.gateScores;
  const scores = {};
  for (const category of config.categories) {
    const tests = config.tests.filter((test) => test.category === category.id);
    const decided = tests
      .map((test) => result.cases?.[test.id]?.status)
      .filter((status) => status === "pass" || status === "fail");
    const passes = decided.filter((status) => status === "pass").length;
    scores[category.id] = decided.length ? passes / decided.length : 0;
  }
  return scores;
}

function mountEvals(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  state.version = config.initial;
  state.running = false;
  state.revealed = config.tests.length;
  state.hasRun = true;
  state.runToken = 0;
  shell(ctx, config.shellLabel || "RECORDED RESULTS · DETERMINISTIC");
  const { controls, stage } = ctx;

  controls.innerHTML = `
    <div class="sim-form">
      <div class="sim-field">
        <span class="sim-field-label">Suite</span>
        <span class="sim-field-hint">${escapeHtml(config.suiteHint || "Each case passes only when its tool check, fact check and rubric check pass. Category thresholds are hard gates.")}</span>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="button" data-action="run-eval">${escapeHtml(config.runLabel || "Run evaluation")}</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
    </div>
    <p class="sim-note">${escapeHtml(config.scopeNote || "")}</p>
    <p class="sim-note"><strong>Command</strong><br><code>${escapeHtml(config.command || "pytest")}</code></p>
  `;
  const runButton = controls.querySelector('[data-action="run-eval"]');

  function version(id) {
    return config.versions.find((item) => item.id === id) || config.versions[0];
  }

  function resultFor(id) {
    return config.results[id] || { gateScores: {}, cases: {}, verdict: "BLOCK", verdictDetail: "No recorded result." };
  }

  function testStatus(result, testId) {
    return result.cases?.[testId] || {
      status: "skip",
      output: "No recorded row for this case.",
      reason: "Not included in this fixture.",
    };
  }

  function syncRunButton() {
    if (!runButton) return;
    runButton.disabled = state.running;
    runButton.textContent = state.running ? (config.runningLabel || "Running evaluation…") : (config.runLabel || "Run evaluation");
  }

  function renderTests(result) {
    return config.tests
      .map((test, index) => {
        if (state.running && index >= state.revealed) {
          return `
            <div class="eval-test">
              <div class="eval-test-queued" style="padding:9px 11px;color:var(--muted-2);font-family:var(--font-mono);font-size:9px">
                <span class="test-id">${escapeHtml(test.id)}</span> · ${escapeHtml(test.label)} — queued
              </div>
            </div>
          `;
        }
        const outcome = testStatus(result, test.id);
        const status = state.running ? outcome.status : outcome.status;
        return `
          <details class="eval-test">
            <summary>
              <span class="test-id">${escapeHtml(test.id)}</span>
              <span class="test-label">${escapeHtml(test.label)}</span>
              <span class="test-status is-${escapeHtml(status)}">${escapeHtml(STATUS_LABELS[status] || status)}</span>
              <span class="test-caret" aria-hidden="true">＋</span>
            </summary>
            <div class="eval-test-detail">
              <dl>
                <dt>Input</dt><dd>${escapeHtml(test.input)}</dd>
                <dt>Expected</dt><dd>${escapeHtml(test.expected)}</dd>
                <dt>Observed</dt><dd><strong>${escapeHtml(outcome.output)}</strong></dd>
                <dt>Why</dt><dd>${escapeHtml(outcome.reason)}</dd>
              </dl>
            </div>
          </details>
        `;
      })
      .join("");
  }

  function renderGates(result) {
    const scores = gateScoresFor(config, result);
    const categories = config.categories
      .map((category) => {
        const score = Number(scores?.[category.id] ?? 0);
        const threshold = Number(category.threshold ?? 0);
        const failed = score + 0.0001 < threshold;
        return `
          <div class="gate-row ${failed ? "is-fail" : ""}">
            <span class="gate-name">${escapeHtml(category.label)}</span>
            <span class="gate-track" aria-hidden="true"><span class="gate-fill" style="width:${Math.min(100, Math.max(0, score * 100))}%"></span></span>
            <span class="gate-value"><strong>${score.toFixed(2)}</strong><span class="threshold">/ ${threshold.toFixed(2)}</span></span>
          </div>
        `;
      })
      .join("");
    const overall = result.overall ?? (config.categories.length
      ? config.categories.reduce((sum, category) => sum + Number(scores?.[category.id] ?? 0), 0) / config.categories.length
      : 0);
    const overallLine = config.overallThreshold !== undefined && config.overallThreshold !== null
      ? `<div class="gate-overall"><span>overall</span><span><strong>${Number(overall).toFixed(2)}</strong> / min ${Number(config.overallThreshold).toFixed(2)}</span></div>`
      : "";
    return `<div class="gate-card">${overallLine}${categories}</div>`;
  }

  function renderDiff(selected) {
    const baselineId = config.baseline;
    const currentResult = resultFor(state.version);
    if (!baselineId || baselineId === state.version) {
      return `<p class="source-note">Baseline comparison: this is the baseline run. Choose another version to see status changes.</p>`;
    }
    const baselineResult = resultFor(baselineId);
    const rows = [];
    for (const test of config.tests) {
      const before = testStatus(baselineResult, test.id).status;
      const after = testStatus(currentResult, test.id).status;
      if (before === after) continue;
      const regression = before === "pass" && after === "fail";
      rows.push(`
        <div class="diff-row ${regression ? "is-regression" : "is-fixed"}">
          <span class="diff-id">${escapeHtml(test.id)}</span>
          <span class="diff-change">${escapeHtml(before)} → ${escapeHtml(after)}</span>
          <span>${escapeHtml(test.label)}</span>
        </div>
      `);
    }
    return `
      <div class="eval-diff">
        <div class="result-head"><h4>Regression diff</h4><span class="mini-label">${escapeHtml(version(baselineId).label)} → ${escapeHtml(selected.label)}</span></div>
        <div class="eval-diff-body">${rows.length ? rows.join("") : '<div class="diff-row"><span class="diff-id">none</span><span class="diff-change">no status changes</span><span>No test-level status changed against the baseline.</span></div>'}</div>
      </div>
    `;
  }

  function renderStage() {
    const selected = version(state.version);
    const result = resultFor(state.version);
    const complete = state.hasRun && !state.running;
    const verdict = complete ? result.verdict : "RUNNING";
    const verdictClass = verdict === "APPROVE" ? "is-approve" : verdict === "BLOCK" ? "is-block" : verdict === "CONDITIONAL" ? "is-conditional" : "";
    const verdictCopy = complete ? result.verdictDetail : "Revealing deterministic checks against the recorded results.";
    stage.innerHTML = `
      <div class="version-tabs" role="tablist" aria-label="Evaluation versions">
        ${config.versions
          .map(
            (item) => `
              <button type="button" class="version-tab${item.id === state.version ? " is-active" : ""}" role="tab" aria-selected="${item.id === state.version}" data-version="${escapeHtml(item.id)}" ${state.running ? "disabled" : ""}>
                <span>${escapeHtml(item.label)}</span><span>${escapeHtml(item.detail || "")}</span>
              </button>`,
          )
          .join("")}
      </div>
      <div class="eval-summary-grid">
        <div class="verdict-banner ${verdictClass}">
          <span class="mini-label">release verdict · ${escapeHtml(selected.label)}</span>
          <span class="verdict-code">${escapeHtml(verdict)}</span>
          <p>${escapeHtml(verdictCopy)}</p>
        </div>
        ${complete ? renderGates(result) : `<div class="gate-card"><div class="gate-overall"><span>running</span><span><strong>${state.revealed} / ${config.tests.length}</strong> checks revealed</span></div><p class="sim-note">Gates resolve after the last case completes.</p></div>`}
      </div>
      <div class="eval-run-row">
        <span class="mini-label">${complete ? escapeHtml(config.rowsLabel || "recorded case results") : "revealing checks"}</span>
        <span class="eval-scope-note">${config.tests.length} representative rows · open any row for its input, expected result, observed output and reason.</span>
      </div>
      <div class="eval-tests">${renderTests(result)}</div>
      ${complete ? renderDiff(selected) : ""}
      <p class="source-note"><strong>Gate logic:</strong> a case passes only when every recorded check type agrees. Overall score never overrides a per-category threshold.</p>
    `;
  }

  async function runSuite() {
    if (state.running) return;
    const token = ++state.runToken;
    state.running = true;
    state.hasRun = false;
    state.revealed = 0;
    syncRunButton();
    renderStage();
    for (let index = 0; index < config.tests.length; index += 1) {
      await delay(reducedMotion() ? 12 : 70);
      if (token !== state.runToken) return;
      state.revealed = index + 1;
      renderStage();
    }
    await delay(reducedMotion() ? 12 : 140);
    if (token !== state.runToken) return;
    state.running = false;
    state.hasRun = true;
    state.revealed = config.tests.length;
    syncRunButton();
    renderStage();
  }

  function chooseVersion(id, focusTab = false) {
    if (state.running) return;
    state.runToken += 1;
    state.version = id;
    state.running = false;
    state.hasRun = true;
    state.revealed = config.tests.length;
    syncRunButton();
    renderStage();
    if (focusTab) stage.querySelector(".version-tab.is-active")?.focus({ preventScroll: true });
  }

  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "run-eval") runSuite();
    if (button.dataset.action === "failure") chooseVersion(config.failure);
    if (button.dataset.action === "reset") chooseVersion(config.initial);
  });
  stage.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-version]");
    if (tab) chooseVersion(tab.dataset.version, true);
  });
  renderStage();
}

/* ==========================================================================
   ISO / control mapper
   ========================================================================== */

function mountControls(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  const allControls = config.domains.flatMap((domain) => domain.controls);
  state.satisfied = new Set(allControls.filter((control) => control.baseline).map((control) => control.id));
  state.selectedControl = allControls[0]?.id || "";
  shell(ctx, "DESIGN COVERAGE · NOT CERTIFICATION");
  const { controls, stage } = ctx;

  controls.innerHTML = `
    <div class="sim-form">
      <div class="sim-field">
        <span class="sim-field-label">Control baseline</span>
        <span class="sim-field-hint">${escapeHtml(config.standard || "")}. Toggle the controls with operating evidence. Coverage is not a certificate.</span>
      </div>
      <div class="sim-field">
        <label for="control-evidence-select">Evidence preview</label>
        <select id="control-evidence-select" data-field="evidence">
          ${allControls.map((control) => `<option value="${escapeHtml(control.id)}">${escapeHtml(control.label)}</option>`).join("")}
        </select>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="button" data-action="apply-all">Apply reference architecture</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case / reset baseline</button>
      </div>
    </div>
    <p class="sim-note">${escapeHtml(config.disclaimer || "")}</p>
  `;
  const evidenceSelect = controls.querySelector('[data-field="evidence"]');

  function coverage() {
    const implemented = allControls.filter((control) => state.satisfied.has(control.id)).length;
    return { implemented, total: allControls.length, percent: allControls.length ? implemented / allControls.length : 0 };
  }

  function renderStage() {
    const stats = coverage();
    const percent = Math.round(stats.percent * 100);
    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - stats.percent);
    const selected = allControls.find((control) => control.id === state.selectedControl) || allControls[0];
    const selectedDomain = config.domains.find((domain) => domain.controls.includes(selected));
    stage.innerHTML = `
      <div class="coverage-layout">
        <div class="coverage-card">
          <div class="coverage-ring${stats.percent >= 1 ? " is-complete" : ""}">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ring-bg" cx="50" cy="50" r="${radius}"></circle>
              <circle class="ring-fill" cx="50" cy="50" r="${radius}" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"></circle>
            </svg>
            <span class="coverage-value">${percent}%</span>
          </div>
          <div>
            <span class="mini-label">${escapeHtml(config.coverageLabel || "Reference design coverage")}</span>
            <p>${escapeHtml(config.baselineLabel || "Baseline")} → ${escapeHtml(config.targetLabel || "Target")}</p>
          </div>
        </div>
        <div class="coverage-meta">
          <div class="coverage-stat"><span>Controls with evidence</span><strong>${stats.implemented} / ${stats.total}</strong></div>
          <div class="coverage-stat"><span>Open design gaps</span><strong>${stats.total - stats.implemented}</strong></div>
          <div class="coverage-stat"><span>Standards anchor</span><strong>${escapeHtml(config.standard || "Annex A")}</strong></div>
          <p class="source-note">Toggle a control when the mapped implementation and evidence exist. The percentage measures this reference design only; risk acceptance and external audit stay with governance.</p>
        </div>
      </div>
      <div class="control-domains">
        ${config.domains
          .map(
            (domain) => `
              <section class="control-domain" aria-label="${escapeHtml(domain.label)}">
                <div class="control-domain-head"><strong>${escapeHtml(domain.label)}</strong><span>${escapeHtml(domain.clause || "")}</span></div>
                ${domain.controls
                  .map(
                    (control) => `
                      <label class="control-row">
                        <input type="checkbox" data-control-id="${escapeHtml(control.id)}" ${state.satisfied.has(control.id) ? "checked" : ""}>
                        <div>
                          <strong>${escapeHtml(control.label)}</strong>
                          <span>${escapeHtml(control.implementation)}</span>
                        </div>
                      </label>
                    `,
                  )
                  .join("")}
              </section>
            `,
          )
          .join("")}
      </div>
      <div class="control-evidence">
        <div class="result-head"><h4>Audit evidence preview</h4><span class="mini-label">${escapeHtml(selectedDomain?.label || "")}</span></div>
        <div class="control-evidence-body">
          <p><strong>${escapeHtml(selected?.label || "")}</strong> — ${escapeHtml(selected?.evidence || "")}</p>
          <span class="mini-label">mapped implementation</span>
          <p>${escapeHtml(selected?.implementation || "")}</p>
          <span class="mini-label">evidence excerpt</span>
          <pre class="mini-code">${escapeHtml(selected?.preview || "No preview recorded.")}</pre>
        </div>
      </div>
      <p class="source-note">${escapeHtml(config.disclaimer || "")}</p>
    `;
  }

  function syncEvidenceSelect() {
    evidenceSelect.value = state.selectedControl;
  }

  evidenceSelect.addEventListener("change", () => {
    state.selectedControl = evidenceSelect.value;
    renderStage();
  });
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "apply-all") {
      allControls.forEach((control) => state.satisfied.add(control.id));
      state.selectedControl = allControls[allControls.length - 1]?.id || state.selectedControl;
      syncEvidenceSelect();
      renderStage();
    } else if (button.dataset.action === "failure") {
      state.satisfied = new Set(allControls.filter((control) => control.baseline).map((control) => control.id));
      state.selectedControl = allControls[0]?.id || "";
      syncEvidenceSelect();
      renderStage();
    }
  });
  stage.addEventListener("change", (event) => {
    const checkbox = event.target.closest("[data-control-id]");
    if (!checkbox) return;
    const id = checkbox.dataset.controlId;
    if (checkbox.checked) state.satisfied.add(id);
    else state.satisfied.delete(id);
    state.selectedControl = id;
    syncEvidenceSelect();
    renderStage();
    stage.querySelector(`[data-control-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  });
  renderStage();
}

/* ==========================================================================
   Docs drift
   ========================================================================== */

const DRIFT_STATES = new Set(["drift", "missing", "obsolete"]);

function mountDocs(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  state.docId = config.initial;
  state.checked = false;
  state.patched = false;
  state.activeClaimId = null;
  shell(ctx, "LIVE-CLAIM CHECK · NO FETCH");
  const { controls, stage } = ctx;

  controls.innerHTML = `
    <div class="sim-form">
      <div class="sim-field">
        <label for="docs-document">${escapeHtml(config.docLabel || "Guide")}</label>
        <select id="docs-document" data-field="document">
          ${optionsHtml(config.documents.map((doc) => ({ value: doc.id, label: doc.label })), state.docId)}
        </select>
        <span class="sim-field-hint">${escapeHtml(config.runtimeVersion || "")}</span>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="button" data-action="compare">${escapeHtml(config.compareLabel || "Compare guide to runtime")}</button>
        <button class="button button-quiet" type="button" data-action="patch">${escapeHtml(config.fixLabel || "Apply corrected guide")}</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
    </div>
    <p class="sim-note">${escapeHtml(config.evidenceLabel || "Evidence")}: ${escapeHtml(config.evidence || "Captured requests and result fields.")}</p>
  `;
  const docSelect = controls.querySelector("#docs-document");
  const patchButton = controls.querySelector('[data-action="patch"]');

  function document() {
    return config.documents.find((doc) => doc.id === state.docId) || config.documents[0];
  }

  function driftCount() {
    return document().claims.filter((claim) => DRIFT_STATES.has(claim.status)).length;
  }

  function activeClaim() {
    const doc = document();
    return doc.claims.find((claim) => claim.id === state.activeClaimId) || doc.claims[0];
  }

  function statusFor(claim) {
    if (!state.checked) return "pending";
    if (state.patched) return "match";
    return claim.status;
  }

  function syncControls() {
    patchButton.disabled = !state.checked || state.patched || driftCount() === 0;
  }

  function readiness() {
    if (!state.checked) {
      return { state: "pending", label: "NOT CHECKED", detail: "Run the comparison to see which documented claims moved." };
    }
    if (state.patched) {
      return { state: "clear", label: "MATCH — GUIDE UPDATED", detail: "Every drifted claim is corrected; matching claims are unchanged." };
    }
    const count = driftCount();
    if (count > 0) {
      const high = document().claims.filter((claim) => DRIFT_STATES.has(claim.status) && (claim.severity === "high" || claim.severity === "critical")).length;
      return { state: "blocked", label: `BLOCKED — ${count} DRIFTED CLAIM${count === 1 ? "" : "S"}`, detail: `${high} high/critical accuracy risk${high === 1 ? "" : "s"} need a correction against the live fields.` };
    }
    return { state: "clear", label: "MATCH — GUIDE CURRENT", detail: "No behavioral drift found in the checked claims." };
  }

  function renderStage() {
    const doc = document();
    const current = readiness();
    const claim = activeClaim();
    const patched = state.patched;
    stage.innerHTML = `
      <div class="doc-layout">
        <aside class="doc-summary">
          <div class="doc-summary-card">
            <span class="mini-label">${escapeHtml(config.docLabel || "Guide")}</span>
            <h4>${escapeHtml(doc.label)}</h4>
            <div class="doc-meta">
              <span>guide version: ${escapeHtml(doc.version)}</span>
              <span>${escapeHtml(doc.path || "")}</span>
              <span>runtime: ${escapeHtml(config.runtimeVersion || "")}</span>
            </div>
          </div>
          <div class="readiness ${current.state === "blocked" ? "is-blocked" : current.state === "clear" ? "is-clear" : ""}">
            <span class="status-dot ${current.state === "blocked" ? "status-dot--danger" : current.state === "clear" ? "status-dot--ok" : "status-dot--warn"}"></span>
            <div><strong>${escapeHtml(current.label)}</strong><p>${escapeHtml(current.detail)}</p></div>
          </div>
          <p class="source-note">A declared version is not a contract. The comparison runs documented examples against the runtime fields and values.</p>
        </aside>
        <div>
          <div class="doc-claims">
            ${doc.claims
              .map((item, index) => {
                const status = statusFor(item);
                return `
                  <button type="button" class="claim-row${item.id === claim.id ? " is-active" : ""}" data-claim-id="${escapeHtml(item.id)}" aria-pressed="${item.id === claim.id}">
                    <span class="claim-index">${String(index + 1).padStart(2, "0")}</span>
                    <span class="claim-copy"><strong>${escapeHtml(item.title)}</strong><span>${state.patched ? "Corrected against the live runtime" : state.checked ? (item.severity || "review") + " · " + item.evidence : "Comparison not run yet"}</span></span>
                    <span class="claim-status is-${escapeHtml(status)}">${escapeHtml(status.toUpperCase())}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
          <div class="claim-detail">
            ${state.checked
              ? `<h4>${escapeHtml(claim.title)}</h4>
                 <div class="claim-diff-grid">
                   <div class="claim-diff is-doc${patched ? " is-resolved" : ""}">
                     <span class="mini-label">${patched ? "corrected guide" : "guide says"}</span>
                     <p>${escapeHtml(patched ? claim.fix : claim.docText)}</p>
                   </div>
                   <div class="claim-diff is-runtime">
                     <span class="mini-label">runtime actually does</span>
                     <p>${escapeHtml(claim.runtimeText)}</p>
                   </div>
                 </div>
                 <p class="claim-fix"><strong>correction</strong><br>${escapeHtml(claim.fix)}</p>
                 <p class="source-note">Evidence: ${escapeHtml(claim.evidence)}</p>`
              : `<p class="sim-empty" style="min-height:130px">Run the comparison to expose the guide-vs-runtime details for each claim. Wording synonyms are not drift; ignored filters, wrong limits and removed tools are.</p>`}
          </div>
        </div>
      </div>
    `;
    syncControls();
  }

  function selectDocument(id) {
    state.docId = id;
    state.checked = false;
    state.patched = false;
    state.activeClaimId = document().claims[0]?.id || null;
    docSelect.value = id;
    renderStage();
  }

  docSelect.addEventListener("change", () => selectDocument(docSelect.value));
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "compare") {
      state.checked = true;
      state.patched = false;
      const current = activeClaim();
      if (!current || !DRIFT_STATES.has(current.status)) {
        state.activeClaimId = (document().claims.find((claim) => DRIFT_STATES.has(claim.status)) || document().claims[0])?.id || null;
      }
    } else if (action === "patch" && state.checked) {
      state.patched = true;
    } else if (action === "failure") {
      state.docId = config.failure;
      state.checked = true;
      state.patched = false;
      state.activeClaimId = (document().claims.find((claim) => DRIFT_STATES.has(claim.status)) || document().claims[0])?.id || null;
      docSelect.value = state.docId;
    } else if (action === "reset") {
      state.docId = config.initial;
      state.checked = false;
      state.patched = false;
      state.activeClaimId = document().claims[0]?.id || null;
      docSelect.value = state.docId;
    }
    renderStage();
  });
  stage.addEventListener("click", (event) => {
    const row = event.target.closest("[data-claim-id]");
    if (!row) return;
    state.activeClaimId = row.dataset.claimId;
    renderStage();
    stage.querySelector(".claim-row.is-active")?.focus({ preventScroll: true });
  });
  state.activeClaimId = document().claims[0]?.id || null;
  renderStage();
}

/* ==========================================================================
   Network reachability: overlay transport vs NetworkPolicy
   ========================================================================== */

function evaluateNetwork(config, source, destination, failure) {
  const rule = config.policyRules.find(
    (item) =>
      item.sourceKind === source.kind &&
      item.destKind === destination.kind &&
      (item.port === undefined || item.port === destination.port),
  );
  const policyAllowed = rule ? Boolean(rule.allow) : false;
  const policyReason = rule ? rule.reason : config.defaultPolicyReason;
  const transport = { tested: false, ok: false, label: "Not reached", detail: "Traffic never leaves the policy boundary." };
  if (policyAllowed) {
    transport.tested = true;
    if (source.kind === "control") {
      transport.ok = true;
      transport.label = "Local control path";
      transport.detail = "The control host reaches its local K3s API; workload NetworkPolicy does not govern host processes.";
    } else if (destination.kind === "probe" && destination.node === source.node) {
      transport.ok = true;
      transport.label = "Same-node pod network";
      transport.detail = "Local pod networking carries this path; the WireGuard tunnel is not on it, even during a WAN failure.";
    } else {
      const downNodes = failure.downNodes || [];
      const sourceDown = downNodes.includes(source.node);
      const destinationDown = Boolean(destination.node && downNodes.includes(destination.node));
      if (sourceDown || destinationDown) {
        transport.ok = false;
        transport.label = "Overlay down";
        const affected = sourceDown ? source.node : destination.node;
        transport.detail = `The WAN tunnel at ${affected} is down. Cross-node pod traffic and cluster services are unreachable; NetworkPolicy is not the cause. Same-node pod traffic would still work.`;
      } else {
        transport.ok = true;
        transport.label = "Overlay path up";
        transport.detail = "WireGuard handshakes are fresh, flannel carries the packet, and every node on the path is Ready.";
      }
    }
  }
  return {
    source,
    destination,
    failure,
    policyAllowed,
    policyReason,
    transport,
    allowed: policyAllowed && transport.ok,
  };
}

function mountNetwork(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  state.source = config.initial.source;
  state.destination = config.initial.destination;
  state.failure = config.initial.failure;
  shell(ctx, "TWO SEPARATE LAYERS");
  const { controls, stage } = ctx;

  controls.innerHTML = `
    <div class="sim-form">
      <div class="sim-field">
        <label for="net-source">${escapeHtml(config.sourceLabel || "Source")}</label>
        <select id="net-source" data-field="source">${optionsHtml(config.sources.map((item) => ({ value: item.id, label: item.label })), state.source)}</select>
      </div>
      <div class="sim-field">
        <label for="net-destination">${escapeHtml(config.destinationLabel || "Destination")}</label>
        <select id="net-destination" data-field="destination">${optionsHtml(config.destinations.map((item) => ({ value: item.id, label: item.label })), state.destination)}</select>
      </div>
      <div class="sim-field">
        <label for="net-failure">${escapeHtml(config.failureLabel || "Injected failure")}</label>
        <select id="net-failure" data-field="failure">${optionsHtml(config.failures.map((item) => ({ value: item.id, label: item.label })), state.failure)}</select>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="button" data-action="test">Test reachability</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
    </div>
    <p class="sim-note">${escapeHtml(config.overlayLabel || "Overlay")} is the transport. <code>${escapeHtml(config.policyLabel || "NetworkPolicy")}</code> only governs pods inside the namespace.</p>
  `;
  const sourceEl = controls.querySelector("#net-source");
  const destinationEl = controls.querySelector("#net-destination");
  const failureEl = controls.querySelector("#net-failure");

  function find(items, id) {
    return items.find((item) => item.id === id) || items[0];
  }

  function readSelection() {
    state.source = sourceEl.value;
    state.destination = destinationEl.value;
    state.failure = failureEl.value;
  }

  function renderStage() {
    const source = find(config.sources, state.source);
    const destination = find(config.destinations, state.destination);
    const failure = find(config.failures, state.failure);
    const result = evaluateNetwork(config, source, destination, failure);
    const policyState = result.policyAllowed ? "Allow" : "Deny";
    const transportState = result.policyAllowed ? (result.transport.ok ? "Pass" : "Fail") : "Not reached";
    const topTitle = result.allowed
      ? "Allowed by policy and carried"
      : result.policyAllowed
        ? "Allowed by policy, unreachable over transport"
        : "Denied at the policy boundary";
    const topReason = result.allowed
      ? result.policyReason
      : result.policyAllowed
        ? `NetworkPolicy allows the path, but transport is down: ${result.transport.detail}`
        : result.policyReason;
    const hops = [
      { label: "Source context", state: "ok", detail: `${source.label} — ${source.detail || ""}` },
      { label: "NetworkPolicy", state: result.policyAllowed ? "ok" : "blocked", detail: result.policyReason },
      {
        label: "Overlay / transport",
        state: !result.policyAllowed ? "skip" : result.transport.ok ? "ok" : "blocked",
        detail: !result.policyAllowed ? "Not evaluated: the packet is dropped at ingress or egress policy before transport." : result.transport.detail,
      },
      {
        label: "Destination",
        state: result.allowed ? "ok" : "blocked",
        detail: result.allowed ? `${destination.label} receives the request.` : "No packet reaches the destination.",
      },
    ];
    stage.innerHTML = `
      <div class="result-panel">
        <div class="result-body">
          <div class="verdict">
            <span class="verdict-mark ${result.allowed ? "is-allow" : "is-deny"}">${result.allowed ? "ALLOW" : "DENY"}</span>
            <div class="verdict-copy"><strong>${escapeHtml(topTitle)}</strong><p>${escapeHtml(topReason)}</p></div>
          </div>
          <dl class="meta-grid">
            <div class="meta-item"><dt>Policy layer</dt><dd><code>${escapeHtml(policyState)}</code> · ${escapeHtml(config.policyVersion || config.policyLabel || "")}</dd></div>
            <div class="meta-item"><dt>Transport layer</dt><dd><code>${escapeHtml(transportState)}</code> · ${escapeHtml(config.overlayLabel || "")}</dd></div>
            <div class="meta-item"><dt>Source</dt><dd>${escapeHtml(source.label)}</dd></div>
            <div class="meta-item"><dt>Destination</dt><dd>${escapeHtml(destination.label)}</dd></div>
          </dl>
        </div>
      </div>
      <div class="layer-board" style="margin-top:13px">
        <div class="policy-card">
          <span class="sim-kicker">[ ${escapeHtml(config.policyLabel || "NetworkPolicy")} ]</span>
          <h4>${result.policyAllowed ? "This path has an explicit policy allow" : "This path is denied by policy"}</h4>
          <p>${escapeHtml(result.policyReason || "")}</p>
          <ul class="policy-notes">${(config.policyNotes || []).map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>
        </div>
        <div class="policy-card">
          <span class="sim-kicker">[ injected failure ]</span>
          <h4>${escapeHtml(failure.label)}</h4>
          <p>${escapeHtml(failure.summary || "")}</p>
        </div>
      </div>
      <div class="hop-list">
        ${hops
          .map(
            (hop, index) => `
              <div class="hop">
                <span class="hop-index">${String(index + 1).padStart(2, "0")}</span>
                <div class="hop-copy"><strong>${escapeHtml(hop.label)}</strong><span>${escapeHtml(hop.detail)}</span></div>
                <span class="hop-state is-${escapeHtml(hop.state)}">${escapeHtml(hop.state === "skip" ? "skipped" : hop.state)}</span>
              </div>`,
          )
          .join("")}
      </div>
      <div class="network-summary">
        <strong>Why these layers are separate</strong>
        A NetworkPolicy allow decision is not proof of reachability. A broken WAN tunnel can deny a path that policy allows, before Kubernetes is involved. Conversely, a healthy overlay does not override a default-deny egress rule.
      </div>
      <p class="source-note">${escapeHtml(config.evidenceLabel || "Evidence")}: ${escapeHtml(config.evidence || "")}</p>
    `;
  }

  function syncControls() {
    sourceEl.value = state.source;
    destinationEl.value = state.destination;
    failureEl.value = state.failure;
  }

  function test() {
    readSelection();
    renderStage();
  }

  sourceEl.addEventListener("change", test);
  destinationEl.addEventListener("change", test);
  failureEl.addEventListener("change", test);
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "failure") {
      state.source = config.failure.source;
      state.destination = config.failure.destination;
      state.failure = config.failure.failure;
      syncControls();
      renderStage();
    } else if (button.dataset.action === "reset") {
      state.source = config.initial.source;
      state.destination = config.initial.destination;
      state.failure = config.initial.failure;
      syncControls();
      renderStage();
    } else {
      test();
    }
  });
  renderStage();
}

/* ==========================================================================
   Local model-routing inspector
   ========================================================================== */

function mountRouter(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  shell(ctx, "LOOPBACK · OAUTH PRESERVED");
  const { controls, stage } = ctx;
  state.sample = config.initial.sample;
  state.classifier = config.initial.classifier;
  state.provider = config.initial.provider;
  for (const feature of config.features) state[feature.id] = Boolean(config.initial[feature.id]);

  controls.innerHTML = `
    <form class="sim-form" data-router-form>
      <div class="sim-field">
        <label for="router-provider">Provider</label>
        <select id="router-provider" data-field="provider">
          ${Object.entries(config.providerLabels).map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`).join("")}
        </select>
      </div>
      <div class="sim-field">
        <label for="router-sample">Prompt sample</label>
        <select id="router-sample" data-field="sample">
          ${config.samples.map((sample) => `<option value="${escapeHtml(sample.id)}">${escapeHtml(sample.label)}</option>`).join("")}
        </select>
      </div>
      <div class="sim-field">
        <label for="router-classifier">Classifier</label>
        <select id="router-classifier" data-field="classifier">
          ${config.classifiers.map((classifier) => `<option value="${escapeHtml(classifier.id)}">${escapeHtml(classifier.label)}</option>`).join("")}
        </select>
        <span class="sim-field-hint" data-classifier-hint></span>
      </div>
      <div class="sim-field">
        <span class="sim-field-label">Savings controls</span>
        <div class="route-flags">
          ${config.features.map((feature) => `
            <label class="sim-check">
              <input type="checkbox" data-feature="${escapeHtml(feature.id)}">
              <span><strong>${escapeHtml(feature.label)}</strong><small>${escapeHtml(feature.detail)}</small></span>
            </label>`).join("")}
        </div>
      </div>
      <div class="sim-actions">
        <button class="button button-primary" type="submit">Route request</button>
        <button class="button button-quiet" type="button" data-action="failure">Try failure case</button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
    </form>
    <p class="sim-note">${escapeHtml(config.headersNote || "")}</p>
    <p class="sim-note">${escapeHtml(config.evidenceLabel || "")}: ${escapeHtml(config.evidence || "")}</p>
  `;
  const form = controls.querySelector("[data-router-form]");
  const classifierHint = controls.querySelector("[data-classifier-hint]");

  function syncControls() {
    controls.querySelector("#router-provider").value = state.provider;
    controls.querySelector("#router-sample").value = state.sample;
    controls.querySelector("#router-classifier").value = state.classifier;
    controls.querySelectorAll("[data-feature]").forEach((input) => {
      input.checked = Boolean(state[input.dataset.feature]);
    });
    const classifier = config.classifiers.find((item) => item.id === state.classifier) || config.classifiers[0];
    classifierHint.textContent = classifier?.note || "";
  }

  function readControls() {
    state.provider = controls.querySelector("#router-provider").value;
    state.sample = controls.querySelector("#router-sample").value;
    state.classifier = controls.querySelector("#router-classifier").value;
    const classifier = config.classifiers.find((item) => item.id === state.classifier) || config.classifiers[0];
    classifierHint.textContent = classifier?.note || "";
    controls.querySelectorAll("[data-feature]").forEach((input) => {
      state[input.dataset.feature] = input.checked;
    });
  }

  function featureNote(feature) {
    if (feature.id === "cache" && state.provider === "openai") {
      return "Anthropic-only control: no cache_control is added to OpenAI requests.";
    }
    if (feature.id === "caps" && state.caps) {
      const tier = currentTier();
      if (tier.cap > 0) return `Request max_tokens is capped at ${fmtNumber(tier.cap)}; a lower client value wins.`;
      return "HEAVY is uncapped; max_tokens passes through.";
    }
    return state[feature.id] ? feature.enabledNote : feature.disabledNote;
  }

  function currentTier() {
    const sample = config.samples.find((item) => item.id === state.sample) || config.samples[0];
    const tierId = sample.tiers[state.classifier];
    return config.tiers.find((item) => item.id === tierId) || config.tiers[0];
  }

  function renderStage() {
    const sample = config.samples.find((item) => item.id === state.sample) || config.samples[0];
    const classifier = config.classifiers.find((item) => item.id === state.classifier) || config.classifiers[0];
    const tier = currentTier();
    const model = tier[state.provider] || tier.anthropic;
    const providerLabel = config.providerLabels[state.provider] || state.provider;
    const layaTier = sample.tiers.laya;
    const fallbackMismatch = state.classifier !== "laya" && layaTier !== tier.id;
    const cacheApplied = state.cache && state.provider === "anthropic";
    const capApplied = state.caps && tier.cap > 0;
    const tierClass = `is-tier-${tier.id.toLowerCase()}`;
    const flagItems = config.features.map((feature) => `
      <div class="meta-item">
        <dt>${escapeHtml(feature.label)} · ${state[feature.id] ? "ON" : "OFF"}</dt>
        <dd>${escapeHtml(featureNote(feature))}</dd>
      </div>
    `).join("");
    const wireLines = [
      "- model: <client-supplied value>",
      `+ model: ${model}`,
      ...(cacheApplied ? ["+ cache_control: { type: ephemeral }  # only when client omitted it"] : []),
      ...(capApplied ? [`+ max_tokens: ${tier.cap}  # tier cap; lower client value wins`] : []),
      "  messages / tools / system: unchanged",
      "  stream: SSE bytes returned unchanged",
    ].join("\n");
    const routeLine = JSON.stringify({
      engine: classifier.id,
      tier: tier.id,
      provider: state.provider,
      model,
      sticky: Boolean(state.sticky),
      cache: state.cache ? "hint-only-if-missing" : "off",
      max_tokens_cap: state.caps ? tier.cap : "off",
    });
    stage.innerHTML = `
      <div class="result-panel">
        <div class="result-head">
          <h4>Route decision</h4>
          <span class="mini-label">${escapeHtml(providerLabel)} · ${escapeHtml(classifier.label)}</span>
        </div>
        <div class="result-body">
          <div class="verdict">
            <span class="verdict-mark ${tierClass}">${escapeHtml(tier.label)}</span>
            <div class="verdict-copy">
              <strong>${escapeHtml(model)}</strong>
              <p>${escapeHtml(sample.why)}</p>
            </div>
          </div>
          ${fallbackMismatch ? `<p class="network-summary" style="margin-top:12px"><strong>Fallback risk</strong> The heuristic chose ${escapeHtml(tier.label)}; Laya's simulated decision is ${escapeHtml(layaTier)}. The lightweight model may still work, but the classifier would not have chosen it for this sample.</p>` : ""}
          <dl class="meta-grid">
            <div class="meta-item"><dt>Provider</dt><dd>${escapeHtml(providerLabel)}</dd></div>
            <div class="meta-item"><dt>Classifier tier</dt><dd><code>${escapeHtml(tier.id)}</code></dd></div>
            <div class="meta-item"><dt>Laya reference tier</dt><dd><code>${escapeHtml(layaTier)}</code></dd></div>
            <div class="meta-item"><dt>Tier cap</dt><dd>${tier.cap > 0 ? `${fmtNumber(tier.cap)} max tokens` : "uncapped"}</dd></div>
          </dl>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Wire delta</h4><span class="mini-label">ONLY THIS CHANGES</span></div>
        <div class="result-body">
          <pre class="mini-code">${escapeHtml(wireLines)}</pre>
          <p class="source-note">OAuth and provider headers are forwarded untouched. The proxy does not inject API keys, rewrite non-inference paths or truncate conversation history.</p>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Local hop</h4><span class="mini-label">LOOPBACK ONLY</span></div>
        <div class="result-body">
          <div class="hop-list">
            <div class="hop"><span class="hop-index">01</span><div class="hop-copy"><strong>Client → 127.0.0.1</strong><span>${escapeHtml(config.headers[0].name)}: ${escapeHtml(config.headers[0].value)}</span></div><span class="hop-state is-ok">LOCAL</span></div>
            <div class="hop"><span class="hop-index">02</span><div class="hop-copy"><strong>Classifier → tier</strong><span>${escapeHtml(classifier.label)} selects ${escapeHtml(tier.label)} · ${escapeHtml(tier.note)}</span></div><span class="hop-state is-ok">ROUTED</span></div>
            <div class="hop"><span class="hop-index">03</span><div class="hop-copy"><strong>Rewrite → ${escapeHtml(providerLabel)}</strong><span>model field only; SSE bytes and non-inference paths pass through</span></div><span class="hop-state is-ok">UNCHANGED</span></div>
          </div>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Savings controls</h4><span class="mini-label">${config.features.filter((feature) => state[feature.id]).length} OF ${config.features.length} ENABLED</span></div>
        <div class="result-body">
          <dl class="meta-grid">${flagItems}</dl>
        </div>
      </div>
      <div class="result-panel">
        <div class="result-head"><h4>Anonymised route line</h4><span class="mini-label">LOCAL LOG · NO PROMPT</span></div>
        <div class="result-body">
          <pre class="mini-code">${escapeHtml(routeLine)}</pre>
          <p class="source-note">${escapeHtml(config.routeLogNote || "No prompts, paths, users or hostnames are recorded in the route log.")}</p>
        </div>
      </div>
      ${fallbackMismatch ? `<p class="source-note">${escapeHtml(config.failureNote || "")}</p>` : ""}
      <p class="source-note">${escapeHtml(config.evidenceLabel || "Evidence")}: ${escapeHtml(config.evidence || "")}</p>
    `;
  }

  function route() {
    readControls();
    renderStage();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    route();
  });
  form.addEventListener("change", () => {
    route();
  });
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const preset = button.dataset.action === "failure" ? config.failure : config.initial;
    if (!preset) return;
    state.sample = preset.sample;
    state.classifier = preset.classifier;
    state.provider = preset.provider;
    for (const feature of config.features) state[feature.id] = Boolean(preset[feature.id]);
    syncControls();
    renderStage();
  });
  syncControls();
  renderStage();
}

/* ==========================================================================
   Lab workstreams + Retool/SSO cutover validator
   ========================================================================== */

function mountLabControl(ctx) {
  const { config } = ctx;
  const state = ctx.state;
  const workstreams = config.workstreams || [];
  const checks = config.checks || [];
  const scenarios = config.scenarios || [];
  const modes = config.modes || [];
  state.tab = modes[0]?.id || "workstreams";
  state.wsMode = config.initialMode || "hardened";
  state.workstream = config.initialWorkstream || workstreams[0]?.id || "";
  state.scenario = config.initialScenario || scenarios[0]?.id || "";
  const initialScenario = scenarios.find((item) => item.id === state.scenario) || scenarios[0];
  state.checks = new Set(initialScenario?.checks || []);
  state.result = null;
  shell(ctx, "WORKSTREAMS A–J · RETOOL + SSO");
  const { controls, stage } = ctx;

  function selectedWorkstream() {
    return workstreams.find((item) => item.id === state.workstream) || workstreams[0];
  }

  function selectedScenario() {
    return scenarios.find((item) => item.id === state.scenario) || scenarios[0];
  }

  function loadScenario(id) {
    state.scenario = id;
    const scenario = selectedScenario();
    state.checks = new Set(scenario?.checks || []);
  }

  function tabsHtml() {
    return modes
      .map(
        (mode) => `
          <button type="button" class="labcheck-tab${state.tab === mode.id ? " is-active" : ""}" data-mode-tab="${escapeHtml(mode.id)}" aria-pressed="${state.tab === mode.id}">
            ${escapeHtml(mode.label)}
          </button>`,
      )
      .join("");
  }

  function renderControls() {
    const tabs = `<div class="labcheck-tabs" role="group" aria-label="Check modes">${tabsHtml()}</div>`;
    if (state.tab === "workstreams") {
      const before = state.wsMode === "before";
      controls.innerHTML = `
        <div class="sim-form">
          ${tabs}
          <div class="sim-field">
            <span class="sim-field-label">State</span>
            <div class="labcheck-state-toggle" role="group" aria-label="Workstream state">
              <button type="button" class="labcheck-state-btn${before ? " is-active" : ""}" data-ws-mode="before" aria-pressed="${before}">${escapeHtml(config.modeLabels?.before || "Before")}</button>
              <button type="button" class="labcheck-state-btn${before ? "" : " is-active"}" data-ws-mode="hardened" aria-pressed="${!before}">${escapeHtml(config.modeLabels?.hardened || "Hardened")}</button>
            </div>
          </div>
          <div class="sim-field">
            <span class="sim-field-label">Workstream</span>
            <div class="labcheck-ws-list" role="group" aria-label="Workstreams A–J">
              ${workstreams
                .map(
                  (item) => `
                    <button type="button" class="labcheck-ws-btn${item.id === state.workstream ? " is-active" : ""}" data-workstream="${escapeHtml(item.id)}" aria-pressed="${item.id === state.workstream}">
                      <span class="labcheck-ws-code">${escapeHtml(item.code)}</span>
                      <span>${escapeHtml(item.label)}</span>
                    </button>`,
                )
                .join("")}
            </div>
          </div>
        </div>
        <p class="sim-note">${escapeHtml(config.workstreamsNote || "")}</p>
      `;
      return;
    }
    const scenario = selectedScenario();
    controls.innerHTML = `
      <div class="sim-form">
        ${tabs}
        <div class="sim-field">
          <label for="labcheck-scenario">${escapeHtml(config.scenarioLabel || "Scenario")}</label>
          <select id="labcheck-scenario" data-scenario>
            ${scenarios
              .map(
                (item) =>
                  `<option value="${escapeHtml(item.id)}"${item.id === state.scenario ? " selected" : ""}>${escapeHtml(item.label)}</option>`,
              )
              .join("")}
          </select>
          <span class="sim-field-hint">${escapeHtml(scenario?.note || "")}</span>
        </div>
        <div class="sim-field">
          <span class="sim-field-label">${escapeHtml(config.checklistLabel || "Cutover checks")}</span>
          <div class="labcheck-checks">
            ${checks
              .map(
                (item) => `
                  <label class="labcheck-check">
                    <input type="checkbox" data-check-id="${escapeHtml(item.id)}" ${state.checks.has(item.id) ? "checked" : ""}>
                    <span>
                      <strong>${escapeHtml(item.label)}</strong>
                      <small>${escapeHtml(item.scope)}</small>
                    </span>
                  </label>`,
              )
              .join("")}
          </div>
        </div>
        <div class="sim-actions">
          <button class="button button-primary" type="button" data-action="run-cutover">${escapeHtml(config.runLabel || "Run cutover check")}</button>
          <button class="button button-quiet" type="button" data-action="reset-cutover">${escapeHtml(config.resetLabel || "Reset to scenario")}</button>
        </div>
      </div>
      <p class="sim-note">${escapeHtml(config.cutoverNote || "")}</p>
    `;
  }

  function renderWorkstreamsStage() {
    const item = selectedWorkstream();
    if (!item) {
      stage.innerHTML = "";
      return;
    }
    const before = state.wsMode === "before";
    const modeLabel = before
      ? config.modeLabels?.before || "Before"
      : config.modeLabels?.hardened || "Hardened";
    const modeCopy = before ? item.before : item.hardened;
    stage.innerHTML = `
      <div class="result-panel">
        <div class="result-head">
          <h4>${escapeHtml(item.code)} · ${escapeHtml(item.label)}</h4>
          <span class="mini-label">${escapeHtml(config.workstreamsTitle || "Workstreams A–J")}</span>
        </div>
        <div class="result-body">
          <div class="verdict">
            <span class="verdict-mark ${before ? "is-warn" : "is-allow"}">${escapeHtml(modeLabel)}</span>
            <div class="verdict-copy">
              <strong>${escapeHtml(item.label)}</strong>
              <p>${escapeHtml(modeCopy)}</p>
            </div>
          </div>
          <dl class="meta-grid">
            <div class="meta-item" style="grid-column:1/-1"><dt>Control</dt><dd>${escapeHtml(item.control)}</dd></div>
            <div class="meta-item" style="grid-column:1/-1"><dt>Residual risk</dt><dd>${escapeHtml(item.residual)}</dd></div>
            <div class="meta-item" style="grid-column:1/-1"><dt>Evidence in the pack</dt><dd>${escapeHtml(item.evidence)}</dd></div>
          </dl>
        </div>
      </div>
      <p class="source-note">${escapeHtml(config.evidenceLabel || "Source")}: ${escapeHtml(config.evidence || "")}</p>
    `;
  }

  function renderCutoverStage() {
    if (!state.result) {
      stage.innerHTML = `
        <div class="sim-empty">
          <div>
            <p class="sim-kicker">[ cutover check ]</p>
            <p style="margin-top:8px">${escapeHtml(config.cutoverEmpty || "")}</p>
          </div>
        </div>
      `;
      return;
    }
    const failed = state.result.filter((item) => !item.passed);
    const ok = failed.length === 0;
    stage.innerHTML = `
      <div class="verdict-banner ${ok ? "is-approve" : "is-block"}">
        <span class="mini-label">${escapeHtml(config.cutoverTitle || "Cutover check")}</span>
        <span class="verdict-code">${escapeHtml(ok ? config.passLabel : config.failLabel)}</span>
        <p>${escapeHtml(ok ? config.passDetail : config.failDetail)}</p>
      </div>
      <div class="labcheck-results">
        ${state.result
          .map(
            (item) => `
              <div class="labcheck-result ${item.passed ? "is-pass" : "is-fail"}">
                <span class="verdict-mark ${item.passed ? "is-allow" : "is-deny"}">${item.passed ? "PASS" : "FAIL"}</span>
                <div>
                  <strong>${escapeHtml(item.label)}</strong>
                  <p>${escapeHtml(item.passed ? item.passDetail : item.failDetail)}</p>
                </div>
              </div>`,
          )
          .join("")}
      </div>
      <p class="source-note">${escapeHtml(config.evidenceLabel || "Source")}: ${escapeHtml(config.evidence || "")}</p>
    `;
  }

  function renderStage() {
    if (state.tab === "workstreams") renderWorkstreamsStage();
    else renderCutoverStage();
  }

  function renderAll() {
    renderControls();
    renderStage();
  }

  function syncPressedButtons(selector, attribute, value) {
    controls.querySelectorAll(selector).forEach((button) => {
      const active = button.dataset[attribute] === value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  controls.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-mode-tab]");
    if (tab) {
      state.tab = tab.dataset.modeTab;
      renderAll();
      controls.querySelector(`[data-mode-tab="${CSS.escape(state.tab)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const modeButton = event.target.closest("[data-ws-mode]");
    if (modeButton) {
      state.wsMode = modeButton.dataset.wsMode;
      syncPressedButtons("[data-ws-mode]", "wsMode", state.wsMode);
      renderStage();
      return;
    }
    const workstreamButton = event.target.closest("[data-workstream]");
    if (workstreamButton) {
      state.workstream = workstreamButton.dataset.workstream;
      syncPressedButtons("[data-workstream]", "workstream", state.workstream);
      renderStage();
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    if (actionButton.dataset.action === "run-cutover") {
      state.result = checks.map((item) => ({
        ...item,
        passed: state.checks.has(item.id),
      }));
      renderStage();
    } else if (actionButton.dataset.action === "reset-cutover") {
      loadScenario(state.scenario);
      state.result = null;
      renderAll();
      controls.querySelector('[data-action="run-cutover"]')?.focus({ preventScroll: true });
    }
  });

  controls.addEventListener("change", (event) => {
    const scenarioSelect = event.target.closest("[data-scenario]");
    if (scenarioSelect) {
      state.scenario = scenarioSelect.value;
      loadScenario(state.scenario);
      state.result = null;
      renderAll();
      controls.querySelector("[data-scenario]")?.focus({ preventScroll: true });
      return;
    }
    const checkbox = event.target.closest("[data-check-id]");
    if (checkbox) {
      if (checkbox.checked) state.checks.add(checkbox.dataset.checkId);
      else state.checks.delete(checkbox.dataset.checkId);
      state.result = null;
      renderStage();
    }
  });

  renderAll();
}
