(() => {
  "use strict";

  const STORAGE_KEY = "brainLibrary.paperGraph.v1";
  const NODE_W = 180; // must match .node width in style.css
  const NODE_H = 70;  // approx height used for edge-clipping math

  const NODE_COLORS = ["#3f6f5e", "#8a5a3f", "#3f5f8a", "#8a3f6e", "#6e8a3f", "#5a3f8a"];
  const TAG_COLORS = ["#c0783c", "#3c7dc0", "#a13cc0", "#3cae5a", "#c03c5a", "#c0aa3c", "#3cb6c0"];

  const el = (id) => document.getElementById(id);
  const svgNS = "http://www.w3.org/2000/svg";

  const canvasEl = el("canvas");
  const worldEl = el("world");
  const edgesLayer = el("edgesLayer");
  const nodesLayer = el("nodesLayer");
  const overlayLayer = el("overlayLayer");
  const emptyHint = el("emptyHint");
  const statsText = el("statsText");
  const searchInput = el("searchInput");
  const tagChips = el("tagChips");

  // ---------------- State ----------------
  const isFirstLoad = !localStorage.getItem(STORAGE_KEY);
  let state = loadState();
  let view = state.view || { x: 0, y: 0, scale: 1 };
  let selectedTagId = null;

  function defaultState() {
    const tagId = uid();
    const nodes = [
      { id: uid(), title: "Attention Is All You Need", authors: "Vaswani et al.", year: "2017",
        url: "https://arxiv.org/abs/1706.03762", memo: "트랜스포머 원 논문. 셀프어텐션 구조부터 이해하기.",
        x: -140, y: 0, tagIds: [tagId] },
      { id: uid(), title: "BERT: Pre-training of Deep Bidirectional Transformers", authors: "Devlin et al.", year: "2018",
        url: "https://arxiv.org/abs/1810.04805", memo: "트랜스포머 인코더를 사전학습에 활용한 후속 연구.",
        x: 140, y: 0, tagIds: [tagId] },
    ];
    return {
      nodes,
      edges: [],
      tags: [{ id: tagId, name: "Transformer" }],
      view: { x: 0, y: 0, scale: 1 },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const s = defaultState();
        s.edges.push({ id: uid(), from: s.nodes[0].id, to: s.nodes[1].id, label: "인코더 구조를 이어받음" });
        return s;
      }
      const parsed = JSON.parse(raw);
      if (!parsed.nodes) throw new Error("invalid");
      parsed.edges = parsed.edges || [];
      parsed.tags = parsed.tags || [];
      parsed.nodes.forEach((n) => { n.tagIds = n.tagIds || []; });
      return parsed;
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    state.view = view;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error("저장 실패", e);
    }
  }

  function uid() {
    return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function colorFor(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    return NODE_COLORS[h % NODE_COLORS.length];
  }

  function nodeById(id) { return state.nodes.find((n) => n.id === id); }
  function tagById(id) { return state.tags.find((t) => t.id === id); }

  function colorForTag(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 37 + id.charCodeAt(i)) >>> 0;
    return TAG_COLORS[h % TAG_COLORS.length];
  }

  // Nodes that carry the selected tag, plus every node one edge-hop away.
  function computeTagHighlight() {
    if (!selectedTagId) return null;
    const core = new Set(state.nodes.filter((n) => (n.tagIds || []).includes(selectedTagId)).map((n) => n.id));
    const focus = new Set(core);
    state.edges.forEach((ed) => {
      if (core.has(ed.from)) focus.add(ed.to);
      if (core.has(ed.to)) focus.add(ed.from);
    });
    return { core, focus };
  }

  // ---------------- View transform ----------------
  function applyView() {
    worldEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  }

  function screenToWorld(clientX, clientY) {
    const rect = canvasEl.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return { x: (sx - view.x) / view.scale, y: (sy - view.y) / view.scale };
  }

  function worldToScreen(wx, wy) {
    const rect = canvasEl.getBoundingClientRect();
    return { x: rect.left + wx * view.scale + view.x, y: rect.top + wy * view.scale + view.y };
  }

  function fitView() {
    if (state.nodes.length === 0) { view = { x: 0, y: 0, scale: 1 }; applyView(); saveState(); return; }
    const pad = 120;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    state.nodes.forEach((n) => {
      minX = Math.min(minX, n.x - NODE_W / 2);
      maxX = Math.max(maxX, n.x + NODE_W / 2);
      minY = Math.min(minY, n.y - NODE_H / 2);
      maxY = Math.max(maxY, n.y + NODE_H / 2);
    });
    const rect = canvasEl.getBoundingClientRect();
    const contentW = Math.max(maxX - minX, 1);
    const contentH = Math.max(maxY - minY, 1);
    const scale = Math.min((rect.width - pad) / contentW, (rect.height - pad) / contentH, 1.4);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    view = {
      scale,
      x: rect.width / 2 - cx * scale,
      y: rect.height / 2 - cy * scale,
    };
    applyView();
    saveState();
  }

  // ---------------- Rendering ----------------
  function render() {
    renderTagBar();
    renderNodes();
    renderEdges();
    emptyHint.classList.toggle("hidden", state.nodes.length > 0);
    statsText.textContent = `${state.nodes.length}개 논문 · ${state.edges.length}개 연결`;
  }

  function renderTagBar() {
    tagChips.innerHTML = "";
    state.tags.forEach((tag) => {
      const chip = document.createElement("div");
      chip.className = "tag-chip" + (selectedTagId === tag.id ? " active" : "");
      chip.style.setProperty("--tag-color", colorForTag(tag.id));
      chip.title = "클릭: 이 태그의 논문과 1촌 이웃 강조";
      chip.innerHTML = `<span class="dot"></span><span class="tag-name"></span><span class="tag-x">×</span>`;
      chip.querySelector(".tag-name").textContent = tag.name;
      chip.querySelector(".tag-name").addEventListener("click", () => toggleTagHighlight(tag.id));
      chip.querySelector(".dot").addEventListener("click", () => toggleTagHighlight(tag.id));
      chip.querySelector(".tag-x").addEventListener("click", (e) => { e.stopPropagation(); deleteTag(tag.id); });
      tagChips.appendChild(chip);
    });
    el("tagHint").classList.toggle("hidden", state.tags.length === 0);
  }

  function toggleTagHighlight(tagId) {
    selectedTagId = selectedTagId === tagId ? null : tagId;
    render();
  }

  function deleteTag(tagId) {
    const tag = tagById(tagId);
    if (!tag) return;
    if (!confirm(`"${tag.name}" 태그를 삭제할까요? 모든 논문에서 이 태그가 제거됩니다.`)) return;
    state.tags = state.tags.filter((t) => t.id !== tagId);
    state.nodes.forEach((n) => { n.tagIds = (n.tagIds || []).filter((id) => id !== tagId); });
    if (selectedTagId === tagId) selectedTagId = null;
    saveState();
    render();
  }

  el("addTagBtn").addEventListener("click", () => {
    const name = prompt("새 태그 이름을 입력하세요 (예: NLP, 강화학습, 읽어야 할 목록)");
    if (!name || !name.trim()) return;
    state.tags.push({ id: uid(), name: name.trim() });
    saveState();
    render();
  });

  function matchesSearch(node, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return (node.title || "").toLowerCase().includes(q) || (node.authors || "").toLowerCase().includes(q);
  }

  function renderNodes() {
    const q = searchInput.value.trim();
    const hl = computeTagHighlight();
    nodesLayer.innerHTML = "";
    state.nodes.forEach((n) => {
      const card = document.createElement("div");
      card.className = "node" + (n.memo && n.memo.trim() ? " has-memo" : "");
      const tagDim = hl && !hl.focus.has(n.id);
      if (!matchesSearch(n, q) || tagDim) card.classList.add("dim");
      if (hl && hl.core.has(n.id)) {
        card.classList.add("tag-core");
        card.style.setProperty("--tag-highlight", colorForTag(selectedTagId));
      }
      card.style.setProperty("--node-color", colorFor(n.id));
      card.style.left = n.x + "px";
      card.style.top = n.y + "px";
      card.dataset.id = n.id;

      const title = document.createElement("div");
      title.className = "n-title";
      title.textContent = n.title || "(제목 없음)";
      card.appendChild(title);

      if (n.authors || n.year) {
        const meta = document.createElement("div");
        meta.className = "n-meta";
        meta.textContent = [n.authors, n.year].filter(Boolean).join(" · ");
        card.appendChild(meta);
      }

      if (n.url) {
        const link = document.createElement("a");
        link.className = "n-link";
        link.href = n.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "🔗 원문 열기";
        link.addEventListener("mousedown", (e) => e.stopPropagation());
        card.appendChild(link);
      }

      const tagIds = (n.tagIds || []).filter((id) => tagById(id));
      if (tagIds.length) {
        const tagsRow = document.createElement("div");
        tagsRow.className = "n-tags";
        tagsRow.title = tagIds.map((id) => tagById(id).name).join(", ");
        tagIds.forEach((id) => {
          const dot = document.createElement("span");
          dot.className = "dot";
          dot.style.background = colorForTag(id);
          tagsRow.appendChild(dot);
        });
        card.appendChild(tagsRow);
      }

      const memoDot = document.createElement("div");
      memoDot.className = "n-memo-dot";
      memoDot.title = "메모 있음";
      card.appendChild(memoDot);

      const del = document.createElement("div");
      del.className = "n-del";
      del.textContent = "×";
      del.title = "삭제";
      del.addEventListener("mousedown", (e) => e.stopPropagation());
      del.addEventListener("click", (e) => { e.stopPropagation(); deleteNode(n.id); });
      card.appendChild(del);

      const handle = document.createElement("div");
      handle.className = "n-handle";
      handle.title = "드래그해서 다른 논문과 연결";
      handle.addEventListener("mousedown", (e) => startConnect(e, n.id));
      card.appendChild(handle);

      card.addEventListener("mousedown", (e) => startNodeDrag(e, n.id));
      card.addEventListener("mouseenter", () => scheduleShowMemo(n.id, card));
      card.addEventListener("mouseleave", () => scheduleHideMemo());
      card.addEventListener("dblclick", (e) => { e.stopPropagation(); openNodeModal(n.id); });
      card.addEventListener("contextmenu", (e) => { e.preventDefault(); deleteNode(n.id); });

      nodesLayer.appendChild(card);
    });
  }

  // Finds a spot near (cx, cy) that doesn't overlap any existing node card,
  // spiraling outward (golden-angle) from the requested center until one is free.
  function findFreeSpot(cx, cy) {
    const MIN_DIST = Math.hypot(NODE_W, NODE_H) * 0.85;
    const isFree = (x, y) => state.nodes.every((n) => Math.hypot(n.x - x, n.y - y) >= MIN_DIST);
    if (isFree(cx, cy)) return { x: cx, y: cy };
    for (let i = 1; i <= 200; i++) {
      const angle = i * 137.5077640500378 * (Math.PI / 180);
      const radius = 36 * Math.sqrt(i);
      const x = cx + radius * Math.cos(angle);
      const y = cy + radius * Math.sin(angle);
      if (isFree(x, y)) return { x, y };
    }
    return { x: cx + (Math.random() - 0.5) * 300, y: cy + (Math.random() - 0.5) * 300 };
  }

  function clipToBox(cx, cy, hw, hh, dx, dy) {
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    const scaleX = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const scaleY = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    const s = Math.min(scaleX, scaleY);
    return { x: cx + dx * s, y: cy + dy * s };
  }

  function renderEdges() {
    const q = searchInput.value.trim();
    const hl = computeTagHighlight();
    edgesLayer.innerHTML = "";
    // remove old label overlays
    Array.from(nodesLayer.querySelectorAll(".edge-label")).forEach((elx) => elx.remove());

    const defs = document.createElementNS(svgNS, "defs");
    defs.innerHTML = `<marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
      <path d="M0,0 L8,4 L0,8 Z" fill="var(--edge-color)"></path>
    </marker>`;
    edgesLayer.appendChild(defs);

    state.edges.forEach((edge) => {
      const from = nodeById(edge.from);
      const to = nodeById(edge.to);
      if (!from || !to) return;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const start = clipToBox(from.x, from.y, NODE_W / 2, NODE_H / 2, dx, dy);
      const end = clipToBox(to.x, to.y, NODE_W / 2, NODE_H / 2, -dx, -dy);

      const searchDim = q && !(matchesSearch(from, q) || matchesSearch(to, q));
      const tagDim = hl && !(hl.core.has(from.id) || hl.core.has(to.id));
      const dim = searchDim || tagDim;

      const hit = document.createElementNS(svgNS, "line");
      hit.setAttribute("class", "edge-hit");
      hit.setAttribute("x1", start.x); hit.setAttribute("y1", start.y);
      hit.setAttribute("x2", end.x); hit.setAttribute("y2", end.y);
      hit.addEventListener("click", (e) => openEdgeEditor(e, edge.id));
      hit.addEventListener("contextmenu", (e) => { e.preventDefault(); deleteEdge(edge.id); });
      edgesLayer.appendChild(hit);

      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("class", "edge-line" + (dim ? " dim" : ""));
      line.setAttribute("x1", start.x); line.setAttribute("y1", start.y);
      line.setAttribute("x2", end.x); line.setAttribute("y2", end.y);
      line.setAttribute("marker-end", "url(#arrowhead)");
      edgesLayer.appendChild(line);

      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      const label = document.createElement("div");
      label.className = "edge-label" + (edge.label ? "" : " empty") + (dim ? " dim" : "");
      label.textContent = edge.label ? edge.label : "관계 추가…";
      label.style.left = mx + "px";
      label.style.top = my + "px";
      label.title = "클릭해서 관계 편집 (우클릭: 삭제)";
      label.addEventListener("click", (e) => openEdgeEditor(e, edge.id));
      label.addEventListener("contextmenu", (e) => { e.preventDefault(); deleteEdge(edge.id); });
      nodesLayer.appendChild(label);
    });
  }

  // ---------------- Node dragging ----------------
  let dragging = null; // {id, startWorld, startNode}

  function startNodeDrag(e, id) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const n = nodeById(id);
    if (!n) return;
    const startWorld = screenToWorld(e.clientX, e.clientY);
    dragging = { id, startWorld, startX: n.x, startY: n.y, moved: false };
    const card = nodesLayer.querySelector(`.node[data-id="${id}"]`);
    if (card) card.classList.add("dragging");
    hideMemoPopover();
    window.addEventListener("mousemove", onNodeDragMove);
    window.addEventListener("mouseup", onNodeDragEnd);
  }

  function onNodeDragMove(e) {
    if (!dragging) return;
    const w = screenToWorld(e.clientX, e.clientY);
    const dx = w.x - dragging.startWorld.x;
    const dy = w.y - dragging.startWorld.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragging.moved = true;
    const n = nodeById(dragging.id);
    if (!n) return;
    n.x = dragging.startX + dx;
    n.y = dragging.startY + dy;
    renderNodes();
    renderEdges();
  }

  function onNodeDragEnd() {
    window.removeEventListener("mousemove", onNodeDragMove);
    window.removeEventListener("mouseup", onNodeDragEnd);
    if (dragging) saveState();
    dragging = null;
  }

  // ---------------- Connecting nodes ----------------
  let connecting = null; // {fromId, tempLine}

  function startConnect(e, fromId) {
    e.preventDefault();
    e.stopPropagation();
    const from = nodeById(fromId);
    if (!from) return;
    hideMemoPopover();
    const tempLine = document.createElementNS(svgNS, "line");
    tempLine.setAttribute("class", "temp-line");
    tempLine.setAttribute("x1", from.x);
    tempLine.setAttribute("y1", from.y);
    tempLine.setAttribute("x2", from.x);
    tempLine.setAttribute("y2", from.y);
    edgesLayer.appendChild(tempLine);
    connecting = { fromId, tempLine };
    window.addEventListener("mousemove", onConnectMove);
    window.addEventListener("mouseup", onConnectEnd);
  }

  function onConnectMove(e) {
    if (!connecting) return;
    const w = screenToWorld(e.clientX, e.clientY);
    connecting.tempLine.setAttribute("x2", w.x);
    connecting.tempLine.setAttribute("y2", w.y);
  }

  function onConnectEnd(e) {
    window.removeEventListener("mousemove", onConnectMove);
    window.removeEventListener("mouseup", onConnectEnd);
    if (!connecting) return;
    connecting.tempLine.remove();
    const fromId = connecting.fromId;
    connecting = null;
    const w = screenToWorld(e.clientX, e.clientY);
    const target = state.nodes.find((n) =>
      n.id !== fromId &&
      Math.abs(w.x - n.x) <= NODE_W / 2 &&
      Math.abs(w.y - n.y) <= NODE_H / 2
    );
    if (target) {
      const toId = target.id;
      if (toId && toId !== fromId) {
        const exists = state.edges.some((ed) => ed.from === fromId && ed.to === toId);
        if (!exists) {
          const edge = { id: uid(), from: fromId, to: toId, label: "" };
          state.edges.push(edge);
          saveState();
          render();
          openEdgeEditor(e, edge.id);
        }
      }
    }
  }

  // ---------------- Memo popover (hover) ----------------
  let memoTimer = null;
  let currentMemoNodeId = null;
  let activePopover = null;

  function scheduleShowMemo(id, cardEl) {
    if (dragging || connecting) return;
    clearTimeout(memoTimer);
    memoTimer = setTimeout(() => showMemoPopover(id, cardEl), 180);
  }

  function scheduleHideMemo() {
    clearTimeout(memoTimer);
    memoTimer = setTimeout(() => {
      if (activePopover && activePopover.matches(":hover")) return;
      hideMemoPopover();
    }, 220);
  }

  function showMemoPopover(id, cardEl) {
    if (currentMemoNodeId === id) return;
    hideMemoPopover();
    const n = nodeById(id);
    if (!n) return;
    currentMemoNodeId = id;
    const rect = cardEl.getBoundingClientRect();
    const pop = document.createElement("div");
    pop.className = "popover";
    pop.innerHTML = `<div class="p-label">📝 ${escapeHtml(n.title || "메모")}</div>
      <textarea rows="4" placeholder="이 논문에 대한 간단한 메모…"></textarea>`;
    const ta = pop.querySelector("textarea");
    ta.value = n.memo || "";
    ta.addEventListener("input", () => {
      n.memo = ta.value;
      const card = nodesLayer.querySelector(`.node[data-id="${id}"]`);
      if (card) card.classList.toggle("has-memo", !!ta.value.trim());
      debounceSave();
    });
    pop.addEventListener("mouseenter", () => clearTimeout(memoTimer));
    pop.addEventListener("mouseleave", scheduleHideMemo);

    overlayLayer.appendChild(pop);
    const popW = 240;
    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - popW - 8));
    let top = rect.top - pop.offsetHeight - 10;
    if (top < 8) top = rect.bottom + 10;
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    activePopover = pop;
  }

  function hideMemoPopover() {
    clearTimeout(memoTimer);
    const p = activePopover;
    activePopover = null;
    currentMemoNodeId = null;
    if (p && p.isConnected) p.remove();
  }

  let saveTimer = null;
  function debounceSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 300);
  }

  // ---------------- Edge label editor ----------------
  function openEdgeEditor(e, edgeId) {
    e.stopPropagation();
    hideMemoPopover();
    closeEdgeEditor();
    const edge = state.edges.find((ed) => ed.id === edgeId);
    if (!edge) return;
    const pop = document.createElement("div");
    pop.className = "popover edge-editor";
    pop.innerHTML = `<div class="p-label">🔗 이 논문들은 어떤 관계인가요?</div>
      <input type="text" maxlength="120" placeholder="예: 방법론을 확장함" />`;
    const input = pop.querySelector("input");
    input.value = edge.label || "";
    let cancelled = false;
    const commit = () => { edge.label = input.value.trim(); saveState(); renderEdges(); };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { commit(); closeEdgeEditor(); }
      if (ev.key === "Escape") { cancelled = true; closeEdgeEditor(); }
    });
    input.addEventListener("blur", () => { if (!cancelled) commit(); closeEdgeEditor(); });

    overlayLayer.appendChild(pop);
    const popW = 200;
    let left = e.clientX - popW / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - popW - 8));
    let top = e.clientY - 60;
    if (top < 8) top = e.clientY + 16;
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    activePopover = pop;
    setTimeout(() => input.focus(), 0);
  }

  function closeEdgeEditor() {
    const p = activePopover;
    activePopover = null;
    if (p && p.isConnected) p.remove();
  }

  // ---------------- Delete ----------------
  function deleteNode(id) {
    const n = nodeById(id);
    if (!n) return;
    if (!confirm(`"${n.title || "이 논문"}" 을(를) 삭제할까요? 연결된 관계도 함께 삭제됩니다.`)) return;
    state.nodes = state.nodes.filter((x) => x.id !== id);
    state.edges = state.edges.filter((ed) => ed.from !== id && ed.to !== id);
    saveState();
    render();
  }

  function deleteEdge(id) {
    if (!confirm("이 연결을 삭제할까요?")) return;
    state.edges = state.edges.filter((ed) => ed.id !== id);
    saveState();
    render();
  }

  // ---------------- Node modal (add/edit) ----------------
  const nodeModal = el("nodeModal");
  const fieldTitle = el("fieldTitle");
  const fieldAuthors = el("fieldAuthors");
  const fieldYear = el("fieldYear");
  const fieldUrl = el("fieldUrl");
  const fieldMemo = el("fieldMemo");
  const fieldTagPicker = el("fieldTagPicker");
  let editingNodeId = null;
  let modalTagIds = new Set();

  function openNodeModal(id) {
    editingNodeId = id || null;
    const n = id ? nodeById(id) : null;
    el("nodeModalTitle").textContent = n ? "논문 편집" : "새 논문 추가";
    fieldTitle.value = n ? n.title || "" : "";
    fieldAuthors.value = n ? n.authors || "" : "";
    fieldYear.value = n ? n.year || "" : "";
    fieldUrl.value = n ? n.url || "" : "";
    fieldMemo.value = n ? n.memo || "" : "";
    modalTagIds = new Set(n ? (n.tagIds || []) : []);
    renderTagPicker();
    el("nodeDeleteBtn").style.display = n ? "" : "none";
    nodeModal.classList.remove("hidden");
    setTimeout(() => fieldTitle.focus(), 0);
  }

  function renderTagPicker() {
    fieldTagPicker.innerHTML = "";
    if (state.tags.length === 0) {
      const hint = document.createElement("div");
      hint.className = "tag-chip empty-hint";
      hint.textContent = "상단 '+ 태그'로 먼저 태그를 만들어보세요";
      fieldTagPicker.appendChild(hint);
      return;
    }
    state.tags.forEach((tag) => {
      const chip = document.createElement("div");
      chip.className = "tag-chip" + (modalTagIds.has(tag.id) ? " active" : "");
      chip.style.setProperty("--tag-color", colorForTag(tag.id));
      chip.innerHTML = `<span class="dot"></span><span>${escapeHtml(tag.name)}</span>`;
      chip.addEventListener("click", () => {
        if (modalTagIds.has(tag.id)) modalTagIds.delete(tag.id); else modalTagIds.add(tag.id);
        renderTagPicker();
      });
      fieldTagPicker.appendChild(chip);
    });
  }

  function closeNodeModal() {
    nodeModal.classList.add("hidden");
    editingNodeId = null;
  }

  function saveNodeModal() {
    const title = fieldTitle.value.trim();
    if (!title) { fieldTitle.focus(); return; }
    if (editingNodeId) {
      const n = nodeById(editingNodeId);
      if (n) {
        n.title = title;
        n.authors = fieldAuthors.value.trim();
        n.year = fieldYear.value.trim();
        n.url = fieldUrl.value.trim();
        n.memo = fieldMemo.value;
        n.tagIds = Array.from(modalTagIds);
      }
    } else {
      const center = screenToWorld(canvasEl.getBoundingClientRect().left + canvasEl.clientWidth / 2,
                                    canvasEl.getBoundingClientRect().top + canvasEl.clientHeight / 2);
      const spot = findFreeSpot(center.x, center.y);
      state.nodes.push({
        id: uid(),
        title,
        authors: fieldAuthors.value.trim(),
        year: fieldYear.value.trim(),
        url: fieldUrl.value.trim(),
        memo: fieldMemo.value,
        tagIds: Array.from(modalTagIds),
        x: spot.x,
        y: spot.y,
      });
    }
    saveState();
    closeNodeModal();
    render();
  }

  el("addNodeBtn").addEventListener("click", () => openNodeModal(null));
  el("nodeCancelBtn").addEventListener("click", closeNodeModal);
  el("nodeSaveBtn").addEventListener("click", saveNodeModal);
  el("nodeDeleteBtn").addEventListener("click", () => {
    if (editingNodeId) { const id = editingNodeId; closeNodeModal(); deleteNode(id); }
  });
  nodeModal.addEventListener("mousedown", (e) => { if (e.target === nodeModal) closeNodeModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !nodeModal.classList.contains("hidden")) closeNodeModal();
  });

  // ---------------- Pan & zoom ----------------
  let panning = null;

  canvasEl.addEventListener("mousedown", (e) => {
    if (e.target !== canvasEl && e.target !== worldEl && e.target !== edgesLayer && e.target !== nodesLayer) return;
    if (e.button !== 0) return;
    panning = { startX: e.clientX, startY: e.clientY, viewX: view.x, viewY: view.y };
    canvasEl.classList.add("panning");
    hideMemoPopover();
    closeEdgeEditor();
    window.addEventListener("mousemove", onPanMove);
    window.addEventListener("mouseup", onPanEnd);
  });

  function onPanMove(e) {
    if (!panning) return;
    view.x = panning.viewX + (e.clientX - panning.startX);
    view.y = panning.viewY + (e.clientY - panning.startY);
    applyView();
  }

  function onPanEnd() {
    window.removeEventListener("mousemove", onPanMove);
    window.removeEventListener("mouseup", onPanEnd);
    if (panning) saveState();
    panning = null;
    canvasEl.classList.remove("panning");
  }

  canvasEl.addEventListener("wheel", (e) => {
    e.preventDefault();
    const before = screenToWorld(e.clientX, e.clientY);
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.min(2.5, Math.max(0.25, view.scale * factor));
    const rect = canvasEl.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    view.scale = newScale;
    view.x = sx - before.x * newScale;
    view.y = sy - before.y * newScale;
    applyView();
    debounceSave();
  }, { passive: false });

  // ---------------- Search ----------------
  searchInput.addEventListener("input", () => render());

  // ---------------- Export / Import ----------------
  el("exportBtn").addEventListener("click", () => {
    const data = JSON.stringify({ nodes: state.nodes, edges: state.edges, tags: state.tags }, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const date = new Date().toISOString().slice(0, 10);
    a.download = `brain-library-${date}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  el("importBtn").addEventListener("click", () => el("importFile").click());
  el("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed.nodes)) throw new Error("invalid");
        if (!confirm("현재 그래프를 불러온 JSON으로 덮어씁니다. 계속할까요?")) return;
        state.nodes = parsed.nodes;
        state.nodes.forEach((n) => { n.tagIds = n.tagIds || []; });
        state.edges = Array.isArray(parsed.edges) ? parsed.edges : [];
        state.tags = Array.isArray(parsed.tags) ? parsed.tags : [];
        selectedTagId = null;
        saveState();
        render();
        fitView();
      } catch (err) {
        alert("올바른 JSON 파일이 아니에요.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  el("clearBtn").addEventListener("click", () => {
    if (state.nodes.length === 0) return;
    if (!confirm("모든 논문과 연결을 삭제할까요? 이 작업은 되돌릴 수 없습니다.")) return;
    state.nodes = [];
    state.edges = [];
    state.tags = [];
    selectedTagId = null;
    saveState();
    render();
  });

  el("fitViewBtn").addEventListener("click", fitView);

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  window.addEventListener("resize", () => {});

  // ---------------- Init ----------------
  applyView();
  render();
  if (isFirstLoad) fitView();
})();
