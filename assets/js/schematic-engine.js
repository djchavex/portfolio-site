/* Interactive architecture schematic: inline SVG, node inspection, state
   transitions, focus paths and request pulse. No dependencies. */

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  }
  return el;
}

function truncate(text, width, charWidth) {
  const max = Math.max(4, Math.floor(width / charWidth));
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function edgeGeometry(source, target) {
  const sx = source.x + source.w / 2;
  const sy = source.y + source.h / 2;
  const tx = target.x + target.w / 2;
  const ty = target.y + target.h / 2;
  const dx = tx - sx;
  const dy = ty - sy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const forward = dx >= 0;
    const x1 = forward ? source.x + source.w : source.x;
    const x2 = forward ? target.x : target.x + target.w;
    const bend = Math.max(38, Math.abs(x2 - x1) * 0.42);
    return {
      d: `M ${x1} ${sy} C ${x1 + (forward ? bend : -bend)} ${sy}, ${x2 - (forward ? bend : -bend)} ${ty}, ${x2} ${ty}`,
      labelX: (x1 + x2) / 2,
      labelY: (sy + ty) / 2 - 8,
    };
  }
  const downward = dy >= 0;
  const y1 = downward ? source.y + source.h : source.y;
  const y2 = downward ? target.y : target.y + target.h;
  const bend = Math.max(30, Math.abs(y2 - y1) * 0.42);
  return {
    d: `M ${sx} ${y1} C ${sx} ${y1 + (downward ? bend : -bend)}, ${tx} ${y2 - (downward ? bend : -bend)}, ${tx} ${y2}`,
    labelX: (sx + tx) / 2 + 7,
    labelY: (y1 + y2) / 2 + 3,
  };
}

