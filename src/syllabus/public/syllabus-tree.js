/**
 * Shared Dynamic Syllabus Tree Editor (Vanilla JS, CSP-safe, zero hardcoded node types).
 * - Accepts initialTreeData (from SSR or SWR cache) for 0ms instant paint!
 * - Single-round-trip mutations: consumes res.data.treeData directly (zero follow-up GET).
 * - Shimmer skeleton for uncached loads, subtle "Saving..." pill, .row-busy states,
 *   inline spinner on Trash icon during dependency check, Swal showLoaderOnConfirm,
 *   and instant optimistic feedback for ↑/↓ reordering.
 */
(function () {
  'use strict';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function mount(options = {}) {
    const root = options.root || document.getElementById('syllabus-tree-app');
    if (!root || !window.AuthPortal) return null;

    const { apiRequest, toast, withButtonBusy, treeSkeletonHtml } = window.AuthPortal;
    const apiBase = options.apiBase || root.dataset.apiBase;
    if (!apiBase) return null;

    const isGlobal =
      typeof options.isGlobal === 'boolean' ? options.isGlobal : root.dataset.isGlobal === 'true';
    const onDataChange = typeof options.onDataChange === 'function' ? options.onDataChange : null;

    const treeContainer = root.querySelector('[data-tree-container]');
    const searchInput = root.querySelector('[data-tree-search]');
    const addRootBtn = root.querySelector('[data-add-root-node]');
    const expandAllBtn = root.querySelector('[data-expand-all]');
    const collapseAllBtn = root.querySelector('[data-collapse-all]');
    const editMetaBtn = document.querySelector('[data-edit-syllabus-meta]');

    // Subtle inline saving indicator inside toolbar (created once)
    let savingBadge = root.querySelector('[data-tree-saving-badge]');
    if (!savingBadge && treeContainer && treeContainer.parentElement) {
      savingBadge = document.createElement('div');
      savingBadge.dataset.treeSavingBadge = 'true';
      savingBadge.className = 'hidden text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-2.5 py-1';
      savingBadge.innerHTML =
        '<span class="inline-flex items-center gap-1.5"><span class="inline-block animate-spin size-3 border-2 border-indigo-600 border-t-transparent rounded-full"></span><span data-saving-text>Saving changes...</span></span>';
      treeContainer.parentElement.insertBefore(savingBadge, treeContainer);
    }

    const setSaving = (busy, label = 'Saving changes...') => {
      if (!savingBadge) return;
      const textEl = savingBadge.querySelector('[data-saving-text]');
      if (textEl) textEl.textContent = label;
      savingBadge.classList.toggle('hidden', !busy);
    };

    const state = {
      syllabus: null,
      stats: { nodeCount: 0, rootCount: 0, maxDepth: 0 },
      nodes: [],
      tree: [],
      nodeMap: new Map(),
      expandedIds: new Set(),
      initializedExpand: false,
      search: '',
      dragNodeId: null,
      dropTargetId: null,
      dropZone: null,
      loadToken: 0,
      mutating: false,
      destroyed: false,
    };

    if (searchInput) searchInput.value = '';

    function getDescendantIds(nodeId) {
      const blocked = new Set([nodeId]);
      let added = true;
      while (added) {
        added = false;
        for (const n of state.nodes) {
          if (n.parentId && blocked.has(n.parentId) && !blocked.has(n.id)) {
            blocked.add(n.id);
            added = true;
          }
        }
      }
      return blocked;
    }

    function getBreadcrumbPath(nodeId) {
      const parts = [];
      let cur = state.nodeMap.get(nodeId);
      const guard = new Set();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        parts.unshift(cur.title);
        cur = cur.parentId ? state.nodeMap.get(cur.parentId) : null;
      }
      return parts.join(' › ');
    }

    function getSiblingsSorted(parentId) {
      return state.nodes
        .filter((n) => (n.parentId || null) === (parentId || null))
        .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    }

    function updateHeaderStats() {
      const setText = (sel, val) => {
        document.querySelectorAll(sel).forEach((el) => {
          el.textContent = String(val);
        });
      };
      setText('[data-stat-nodes]', state.stats.nodeCount);
      setText('[data-stat-roots]', state.stats.rootCount);
      setText('[data-stat-depth]', state.stats.maxDepth);
      if (state.syllabus) {
        setText('[data-stat-version]', `v${state.syllabus.version}`);
        setText('[data-syllabus-title-display]', state.syllabus.title);
        setText(
          '[data-syllabus-desc-display]',
          state.syllabus.description || 'Dynamic hierarchical syllabus tree — unlimited nesting levels.'
        );
        document.querySelectorAll('[data-badge-customized]').forEach((el) => {
          el.classList.toggle('hidden', !state.syllabus.isCustomized);
        });
      }
      if (onDataChange && state.syllabus) {
        onDataChange({
          syllabus: state.syllabus,
          stats: state.stats,
          nodes: state.nodes,
          tree: state.tree,
        });
      }
    }

    function applyTreePayload(payload) {
      if (!payload || state.destroyed) return;
      state.syllabus = payload.syllabus;
      state.stats = payload.stats;
      state.nodes = payload.nodes || [];
      state.tree = payload.tree || [];
      state.nodeMap = new Map(state.nodes.map((n) => [n.id, n]));

      if (!state.initializedExpand) {
        state.nodes.forEach((n) => {
          if (n.depth < 2) state.expandedIds.add(n.id);
        });
        state.initializedExpand = true;
      } else {
        state.expandedIds.forEach((id) => {
          if (!state.nodeMap.has(id)) state.expandedIds.delete(id);
        });
      }

      updateHeaderStats();
      renderTree();
    }

    async function loadTree({ silent = false } = {}) {
      if (state.destroyed) return;
      const myToken = ++state.loadToken;
      if (!silent) {
        treeContainer.innerHTML = treeSkeletonHtml
          ? treeSkeletonHtml(5)
          : '<div class="py-10 text-center text-sm text-slate-400">Loading syllabus tree...</div>';
      } else {
        setSaving(true, 'Refreshing...');
      }

      const res = await apiRequest(apiBase, { method: 'GET' });
      if (state.destroyed || myToken !== state.loadToken) return;
      if (silent) setSaving(false);

      if (!res.ok) {
        if (!silent) {
          treeContainer.innerHTML = `<div class="py-10 text-center text-sm text-rose-600">${esc(res.message)}</div>`;
        }
        return;
      }
      applyTreePayload(res.data);
    }

    function filterBranch(nodes, query) {
      if (!query) {
        return nodes.map((n) => ({ node: n, children: filterBranch(n.children || [], query) }));
      }
      const out = [];
      for (const n of nodes) {
        const sub = filterBranch(n.children || [], query);
        const hay = `${n.title} ${n.label || ''} ${n.code || ''} ${n.description || ''}`.toLowerCase();
        if (hay.includes(query) || sub.length > 0) {
          out.push({ node: n, children: sub });
        }
      }
      return out;
    }

    function highlightMatch(text, query) {
      const safe = esc(text);
      if (!query) return safe;
      const rx = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
      return safe.replace(rx, '<mark class="rounded bg-amber-100 px-0.5 text-slate-900">$1</mark>');
    }

    function renderBranch(wrappedNodes, query, visualDepth) {
      if (!wrappedNodes.length) return '';
      const listCls =
        visualDepth === 0
          ? 'space-y-1.5'
          : visualDepth <= 7
            ? 'ml-4 sm:ml-6 pl-2.5 sm:pl-3 border-l border-slate-200 space-y-1.5 mt-1.5'
            : 'ml-2 pl-2 border-l border-dashed border-indigo-200 space-y-1.5 mt-1.5';

      return `<ul class="${listCls}">${wrappedNodes
        .map(({ node, children }) => {
          const hasChildren = (node.children || []).length > 0;
          const isExpanded = query ? true : state.expandedIds.has(node.id);
          const siblings = getSiblingsSorted(node.parentId);
          const sibIdx = siblings.findIndex((s) => s.id === node.id);
          const canUp = sibIdx > 0;
          const canDown = sibIdx !== -1 && sibIdx < siblings.length - 1;

          return `
            <li data-tree-item="${node.id}">
              <div
                class="tree-node-row group relative flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 hover:border-slate-300 hover:bg-slate-50/60 transition"
                draggable="true"
                data-node-id="${node.id}"
              >
                <div class="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                  <span class="cursor-grab active:cursor-grabbing text-slate-300 hover:text-slate-600 shrink-0 touch-none" title="Drag to reorder or nest">
                    <i data-lucide="grip-vertical" class="size-4"></i>
                  </span>

                  <button
                    type="button"
                    data-toggle-node="${node.id}"
                    aria-label="${isExpanded ? 'Collapse' : 'Expand'} ${esc(node.title)}"
                    class="flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition ${hasChildren ? '' : 'opacity-25 pointer-events-none'}"
                  >
                    <i data-lucide="${isExpanded ? 'chevron-down' : 'chevron-right'}" class="size-3.5"></i>
                  </button>

                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-sm font-medium text-slate-900 break-words">${highlightMatch(node.title, query)}</span>
                      ${node.label ? `<span class="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/15">${highlightMatch(node.label, query)}</span>` : ''}
                      ${node.code ? `<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">${highlightMatch(node.code, query)}</span>` : ''}
                      ${node.depth >= 4 ? `<span class="rounded bg-slate-50 px-1 py-0.5 text-[9px] font-semibold text-slate-400 ring-1 ring-inset ring-slate-200">L${node.depth + 1}</span>` : ''}
                      ${hasChildren ? `<span class="text-[11px] font-medium text-slate-400">${node.children.length}</span>` : ''}
                    </div>
                    ${node.description ? `<p class="text-[11px] text-slate-500 mt-0.5 line-clamp-1">${highlightMatch(node.description, query)}</p>` : ''}
                  </div>
                </div>

                <div class="flex items-center gap-0.5 shrink-0 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button type="button" data-action="up" data-id="${node.id}" ${canUp ? '' : 'disabled'} class="hidden sm:flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-25 disabled:cursor-not-allowed transition" title="Move up">
                    <i data-lucide="arrow-up" class="size-3.5"></i>
                  </button>
                  <button type="button" data-action="down" data-id="${node.id}" ${canDown ? '' : 'disabled'} class="hidden sm:flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-25 disabled:cursor-not-allowed transition" title="Move down">
                    <i data-lucide="arrow-down" class="size-3.5"></i>
                  </button>
                  <button type="button" data-action="add-child" data-id="${node.id}" class="flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition" title="Add child node">
                    <i data-lucide="plus" class="size-3.5"></i>
                  </button>
                  <button type="button" data-action="edit" data-id="${node.id}" class="flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition" title="Rename / Edit">
                    <i data-lucide="pencil" class="size-3.5"></i>
                  </button>
                  <button type="button" data-action="move" data-id="${node.id}" class="flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition" title="Move to another parent">
                    <i data-lucide="folder-input" class="size-3.5"></i>
                  </button>
                  <button type="button" data-action="delete" data-id="${node.id}" class="flex size-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition" title="Delete node">
                    <i data-lucide="trash-2" class="size-3.5"></i>
                  </button>
                </div>
              </div>
              ${hasChildren && isExpanded ? renderBranch(children, query, visualDepth + 1) : ''}
            </li>
          `;
        })
        .join('')}</ul>`;
    }

    function renderTree() {
      const query = state.search.trim().toLowerCase();
      if (!state.tree.length) {
        treeContainer.innerHTML = `
          <div class="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 py-12 px-6 text-center">
            <span class="mx-auto flex size-11 items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-400 mb-3 shadow-2xs">
              <i data-lucide="git-fork" class="size-5"></i>
            </span>
            <h3 class="text-sm font-semibold text-slate-900">Your syllabus tree is empty</h3>
            <p class="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Add any top-level item to begin — no predefined structure required. Nest as many levels deep as your syllabus needs.
            </p>
            <button type="button" data-empty-add-root class="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition">
              <i data-lucide="plus" class="size-3.5"></i>
              Add Root
            </button>
          </div>
        `;
        const emptyBtn = treeContainer.querySelector('[data-empty-add-root]');
        if (emptyBtn) emptyBtn.addEventListener('click', () => openNodeModal({ mode: 'create', parentId: null }));
        refreshIcons();
        return;
      }

      const filtered = filterBranch(state.tree, query);
      if (!filtered.length) {
        treeContainer.innerHTML = `<div class="py-10 text-center text-sm text-slate-500">No items match "${esc(state.search)}".</div>`;
        return;
      }

      treeContainer.innerHTML = renderBranch(filtered, query, 0);
      bindTreeEvents();
      refreshIcons();
    }

    function markRowBusy(nodeId, busy) {
      const row = treeContainer.querySelector(`.tree-node-row[data-node-id="${nodeId}"]`);
      if (row) row.classList.toggle('row-busy', busy);
    }

    function bindTreeEvents() {
      treeContainer.querySelectorAll('[data-toggle-node]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.toggleNode;
          if (state.expandedIds.has(id)) state.expandedIds.delete(id);
          else state.expandedIds.add(id);
          renderTree();
        });
      });

      treeContainer.querySelectorAll('[data-action]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (state.mutating) return;
          const action = btn.dataset.action;
          const id = btn.dataset.id;
          const node = state.nodeMap.get(id);
          if (!node) return;

          if (action === 'add-child') openNodeModal({ mode: 'create', parentId: id });
          else if (action === 'edit') openNodeModal({ mode: 'edit', node });
          else if (action === 'move') openMoveModal(node);
          else if (action === 'delete') await handleDelete(node, btn);
          else if (action === 'up' || action === 'down') {
            const siblings = getSiblingsSorted(node.parentId);
            const idx = siblings.findIndex((s) => s.id === id);
            const targetIdx = action === 'up' ? idx - 1 : idx + 1;
            if (targetIdx < 0 || targetIdx >= siblings.length) return;
            await performMove(node.id, node.parentId || null, targetIdx);
          }
        });
      });

      const rows = treeContainer.querySelectorAll('.tree-node-row');
      const clearIndicators = () => {
        rows.forEach((r) =>
          r.classList.remove('tree-drop-before', 'tree-drop-after', 'tree-drop-inside', 'tree-drop-invalid')
        );
      };

      rows.forEach((row) => {
        const id = row.dataset.nodeId;

        row.addEventListener('dragstart', (e) => {
          if (state.mutating) {
            e.preventDefault();
            return;
          }
          state.dragNodeId = id;
          row.classList.add('opacity-50');
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        });

        row.addEventListener('dragend', () => {
          state.dragNodeId = null;
          state.dropTargetId = null;
          state.dropZone = null;
          row.classList.remove('opacity-50');
          clearIndicators();
        });

        row.addEventListener('dragover', (e) => {
          if (!state.dragNodeId) return;
          e.preventDefault();
          clearIndicators();

          const blocked = getDescendantIds(state.dragNodeId);
          if (blocked.has(id)) {
            e.dataTransfer.dropEffect = 'none';
            row.classList.add('tree-drop-invalid');
            state.dropTargetId = null;
            state.dropZone = null;
            return;
          }

          const rect = row.getBoundingClientRect();
          const relY = (e.clientY - rect.top) / rect.height;
          const zone = relY < 0.28 ? 'before' : relY > 0.72 ? 'after' : 'inside';
          state.dropTargetId = id;
          state.dropZone = zone;
          e.dataTransfer.dropEffect = 'move';
          row.classList.add(`tree-drop-${zone}`);
        });

        row.addEventListener('dragleave', () => {
          row.classList.remove('tree-drop-before', 'tree-drop-after', 'tree-drop-inside', 'tree-drop-invalid');
        });

        row.addEventListener('drop', async (e) => {
          e.preventDefault();
          const draggedId = state.dragNodeId || e.dataTransfer.getData('text/plain');
          const targetId = state.dropTargetId || id;
          const zone = state.dropZone || 'inside';
          clearIndicators();
          state.dragNodeId = null;
          state.dropTargetId = null;
          state.dropZone = null;

          if (!draggedId || !targetId || state.mutating) return;
          const blocked = getDescendantIds(draggedId);
          if (blocked.has(targetId)) {
            toast('error', 'Invalid move', 'Cannot move a node into itself or its own descendant.');
            return;
          }

          const targetNode = state.nodeMap.get(targetId);
          if (!targetNode) return;

          if (zone === 'inside') {
            const destChildren = getSiblingsSorted(targetNode.id).filter((s) => s.id !== draggedId);
            state.expandedIds.add(targetNode.id);
            await performMove(draggedId, targetNode.id, destChildren.length);
          } else {
            const destParentId = targetNode.parentId || null;
            const sibsWithoutDragged = getSiblingsSorted(destParentId).filter((s) => s.id !== draggedId);
            const tIdx = sibsWithoutDragged.findIndex((s) => s.id === targetNode.id);
            const insertAt = zone === 'before' ? tIdx : tIdx + 1;
            await performMove(draggedId, destParentId, Math.max(0, insertAt));
          }
        });
      });
    }

    async function performMove(nodeId, newParentId, newOrder) {
      if (state.mutating) return;
      state.mutating = true;
      markRowBusy(nodeId, true);
      setSaving(true, 'Moving node...');

      try {
        const res = await apiRequest(`${apiBase}/nodes/${encodeURIComponent(nodeId)}/move`, {
          method: 'POST',
          body: { newParentId: newParentId || null, newOrder },
        });
        if (!res.ok) {
          markRowBusy(nodeId, false);
          toast('error', 'Move blocked', res.message);
          return;
        }
        if (newParentId) state.expandedIds.add(newParentId);
        toast('success', 'Node moved');
        if (res.data?.treeData) applyTreePayload(res.data.treeData);
        else await loadTree({ silent: true });
      } finally {
        state.mutating = false;
        setSaving(false);
      }
    }

    async function openNodeModal({ mode, parentId = null, node = null }) {
      const isEdit = mode === 'edit';
      const parentLabel = parentId ? getBreadcrumbPath(parentId) : 'Root level';

      const result = await window.Swal.fire({
        title: isEdit ? 'Edit Node' : parentId ? 'Add Child Node' : 'Add Root Node',
        html: `
          <div class="text-left space-y-3 mt-1">
            ${!isEdit ? `<p class="text-xs text-slate-500">Location: <strong class="text-slate-800">${esc(parentLabel)}</strong></p>` : ''}
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Name <span class="text-rose-500">*</span></label>
              <input id="swal-node-title" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" maxlength="160" placeholder="e.g. Mechanics, Module 1, Core Concepts..." value="${esc(isEdit ? node.title : '')}" />
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-xs font-medium text-slate-700 mb-1">Optional label <span class="text-slate-400">(free text)</span></label>
                <input id="swal-node-label" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" maxlength="50" placeholder="Any tag or blank" value="${esc(isEdit ? node.label : '')}" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700 mb-1">Optional code</label>
                <input id="swal-node-code" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" maxlength="40" placeholder="e.g. SEC-01" value="${esc(isEdit ? node.code : '')}" />
              </div>
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Description <span class="text-slate-400">(optional)</span></label>
              <textarea id="swal-node-desc" rows="2" maxlength="1000" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" placeholder="Brief syllabus notes or scope...">${esc(isEdit ? node.description : '')}</textarea>
            </div>
            ${
              isEdit
                ? `<div class="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[10px] text-slate-500 font-mono space-y-0.5">
                    <div>Stable ID: <span class="text-slate-800">${esc(node.nodeId)}</span></div>
                    ${node.sourceNodeId ? `<div>Template Ref: <span class="text-indigo-700">${esc(node.sourceNodeId)}</span></div>` : ''}
                  </div>`
                : ''
            }
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: isEdit ? 'Save changes' : 'Add node',
        confirmButtonColor: '#0f172a',
        cancelButtonColor: '#64748b',
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        focusConfirm: false,
        didOpen: () => {
          const input = document.getElementById('swal-node-title');
          if (input) input.focus();
        },
        preConfirm: async () => {
          const title = (document.getElementById('swal-node-title').value || '').trim();
          if (!title) {
            window.Swal.showValidationMessage('Node name is required.');
            return false;
          }
          const payload = {
            title,
            label: (document.getElementById('swal-node-label').value || '').trim(),
            code: (document.getElementById('swal-node-code').value || '').trim(),
            description: (document.getElementById('swal-node-desc').value || '').trim(),
          };
          const url = isEdit
            ? `${apiBase}/nodes/${encodeURIComponent(node.id)}`
            : `${apiBase}/nodes`;
          const res = await apiRequest(url, {
            method: isEdit ? 'PATCH' : 'POST',
            body: isEdit ? payload : { ...payload, parentId: parentId || null },
          });
          if (!res.ok) {
            window.Swal.showValidationMessage(res.message);
            return false;
          }
          return res.data;
        },
      });

      if (!result.isConfirmed || !result.value) return;

      if (parentId) state.expandedIds.add(parentId);
      toast('success', isEdit ? 'Node updated' : 'Node added');
      if (result.value.treeData) applyTreePayload(result.value.treeData);
      else await loadTree({ silent: true });
    }

    async function openMoveModal(node) {
      const blocked = getDescendantIds(node.id);
      const optionsList = [
        { id: '', label: 'Root level (top-level)' },
        ...state.nodes
          .filter((n) => !blocked.has(n.id))
          .map((n) => ({ id: n.id, label: getBreadcrumbPath(n.id) })),
      ];

      const currentParent = node.parentId || '';
      const optsHtml = optionsList
        .map(
          (opt) =>
            `<option value="${esc(opt.id)}" ${opt.id === currentParent ? 'selected' : ''}>${esc(opt.label)}</option>`
        )
        .join('');

      const result = await window.Swal.fire({
        title: `Move "${node.title}"`,
        html: `
          <div class="text-left space-y-2 mt-1">
            <p class="text-xs text-slate-500">Select a new parent. Descendants of this node are excluded to prevent circular nesting.</p>
            <select id="swal-move-parent" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">
              ${optsHtml}
            </select>
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Move node',
        confirmButtonColor: '#0f172a',
        cancelButtonColor: '#64748b',
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        preConfirm: async () => {
          const picked = document.getElementById('swal-move-parent').value;
          const newParentId = picked || null;
          if (newParentId === (node.parentId || null)) {
            window.Swal.showValidationMessage('Choose a different parent level.');
            return false;
          }
          const destSiblings = getSiblingsSorted(newParentId);
          const res = await apiRequest(`${apiBase}/nodes/${encodeURIComponent(node.id)}/move`, {
            method: 'POST',
            body: { newParentId, newOrder: destSiblings.length },
          });
          if (!res.ok) {
            window.Swal.showValidationMessage(res.message);
            return false;
          }
          return { newParentId, data: res.data };
        },
      });

      if (!result.isConfirmed || !result.value) return;
      if (result.value.newParentId) state.expandedIds.add(result.value.newParentId);
      toast('success', 'Node moved');
      if (result.value.data?.treeData) applyTreePayload(result.value.data.treeData);
      else await loadTree({ silent: true });
    }

    async function handleDelete(node, triggerBtn) {
      let depsRes;
      await withButtonBusy(triggerBtn, '', async () => {
        depsRes = await apiRequest(
          `${apiBase}/nodes/${encodeURIComponent(node.id)}/dependencies`,
          { method: 'GET' }
        );
      });
      if (!depsRes || !depsRes.ok) {
        toast('error', 'Dependency check failed', depsRes?.message || 'Please try again.');
        return;
      }

      const deps = depsRes.data;
      const warnItems = (deps.warnings || [])
        .map((w) => `<li class="text-xs text-amber-800">${esc(w)}</li>`)
        .join('');

      const result = await window.Swal.fire({
        icon: deps.hasDependencies ? 'warning' : 'question',
        title: `Delete "${node.title}"?`,
        html: `
          <div class="text-left space-y-2.5">
            ${
              deps.warnings && deps.warnings.length
                ? `<ul class="rounded-xl border border-amber-200 bg-amber-50 p-3 list-disc pl-6 space-y-1">${warnItems}</ul>`
                : `<p class="text-xs text-slate-600">This item has no nested children or external references.</p>`
            }
            ${
              isGlobal
                ? `<p class="text-[11px] text-slate-500">Template changes never delete or overwrite organization-customized copies.</p>`
                : `<p class="text-[11px] text-slate-500">This action cannot be undone.</p>`
            }
          </div>
        `,
        showCancelButton: true,
        confirmButtonText:
          deps.descendantCount > 0 ? `Delete node & ${deps.descendantCount} nested` : 'Delete node',
        confirmButtonColor: '#e11d48',
        cancelButtonColor: '#64748b',
        reverseButtons: true,
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        preConfirm: async () => {
          const delRes = await apiRequest(
            `${apiBase}/nodes/${encodeURIComponent(node.id)}?deleteChildren=${deps.descendantCount > 0 ? 'true' : 'false'}`,
            { method: 'DELETE' }
          );
          if (!delRes.ok) {
            window.Swal.showValidationMessage(delRes.message);
            return false;
          }
          return delRes;
        },
      });

      if (!result.isConfirmed || !result.value) return;
      toast('success', result.value.message);
      if (result.value.data?.treeData) applyTreePayload(result.value.data.treeData);
      else await loadTree({ silent: true });
    }

    async function openEditMetaModal() {
      if (!state.syllabus) return;
      const result = await window.Swal.fire({
        title: isGlobal ? 'Edit Template Details' : 'Edit Syllabus Details',
        html: `
          <div class="text-left space-y-3 mt-1">
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Title <span class="text-rose-500">*</span></label>
              <input id="swal-syl-title" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" maxlength="140" value="${esc(state.syllabus.title)}" />
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea id="swal-syl-desc" rows="3" maxlength="1000" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs">${esc(state.syllabus.description || '')}</textarea>
            </div>
            ${
              isGlobal
                ? `<label class="flex items-center gap-2 text-xs text-slate-700">
                    <input id="swal-syl-bump" type="checkbox" class="rounded border-slate-300 text-slate-900" />
                    Increment template version (notifies orgs non-destructively)
                  </label>`
                : ''
            }
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Save details',
        confirmButtonColor: '#0f172a',
        cancelButtonColor: '#64748b',
        showLoaderOnConfirm: true,
        allowOutsideClick: () => !window.Swal.isLoading(),
        preConfirm: async () => {
          const title = (document.getElementById('swal-syl-title').value || '').trim();
          if (title.length < 2) {
            window.Swal.showValidationMessage('Title must be at least 2 characters.');
            return false;
          }
          const bumpEl = document.getElementById('swal-syl-bump');
          const res = await apiRequest(apiBase, {
            method: 'PATCH',
            body: {
              title,
              description: (document.getElementById('swal-syl-desc').value || '').trim(),
              ...(bumpEl && bumpEl.checked ? { bumpVersion: true } : {}),
            },
          });
          if (!res.ok) {
            window.Swal.showValidationMessage(res.message);
            return false;
          }
          return res.data;
        },
      });
      if (!result.isConfirmed || !result.value) return;
      toast('success', 'Syllabus details updated');
      applyTreePayload(result.value);
    }

    if (searchInput) {
      let searchDebounceTimer = null;
      searchInput.oninput = (e) => {
        const val = e.target.value;
        clearTimeout(searchDebounceTimer);
        if (!val.trim()) {
          state.search = '';
          renderTree();
          return;
        }
        searchDebounceTimer = setTimeout(() => {
          state.search = val;
          renderTree();
        }, 150);
      };
    }
    if (addRootBtn) {
      addRootBtn.onclick = () => openNodeModal({ mode: 'create', parentId: null });
    }
    if (expandAllBtn) {
      expandAllBtn.onclick = () => {
        state.nodes.forEach((n) => state.expandedIds.add(n.id));
        renderTree();
      };
    }
    if (collapseAllBtn) {
      collapseAllBtn.onclick = () => {
        state.expandedIds.clear();
        renderTree();
      };
    }
    if (editMetaBtn) {
      editMetaBtn.onclick = openEditMetaModal;
    }

    // Instant paint from SSR / SWR cache; optionally revalidate silently in background!
    if (options.initialTreeData) {
      applyTreePayload(options.initialTreeData);
      if (options.revalidateInBackground) {
        loadTree({ silent: true });
      }
    } else {
      loadTree({ silent: false });
    }

    return {
      reload: loadTree,
      destroy: () => {
        state.destroyed = true;
        setSaving(false);
      },
    };
  }

  window.SyllabusTree = { mount };

  // Auto-mount on standalone editor pages (Super Admin template editor) with SSR hydration!
  const autoRoot = document.getElementById('syllabus-tree-app');
  if (autoRoot && autoRoot.dataset.apiBase) {
    let initialTreeData = null;
    const initEl = document.getElementById('initial-tree-data');
    if (initEl) {
      try {
        initialTreeData = JSON.parse(initEl.textContent || 'null');
      } catch {
        initialTreeData = null;
      }
    }
    mount({ root: autoRoot, initialTreeData });
  }
})();
