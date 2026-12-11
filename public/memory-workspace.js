'use strict';
(() => {
  const token = document.querySelector('meta[name="aster-dashboard-token"]')?.content || '';
  if (!token) return;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nav = document.getElementById('asterNavigation');
  const layout = document.querySelector('.layout');
  if (!nav || !layout || document.getElementById('memoryWorkspace')) return;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'aster-nav-button'; button.textContent = 'Memory';
  button.setAttribute('aria-label', 'Open Memory Workspace');
  nav.appendChild(button);
  const view = document.createElement('section');
  view.id = 'memoryWorkspace'; view.className = 'panel';
  view.hidden = true; view.style.display = 'none';
  view.style.cssText = 'margin:18px auto;max-width:1180px;padding:20px;border:1px solid var(--line,#334155);border-radius:16px;background:var(--panel,#101827);color:var(--text,#e5e7eb)';
  view.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div><h2 style="margin:0">Memory Workspace</h2><p class="muted">Browse and curate Aster's local SQLite knowledge. Explicit owner memory cues appear here as review proposals; nothing is promoted automatically. All changes are owner-only and stay on this device.</p></div>
      <button type="button" class="btn secondary" id="mwBack">Back to dashboard</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:16px 0">
      <label>Scope<select id="mwScope"><option value="misc">General knowledge</option><option value="user">Your global profile</option><option value="server">Server memory</option></select></label>
      <label>Server ID (server scope)<input id="mwGuild" inputmode="numeric" placeholder="Allowlisted Discord server ID"></label>
      <label>Search<input id="mwSearch" placeholder="Search titles, tags and content"></label>
      <label>Records<select id="mwRecordStatus"><option value="active">Active</option><option value="archived">Archived</option></select></label>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <button type="button" class="btn" id="mwRefresh">Browse records</button>
      <button type="button" class="btn secondary" id="mwNew">New record</button>
      <button type="button" class="btn secondary" id="mwReviewRefresh">Review queue</button>
      <button type="button" class="btn secondary" id="mwFindDuplicates">Find possible duplicates</button>
      <button type="button" class="btn secondary" data-mw-scope="misc">General</button>
      <button type="button" class="btn secondary" data-mw-scope="user">Profile</button>
      <button type="button" class="btn secondary" data-mw-scope="server">Server</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:12px">
      <label>Open exact Memory ID<input id="mwExactId" placeholder="Paste a record ID"></label>
      <div style="display:flex;align-items:end"><button type="button" class="btn secondary" id="mwOpenExact">Open exact ID</button></div>
      <label>Selective export IDs (comma separated)<input id="mwExportIds" placeholder="1–100 explicit record IDs"></label>
      <div style="display:flex;align-items:end"><button type="button" class="btn secondary" id="mwExport">Export selected records</button></div>
    </div>
    <pre id="mwExportResult" class="item" hidden style="white-space:pre-wrap;max-height:260px;overflow:auto"></pre>
    <div id="mwDuplicates" class="activity"></div>
    <div id="mwStatus" class="muted" role="status">Choose a scope and browse.</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-top:12px">
      <div><h3>Records</h3><div id="mwRecords" class="activity"><div class="empty">No records loaded.</div></div></div>
      <div><h3>Record details</h3><div id="mwDetail" class="item"><div class="empty">Select a record to inspect it.</div></div></div>
    </div>
    <div id="mwEditor" hidden style="margin-top:18px;padding:14px;border:1px solid var(--line,#334155);border-radius:12px">
      <h3 id="mwEditorTitle">New record</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
        <label>Title<input id="mwTitle" maxlength="180"></label>
        <label>Type<input id="mwType" maxlength="40" value="note"></label>
        <label>Tags (comma separated)<input id="mwTags" placeholder="project, reference"></label>
      </div>
      <label style="display:block;margin-top:10px">Content<textarea id="mwBody" rows="7" style="width:100%;box-sizing:border-box"></textarea></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button type="button" class="btn" id="mwSave">Save record</button>
        <button type="button" class="btn secondary" id="mwQueue">Submit for review</button>
        <button type="button" class="btn secondary" id="mwCancel">Cancel</button>
      </div>
      <div class="muted" id="mwEditStatus"></div>
    </div>
    <div style="margin-top:18px"><h3>Memory review queue</h3><div id="mwQueueList" class="activity"><div class="empty">Review queue not loaded.</div></div></div>`;
  layout.parentNode.insertBefore(view, layout);
  let selected = null;
  let records = [];
  const $ = (id) => document.getElementById(id);
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { ...headers, ...options.headers } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Memory request failed.');
    return data;
  }
  function setStatus(message) { $('mwStatus').textContent = message; }
  function showEditor(record = null) {
    selected = record;
    $('mwEditor').hidden = false;
    $('mwEditorTitle').textContent = record ? 'Edit record · ' + record.id : 'Create Memory record';
    $('mwTitle').value = record?.title || '';
    $('mwType').value = record?.type || 'note';
    $('mwTags').value = (record?.tags || []).join(', ');
    $('mwBody').value = record?.body || '';
    $('mwEditStatus').textContent = record ? 'Revision ' + record.revision + ' · ' + record.confidence + ' · ' + record.source : 'New records are attributed to the owner workspace.';
  }
  function renderRecords() {
    $('mwRecords').innerHTML = records.length ? records.map((r) => `
      <div class="item" style="margin:0 0 8px;border:1px solid var(--line,#334155);border-radius:10px;padding:12px">
        <button type="button" data-mw-record="${esc(r.id)}" style="display:block;width:100%;text-align:left;background:transparent;color:inherit;border:0;padding:0">
          <strong>${esc(r.title)}</strong><div class="muted">${esc(r.type)} · ${esc(r.status)} · r${esc(r.revision)}</div>
          <div class="muted">${esc(r.excerpt || r.tags?.join(', ') || 'No preview')}</div>
        </button>
        ${r.status === 'archived' ? '<button type="button" class="btn secondary" data-mw-restore="' + esc(r.id) + '">Restore</button>' : ''}
      </div>`).join('') : '<div class="empty">No records in this scope.</div>';
  }
  async function browse() {
    try {
      const scope = $('mwScope').value, guildId = $('mwGuild').value.trim();
      const params = new URLSearchParams({ scope, status: $('mwRecordStatus').value, q: $('mwSearch').value.trim(), limit: '100' });
      if (scope === 'server') params.set('guildId', guildId);
      const result = await api('/api/memory/records?' + params);
      records = result.records || []; renderRecords();
      setStatus(result.total + ' record(s) · ' + scope + ' scope' + (guildId ? ' · ' + guildId : '') + (result.hasMore ? ' · showing first page' : ''));
    } catch (error) { setStatus(error.message); }
  }
  async function inspect(id) {
    try {
      const { record } = await api('/api/memory/records/' + encodeURIComponent(id));
      selected = record;
      $('mwDetail').innerHTML = `
        <h3>${esc(record.title)}</h3><div class="muted">${esc(record.id)} · ${esc(record.scope)} · ${esc(record.type)}</div>
        <p>${esc(record.body)}</p><div class="muted">Source: ${esc(record.source)} · Confidence: ${esc(record.confidence)} · Revision: ${esc(record.revision)} · Updated: ${esc(record.updatedAt)}</div>
        <div class="muted">Tags: ${esc((record.tags || []).join(', ') || 'None')}</div>
        <h4>Relationships</h4><div>${(record.related || []).map((x) => esc(x.title) + ' · ' + esc(x.id)).join('<br>') || 'No linked records'}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input id="mwLinkIds" placeholder="Related record IDs, comma separated" style="flex:1;min-width:180px"><button type="button" class="btn secondary" id="mwLinkSave">Link records</button></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button type="button" class="btn" id="mwEdit">Edit</button>
          <button type="button" class="btn secondary" id="mwCopy">Copy record</button>
          <button type="button" class="btn secondary" id="mwHistory">Revision history</button>
          <button type="button" class="btn secondary" id="mwArchive">Archive</button>
        </div><div id="mwHistoryView" class="muted"></div>`;
      $('mwEdit').onclick = () => showEditor(record);
      $('mwHistory').onclick = async () => {
        try {
          const h = await api('/api/memory/records/' + encodeURIComponent(id) + '/history');
          $('mwHistoryView').innerHTML = h.history.length ? h.history.map(x => '<div class="server"><span>Revision '+esc(x.revision)+' · '+esc(x.updatedAt)+' · '+esc(x.title)+'</span><button type="button" class="btn secondary" data-mw-compare="'+esc(x.revision)+'">Compare with current</button></div>').join('') : 'No previous revisions.';
        } catch (e) { $('mwHistoryView').textContent = e.message; }
      };
      $('mwHistoryView').onclick = async (event) => {
        const target = event.target.closest('[data-mw-compare]'); if (!target) return;
        try {
          const result = await api('/api/memory/records/' + encodeURIComponent(id) + '/compare?revision=' + encodeURIComponent(target.dataset.mwCompare));
          const changes = result.comparison.changes || [];
          $('mwHistoryView').innerHTML = changes.length ? '<h4>Revision '+esc(result.comparison.fromRevision)+' → '+esc(result.comparison.toRevision)+'</h4>'+changes.map(change => '<div class="item"><strong>'+esc(change.field)+'</strong><p><span class="muted">Before:</span> '+esc(JSON.stringify(change.before))+'</p><p><span class="muted">After:</span> '+esc(JSON.stringify(change.after))+'</p></div>').join('') : '<div class="empty">No differences found.</div>';
        } catch (e) { $('mwHistoryView').textContent = e.message; }
      };
      $('mwCopy').onclick = async () => {
        const title = window.prompt('Title for the new copy:', 'Copy of ' + record.title);
        if (title === null) return;
        try {
          const result = await api('/api/memory/records/' + encodeURIComponent(id) + '/copy', { method: 'POST', body: JSON.stringify({ title }) });
          setStatus('Created a separate copy from '+result.copiedFrom+'.'); await browse(); await inspect(result.record.id);
        } catch (e) { setStatus(e.message); }
      };
      $('mwLinkSave').onclick = async () => {
        const relatedIds = $('mwLinkIds').value.split(',').map(x => x.trim()).filter(Boolean);
        if (!relatedIds.length) return;
        try { await api('/api/memory/records/' + encodeURIComponent(id) + '/links', { method: 'POST', body: JSON.stringify({ relatedIds }) }); await inspect(id); setStatus('Memory relationships updated.'); }
        catch (e) { setStatus(e.message); }
      };
      $('mwArchive').onclick = async () => {
        if (!confirm('Archive this Memory record? It can be restored later.')) return;
        try { await api('/api/memory/records/' + encodeURIComponent(id) + '/archive', { method: 'POST', body: '{}' }); $('mwDetail').innerHTML = '<div class="empty">Record archived.</div>'; await browse(); }
        catch (e) { setStatus(e.message); }
      };
    } catch (error) { $('mwDetail').textContent = error.message; }
  }
  async function findDuplicates() {
    try {
      const params = new URLSearchParams({ scope: $('mwScope').value });
      if ($('mwScope').value === 'server') params.set('guildId', $('mwGuild').value.trim());
      const result = await api('/api/memory/duplicates?' + params);
      const items = result.candidates || [];
      $('mwDuplicates').innerHTML = items.length ? '<h3>Possible duplicates and conflicts</h3>' + items.map((item) => `
        <div class="item" style="margin-bottom:8px"><strong>${esc(item.title)}</strong><div class="muted">${esc(item.kind)} · ${esc(item.explanation)}</div>
        <div class="muted">Keep: ${esc(item.targetId)} · Candidate to archive after merge: ${esc(item.sourceId)}</div>
        <button type="button" class="btn secondary" data-mw-merge data-source="${esc(item.sourceId)}" data-target="${esc(item.targetId)}">Queue merge for review</button></div>`).join('') : '<div class="empty">No same-title duplicates found in this scope.</div>';
    } catch (error) { $('mwDuplicates').textContent = error.message; }
  }
  async function refreshQueue() {
    try {
      const result = await api('/api/memory/review');
      const pending = (result.proposals || []).filter((p) => p.status === 'pending');
      $('mwQueueList').innerHTML = pending.length ? pending.map((p) => `
        <div class="item" style="margin-bottom:8px"><strong>${esc(p.action)}</strong> · ${esc(p.payload?.title || p.recordId || 'new record')}${p.payload?.targetId ? ' → ' + esc(p.payload.targetId) : ''}<div>${esc(String(p.payload?.body || '').replace(/\s+/g, ' ').slice(0, 240))}</div><div class="muted">${esc(p.createdAt)}${p.payload?.source ? ' · ' + esc(p.payload.source) : ''}</div>
        <button type="button" class="btn" data-mw-review="approve" data-mw-id="${esc(p.id)}">Approve</button>
        <button type="button" class="btn secondary" data-mw-review="reject" data-mw-id="${esc(p.id)}">Reject</button></div>`).join('') : '<div class="empty">No pending Memory proposals.</div>';
    } catch (error) { $('mwQueueList').textContent = error.message; }
  }
  async function save(asProposal = false) {
    const payload = { title: $('mwTitle').value.trim(), type: $('mwType').value.trim() || 'note', tags: $('mwTags').value.split(',').map(x => x.trim()).filter(Boolean), body: $('mwBody').value };
    if (!payload.title || !payload.body.trim()) { $('mwEditStatus').textContent = 'Title and content are required.'; return; }
    try {
      if (asProposal) {
        const action = selected ? 'update' : 'create';
        const proposalPayload = selected ? payload : { ...payload, scope: $('mwScope').value, guildId: $('mwGuild').value.trim() || undefined };
        await api('/api/memory/proposals', { method: 'POST', body: JSON.stringify({ action, recordId: selected?.id, payload: proposalPayload }) });
        $('mwEditStatus').textContent = 'Submitted to the Memory review queue.';
        await refreshQueue();
      } else if (selected) {
        await api('/api/memory/records/' + encodeURIComponent(selected.id), { method: 'PATCH', body: JSON.stringify(payload) });
        $('mwEditStatus').textContent = 'Record saved.';
        await inspect(selected.id); await browse();
      } else {
        await api('/api/memory/records', { method: 'POST', body: JSON.stringify({ ...payload, scope: $('mwScope').value, guildId: $('mwGuild').value.trim() || undefined }) });
        $('mwEditStatus').textContent = 'Record created.';
        $('mwEditor').hidden = true; await browse();
      }
    } catch (error) { $('mwEditStatus').textContent = error.message; }
  }
  button.addEventListener('click', () => { layout.hidden = true; layout.style.display = 'none'; view.hidden = false; view.style.display = 'block'; button.setAttribute('aria-pressed', 'true'); browse(); refreshQueue(); });
  function showMemory() { layout.hidden = true; layout.style.display = 'none'; view.hidden = false; view.style.display = 'block'; button.setAttribute('aria-pressed', 'true'); browse(); refreshQueue(); }
  function showDashboard() { view.hidden = true; view.style.display = 'none'; layout.hidden = false; layout.style.display = ''; button.setAttribute('aria-pressed', 'false'); }
  button.addEventListener('click', showMemory);
  $('mwBack').addEventListener('click', () => { showDashboard(); history.replaceState(null, '', location.pathname + location.search); });
  if (location.hash === '#memory') showMemory();
  window.addEventListener('hashchange', () => { if (location.hash === '#memory') showMemory(); else showDashboard(); });
  $('mwRefresh').addEventListener('click', browse);
  $('mwNew').addEventListener('click', () => showEditor(null));
  $('mwCancel').addEventListener('click', () => { $('mwEditor').hidden = true; });
  $('mwSave').addEventListener('click', () => save(false));
  $('mwQueue').addEventListener('click', () => save(true));
  $('mwReviewRefresh').addEventListener('click', refreshQueue);
  $('mwFindDuplicates').addEventListener('click', findDuplicates);
  $('mwDuplicates').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-mw-merge]'); if (!target) return;
    try {
      await api('/api/memory/proposals', { method: 'POST', body: JSON.stringify({ action: 'merge', recordId: target.dataset.source, payload: { targetId: target.dataset.target } }) });
      target.disabled = true; target.textContent = 'Queued for review'; await refreshQueue();
    } catch (error) { setStatus(error.message); }
  });
  $('mwRecords').addEventListener('click', (event) => { const target = event.target.closest('[data-mw-record]'); if (target) inspect(target.dataset.mwRecord); });
  $('mwRecords').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-mw-restore]'); if (!target) return;
    try { await api('/api/memory/records/' + encodeURIComponent(target.dataset.mwRestore) + '/restore', { method: 'POST', body: '{}' }); setStatus('Record restored.'); await browse(); }
    catch (error) { setStatus(error.message); }
  });
  $('mwQueueList').addEventListener('click', async (event) => {
    const target = event.target.closest('[data-mw-review]'); if (!target) return;
    try { await api('/api/memory/review/' + encodeURIComponent(target.dataset.mwId), { method: 'POST', body: JSON.stringify({ decision: target.dataset.mwReview }) }); await refreshQueue(); await browse(); }
    catch (error) { setStatus(error.message); }
  });
  $('mwOpenExact').addEventListener('click', () => {
    const id = $('mwExactId').value.trim();
    if (!id) return setStatus('Enter a Memory record ID.');
    inspect(id);
  });
  $('mwExport').addEventListener('click', async () => {
    const ids = [...new Set($('mwExportIds').value.split(',').map(x => x.trim()).filter(Boolean))];
    if (!ids.length || ids.length > 100) return setStatus('Enter 1–100 explicit Memory record IDs.');
    try {
      const result = await api('/api/memory/records/export', { method: 'POST', body: JSON.stringify({ ids }) });
      $('mwExportResult').hidden = false;
      $('mwExportResult').textContent = JSON.stringify(result, null, 2);
      setStatus('Export prepared for '+result.count+' selected record(s). Nothing was deleted or moved.');
    } catch (error) { setStatus(error.message); }
  });
  view.addEventListener('click', (event) => {
    const shortcut = event.target.closest('[data-mw-scope]');
    if (!shortcut) return;
    $('mwScope').value = shortcut.dataset.mwScope;
    browse();
  });
    $('mwRecordStatus').addEventListener('change', browse);
})();