export function initSchematic(container, caseData) {
  const schematic = caseData.schematic;
  const nodeById = new Map(schematic.nodes.map((node) => [node.id, node]));
  const zoneById = new Map(schematic.zones.map((zone) => [zone.id, zone]));
  const edgeKey = (edge) => `${edge.source}→${edge.target}`;
  const maxX = Math.max(...schematic.zones.map((z) => z.x + z.w), ...schematic.nodes.map((n) => n.x + n.w));
  const maxY = Math.max(...schematic.zones.map((z) => z.y + z.h), ...schematic.nodes.map((n) => n.y + n.h));
  const viewWidth = Math.max(980, maxX + 18);
  const viewHeight = Math.max(476, maxY + 16);
  const prefix = `sch-${caseData.slug.replace(/[^a-z0-9]/g, "")}`;

  const state = {
    mode: "after",
    selectedId: null,
    pulsing: false,
    zoom: 1,
    focusAfterRender: false,
  };

  container.innerHTML = `
    <div class="schematic-toolbar">
      <div class="toolbar-group">
        <span class="toolbar-label">State</span>
        <div class="segmented" role="group" aria-label="Architecture state">
          <button type="button" data-mode="before" aria-pressed="false">Incident / legacy</button>
          <button type="button" data-mode="after" aria-pressed="true" class="is-active">Hardened / target</button>
        </div>
      </div>
      <div class="toolbar-group toolbar-group--end">
        <button type="button" class="toggle-button" data-action="pulse" aria-pressed="false">
          <span aria-hidden="true">▸</span><span>Flow pulse</span>
        </button>
        <div class="toolbar-group" aria-label="Diagram zoom">
          <button type="button" class="icon-button" data-action="zoom-out"><span class="sr-only">Zoom out </span>−</button>
          <span class="toolbar-label" data-zoom-label>100%</span>
          <button type="button" class="icon-button" data-action="zoom-in"><span class="sr-only">Zoom in </span>+</button>
          <button type="button" class="icon-button" data-action="zoom-reset"><span class="sr-only">Reset zoom </span>1:1</button>
        </div>
      </div>
    </div>
    <div class="schematic-layout">
      <div class="schematic-viewport" tabindex="0" aria-label="Scrollable architecture diagram">
        <div class="schematic-canvas"><div class="schematic-svg-host"></div></div>
      </div>
      <aside class="schematic-inspector" aria-label="Component inspector" aria-live="polite"></aside>
    </div>
    <div class="schematic-caption"><strong>STATE</strong><span data-caption></span></div>
  `;

  const viewport = container.querySelector(".schematic-viewport");
  const canvas = container.querySelector(".schematic-canvas");
  const host = container.querySelector(".schematic-svg-host");
  const inspector = container.querySelector(".schematic-inspector");
  const caption = container.querySelector("[data-caption]");
  const zoomLabel = container.querySelector("[data-zoom-label]");
  const modeButtons = [...container.querySelectorAll("[data-mode]")];
  const pulseButton = container.querySelector('[data-action="pulse"]');

  function toneFor(edge) {
    return edge.states?.[state.mode] || (state.mode === "before" ? "danger" : "ok");
  }

  function statusFor(node) {
    return node.states?.[state.mode] || node.status || "ok";
  }

  function statusLabel(status) {
    if (status === "danger") return "failure boundary";
    if (status === "warn") return "constraint / watch";
    if (status === "blocked") return "blocked in target";
    return "expected path";
  }

  function buildSvg() {
    const svg = svgEl("svg", {
      class: "schematic-svg",
      viewBox: `0 0 ${viewWidth} ${viewHeight}`,
      role: "img",
      "aria-labelledby": `${prefix}-title ${prefix}-desc`,
    });
    const title = svgEl("title", { id: `${prefix}-title` });
    title.textContent = `${schematic.title} — ${state.mode === "before" ? "incident or legacy state" : "hardened target state"}`;
    const desc = svgEl("desc", { id: `${prefix}-desc` });
    desc.textContent = "Select a component node with a pointer or keyboard to inspect its role, failure mode, control and signal.";
    svg.append(title, desc);

    const defs = svgEl("defs");
    const tones = {
      default: "var(--svg-edge)",
      ok: "var(--emerald)",
      warn: "var(--accent)",
      danger: "var(--crimson)",
      off: "var(--faint)",
    };
    for (const [name, fill] of Object.entries(tones)) {
      const marker = svgEl("marker", {
        id: `${prefix}-arrow-${name}`,
        viewBox: "0 0 10 10",
        refX: "8.5",
        refY: "5",
        markerWidth: "5.5",
        markerHeight: "5.5",
        orient: "auto-start-reverse",
      });
      marker.append(svgEl("path", { d: "M 0 0 L 10 5 L 0 10 z", fill }));
      defs.append(marker);
    }
    svg.append(defs);

    for (const zone of schematic.zones) {
      const group = svgEl("g", { class: `zone zone--${zone.tone || "neutral"}`, "aria-hidden": "true" });
      group.append(
        svgEl("rect", {
          x: zone.x,
          y: zone.y,
          width: zone.w,
          height: zone.h,
          rx: "6",
          class: "zone-rect",
        }),
      );
      const label = svgEl("text", { x: zone.x + 12, y: zone.y + 14, class: "zone-label" });
      label.textContent = truncate(zone.label, zone.w - 22, 5.3);
      group.append(label);
      svg.append(group);
    }

    const selected = state.selectedId;
    const neighbors = new Set();
    if (selected) {
      for (const edge of schematic.edges) {
        if (edge.source === selected) neighbors.add(edge.target);
        if (edge.target === selected) neighbors.add(edge.source);
      }
    }

    for (const edge of schematic.edges) {
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (!source || !target) continue;
      const tone = toneFor(edge);
      const geometry = edgeGeometry(source, target);
      const active = Boolean(selected && (edge.source === selected || edge.target === selected));
      const dimmed = Boolean(selected && !active);
      const classes = [
        "edge",
        `tone-${tone}`,
        active ? "is-active" : "",
        dimmed ? "is-dimmed" : "",
        state.pulsing && tone !== "off" ? "is-pulsing" : "",
      ].filter(Boolean).join(" ");
      const group = svgEl("g", { class: classes, "data-edge": edgeKey(edge) });
      group.append(
        svgEl("path", {
          d: geometry.d,
          class: "edge-path",
          "marker-end": `url(#${prefix}-arrow-${tone})`,
        }),
      );
      if (edge.label) {
        const label = truncate(edge.label, 220, 4.7);
        const width = Math.max(30, label.length * 4.7 + 9);
        group.append(
          svgEl("rect", {
            x: geometry.labelX - width / 2,
            y: geometry.labelY - 10,
            width,
            height: 12,
            rx: "2",
            class: "edge-label-bg",
          }),
        );
        const text = svgEl("text", { x: geometry.labelX, y: geometry.labelY, class: "edge-label" });
        text.textContent = label;
        group.append(text);
      }
      svg.append(group);
    }

    schemaNodes(svg, selected, neighbors);
    return svg;
  }

  function schemaNodes(svg, selected, neighbors) {
    schematic.nodes.forEach((node, index) => {
      const zone = zoneById.get(node.zone);
      const isSelected = selected === node.id;
      const isNeighbor = neighbors.has(node.id);
      const dimmed = Boolean(selected && !isSelected && !isNeighbor);
      const group = svgEl("g", {
        class: [
          "node",
          `tone-${statusFor(node)}`,
          isSelected ? "is-selected" : "",
          isNeighbor ? "is-neighbor" : "",
          dimmed ? "is-dimmed" : "",
        ].filter(Boolean).join(" "),
        tabindex: "0",
        role: "button",
        "aria-pressed": isSelected ? "true" : "false",
        "data-node": node.id,
      });
      group.append(
        svgEl("rect", {
          x: node.x,
          y: node.y,
          width: node.w,
          height: node.h,
          rx: "4",
          class: "node-rect",
        }),
      );
      const code = svgEl("text", { x: node.x + 11, y: node.y + 13, class: "node-zone" });
      code.textContent = `N${String(index + 1).padStart(2, "0")} · ${truncate(zone?.label || "node", node.w - 45, 4.8)}`;
      const title = svgEl("text", {
        x: node.x + 11,
        y: node.y + (node.h >= 64 ? 33 : 29),
        class: "node-title",
      });
      title.textContent = truncate(node.label, node.w - 28, 6.3);
      const sub = svgEl("text", {
        x: node.x + 11,
        y: node.y + (node.h >= 64 ? 49 : 43),
        class: "node-sub",
      });
      sub.textContent = truncate(node.sub, node.w - 24, 4.8);
      const indicator = svgEl("circle", {
        cx: node.x + node.w - 13,
        cy: node.y + 15,
        r: "3.6",
        class: "node-indicator",
      });
      group.append(code, title, sub, indicator);
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        selectNode(node.id, false);
      });
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectNode(node.id, true);
        }
      });
      svg.append(group);
    });
    svg.addEventListener("click", () => {
      if (state.selectedId) {
        state.selectedId = null;
        renderGraph();
        renderInspector();
      }
    });
  }

  function selectNode(id, keepFocus) {
    state.selectedId = id;
    state.focusAfterRender = keepFocus;
    renderGraph();
    renderInspector();
  }

  function renderGraph() {
    const svg = buildSvg();
    host.replaceChildren(svg);
    if (state.focusAfterRender && state.selectedId) {
      const selected = host.querySelector(`[data-node="${CSS.escape(state.selectedId)}"]`);
      selected?.focus({ preventScroll: true });
      state.focusAfterRender = false;
    }
  }

  function inspectorShell() {
    if (!state.selectedId) {
      const before = state.mode === "before";
      inspector.innerHTML = `
        <div class="inspector-topline">
          <span class="inspector-badge">System map</span>
          <span class="inspector-badge">${schematic.nodes.length} nodes · ${schematic.edges.length} edges</span>
        </div>
        <h3 class="inspector-title">${escapeHtml(schematic.title)}</h3>
        <p class="inspector-sub">${before ? "Incident / legacy state" : "Hardened / target state"} · click a component to inspect it</p>
        <dl class="inspector-fields">
          <div class="inspector-field">
            <dt>How to read this</dt>
            <dd>Select any node to isolate its upstream and downstream edges. The inspector shows the component's role, failure mode, security control and observability signal.</dd>
          </div>
          <div class="inspector-field">
            <dt>State legend</dt>
            <dd><span class="status-dot status-dot--ok"></span>expected path &nbsp; <span class="status-dot status-dot--warn"></span>constraint or watch &nbsp; <span class="status-dot status-dot--danger"></span>failure boundary</dd>
          </div>
        </dl>
        <p class="inspector-hint">Flow pulse animates the edges after state changes. Zoom in or pan horizontally when the diagram is wider than the viewport.</p>
      `;
      return;
    }
    const node = nodeById.get(state.selectedId);
    const zone = zoneById.get(node.zone);
    inspector.innerHTML = `
      <div class="inspector-topline">
        <span class="inspector-badge"><i class="status-dot ${statusDotClass(statusFor(node))}"></i>${escapeHtml(statusLabel(statusFor(node)))}</span>
        <button type="button" class="text-action" data-action="clear-selection">Clear focus</button>
      </div>
      <h3 class="inspector-title">${escapeHtml(node.label)}</h3>
      <p class="inspector-sub">${escapeHtml(zone?.label || "component")} · ${escapeHtml(node.sub)}</p>
      <dl class="inspector-fields">
        <div class="inspector-field"><dt>Role</dt><dd>${escapeHtml(node.role || "Component in the modeled path.")}</dd></div>
        <div class="inspector-field"><dt>Failure mode</dt><dd>${escapeHtml(node.failure || "Failure path not separately modeled.")}</dd></div>
        <div class="inspector-field"><dt>Security control / policy</dt><dd>${escapeHtml(node.control || "No separate control recorded for this node.")}</dd></div>
        <div class="inspector-field"><dt>Observability signal</dt><dd>${escapeHtml(node.signal || "No signal recorded for this node.")}</dd></div>
      </dl>
      <p class="inspector-hint">Click empty diagram space to return to the system overview. Switch incident / hardened state to compare how the same boundary behaves.</p>
    `;
  }

  function renderInspector() {
    inspectorShell();
  }

  function updateChrome() {
    modeButtons.forEach((button) => {
      const active = button.dataset.mode === state.mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    pulseButton.classList.toggle("is-active", state.pulsing);
    pulseButton.setAttribute("aria-pressed", state.pulsing ? "true" : "false");
    caption.textContent = state.mode === "before" ? schematic.beforeCaption : schematic.afterCaption;
    zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    canvas.style.width = `${state.zoom * 100}%`;
  }

  function renderAll() {
    renderGraph();
    renderInspector();
    updateChrome();
  }

  container.addEventListener("click", (event) => {
    const target = event.target.closest("[data-mode], [data-action]");
    if (!target) return;
    if (target.dataset.mode) {
      if (state.mode === target.dataset.mode) return;
      state.mode = target.dataset.mode;
      renderGraph();
      renderInspector();
      updateChrome();
      return;
    }
    const action = target.dataset.action;
    if (action === "pulse") {
      state.pulsing = !state.pulsing;
      renderGraph();
      updateChrome();
    } else if (action === "zoom-in") {
      state.zoom = Math.min(1.6, Math.round((state.zoom + 0.1) * 10) / 10);
      updateChrome();
    } else if (action === "zoom-out") {
      state.zoom = Math.max(0.8, Math.round((state.zoom - 0.1) * 10) / 10);
      updateChrome();
    } else if (action === "zoom-reset") {
      state.zoom = 1;
      updateChrome();
    } else if (action === "clear-selection") {
      state.selectedId = null;
      renderGraph();
      renderInspector();
    }
  });

  renderAll();
}

function statusDotClass(status) {
  if (status === "danger" || status === "blocked") return "status-dot--danger";
  if (status === "warn") return "status-dot--warn";
  return "status-dot--ok";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}
