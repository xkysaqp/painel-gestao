const COLOR_GRAD = {
  gold: 'gold-grad', emerald: 'emerald-grad', blue: 'blue-grad',
  purple: 'purple-grad', rose: 'rose-grad', slate: 'slate-grad'
};

let state = { stock: [], people: [], debts: [], activity: [], settings: {} };
let currentPage = 'dashboard';
let editingStockId = null;
let editingPersonId = null;
let useStockId = null;
let useMode = 'use';
let entryDebtId = null;
let entryType = 'debt';
let syncTimer = null;
let isSaving = false;

const PAGE_TITLES = {
  dashboard: ['Dashboard', 'Visão geral do painel'],
  stock: ['Estoque de Gifts', 'Gerencie quantidades em tempo real'],
  people: ['Pessoas', 'Contatos e clientes'],
  debts: ['Dívidas', 'Valores em aberto e pagamentos'],
  history: ['Histórico', 'Todas as movimentações'],
  settings: ['Configurações', 'Backup e preferências']
};

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Erro na requisição');
  return data;
}

function setSyncStatus(status, text) {
  const el = document.getElementById('sync-status');
  el.className = 'text-[10px] sync-badge ' + status;
  el.textContent = text;
}

async function loadData(silent = false) {
  if (!silent) setSyncStatus('syncing', 'Sincronizando...');
  try {
    const data = await api('/data');
    state = data;
    if (!silent) setSyncStatus('synced', 'Sincronizado às ' + new Date().toLocaleTimeString('pt-BR'));
    renderAll();
    document.getElementById('loading').classList.add('hidden');
  } catch (e) {
    setSyncStatus('error', 'Erro ao conectar');
    if (!silent) toast('Erro ao carregar dados', 'error');
  }
}

function startSync() {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    if (!isSaving) loadData(true);
  }, 4000);
}

function fmt(n) {
  return (n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(iso) {
  return new Date(iso).toLocaleDateString('pt-BR');
}

function fmtRel(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return Math.floor(diff / 60) + 'min';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h';
  return fmtDate(iso);
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function initials(name) {
  return name.split(' ').map(s => s[0]).slice(0, 2).join('').toUpperCase();
}

function debtorBalance(d) {
  return d.entries.reduce((s, e) => s + (e.type === 'debt' ? e.value : -e.value), 0);
}

function debtorPaid(d) {
  return d.entries.filter(e => e.type === 'payment').reduce((s, e) => s + e.value, 0);
}

function debtorTotal(d) {
  return d.entries.filter(e => e.type === 'debt').reduce((s, e) => s + e.value, 0);
}

function toast(msg, type = 'success') {
  const colors = { success: 'emerald', error: 'rose', info: 'blue', warning: 'yellow' };
  const icons = { success: 'fa-check', error: 'fa-times', info: 'fa-info', warning: 'fa-exclamation' };
  const id = Date.now();
  const html = `<div id="t${id}" class="toast glass-strong rounded-xl p-3 flex items-center gap-3 border border-${colors[type]}-500/30 pointer-events-auto">
    <div class="w-8 h-8 ${COLOR_GRAD[colors[type]] || 'slate-grad'} rounded-lg flex items-center justify-center text-white shrink-0"><i class="fas ${icons[type]} text-xs"></i></div>
    <p class="text-sm text-white flex-1">${escapeHtml(msg)}</p></div>`;
  document.getElementById('toast-container').insertAdjacentHTML('beforeend', html);
  setTimeout(() => {
    const el = document.getElementById('t' + id);
    if (el) { el.classList.add('toast-out'); setTimeout(() => el.remove(), 300); }
  }, 3500);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  document.getElementById(id).classList.add('flex');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  document.getElementById(id).classList.remove('flex');
}

function confirmDialog(title, text, cb) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-text').textContent = text;
  document.getElementById('confirm-yes').onclick = () => { closeModal('modal-confirm'); cb(); };
  openModal('modal-confirm');
}

function navigate(page) {
  currentPage = page;
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  const target = document.getElementById('page-' + page);
  if (target) { target.classList.remove('hidden'); target.classList.add('fade-in'); }
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('nav-' + page)?.classList.add('active');
  const [t, st] = PAGE_TITLES[page] || ['', ''];
  document.getElementById('page-title').textContent = t;
  document.getElementById('page-subtitle').textContent = st;
  if (window.innerWidth < 768) toggleSidebar(true);
  renderAll();
}

function toggleSidebar(forceClose) {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebar-overlay');
  if (forceClose) { sb.classList.remove('open'); ov.classList.add('hidden'); return; }
  sb.classList.toggle('open');
  ov.classList.toggle('hidden');
}

function contextAdd() {
  if (currentPage === 'people') openPersonModal();
  else if (currentPage === 'debts') openDebtModal();
  else openStockModal();
}

// ===== ESTOQUE =====
function openStockModal(id = null) {
  editingStockId = id;
  document.getElementById('modal-stock-title').textContent = id ? 'Editar Item' : 'Novo Item';
  if (id) {
    const item = state.stock.find(s => s.id === id);
    document.getElementById('stock-name').value = item.name;
    document.getElementById('stock-qty').value = item.quantity;
    document.getElementById('stock-min').value = item.minAlert || 0;
    document.getElementById('stock-category').value = item.category || '';
  } else {
    ['stock-name', 'stock-qty', 'stock-min', 'stock-category'].forEach(i => document.getElementById(i).value = '');
    document.getElementById('stock-qty').value = '0';
    document.getElementById('stock-min').value = '2';
  }
  openModal('modal-stock');
}

async function saveStock() {
  const name = document.getElementById('stock-name').value.trim();
  const quantity = parseInt(document.getElementById('stock-qty').value, 10) || 0;
  const minAlert = parseInt(document.getElementById('stock-min').value, 10) || 0;
  const category = document.getElementById('stock-category').value.trim();
  if (!name) { toast('Informe o nome', 'warning'); return; }

  isSaving = true;
  try {
    if (editingStockId) {
      await api('/stock/' + editingStockId, {
        method: 'PATCH',
        body: JSON.stringify({ name, quantity, category, minAlert })
      });
      toast('Item atualizado', 'success');
    } else {
      await api('/stock', {
        method: 'POST',
        body: JSON.stringify({ name, quantity, category, minAlert })
      });
      toast('Item adicionado', 'success');
    }
    closeModal('modal-stock');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

function openUseModal(id) {
  useStockId = id;
  useMode = 'use';
  const item = state.stock.find(s => s.id === id);
  document.getElementById('use-item-name').textContent = item.name;
  document.getElementById('use-current-qty').textContent = item.quantity;
  document.getElementById('use-amount').value = '1';
  setUseMode('use');
  openModal('modal-use');
}

function setUseMode(mode) {
  useMode = mode;
  const useBtn = document.getElementById('btn-use-mode');
  const addBtn = document.getElementById('btn-add-mode');
  const confirmBtn = document.getElementById('btn-confirm-use');
  if (mode === 'use') {
    useBtn.className = 'flex-1 py-2 rounded-xl text-sm font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30';
    addBtn.className = 'flex-1 py-2 rounded-xl text-sm font-bold bg-white/5 text-gray-400';
    confirmBtn.className = 'flex-1 blue-grad text-white py-3 rounded-xl font-black';
    confirmBtn.textContent = 'Usar';
  } else {
    addBtn.className = 'flex-1 py-2 rounded-xl text-sm font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
    useBtn.className = 'flex-1 py-2 rounded-xl text-sm font-bold bg-white/5 text-gray-400';
    confirmBtn.className = 'flex-1 emerald-grad text-white py-3 rounded-xl font-black';
    confirmBtn.textContent = 'Adicionar';
  }
}

async function confirmUseStock() {
  const amount = parseInt(document.getElementById('use-amount').value, 10);
  if (!amount || amount <= 0) { toast('Quantidade inválida', 'warning'); return; }

  const item = state.stock.find(s => s.id === useStockId);
  if (useMode === 'use' && item.quantity < amount) {
    toast('Estoque insuficiente', 'error');
    return;
  }

  isSaving = true;
  try {
    await api('/stock/' + useStockId, {
      method: 'PATCH',
      body: JSON.stringify({ delta: useMode === 'use' ? -amount : amount })
    });
    toast(useMode === 'use' ? `Usou ${amount} unidade(s)` : `Adicionou ${amount} unidade(s)`, 'success');
    closeModal('modal-use');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

async function deleteStock(id) {
  confirmDialog('Excluir item?', 'Esta ação não pode ser desfeita.', async () => {
    isSaving = true;
    try {
      await api('/stock/' + id, { method: 'DELETE' });
      toast('Item removido', 'info');
      await loadData(true);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      isSaving = false;
    }
  });
}

// ===== PESSOAS =====
function openPersonModal(id = null) {
  editingPersonId = id;
  document.getElementById('modal-person-title').textContent = id ? 'Editar Pessoa' : 'Nova Pessoa';
  if (id) {
    const p = state.people.find(x => x.id === id);
    document.getElementById('person-name').value = p.name;
    document.getElementById('person-phone').value = p.phone || '';
    document.getElementById('person-color').value = p.color || 'emerald';
    document.getElementById('person-notes').value = p.notes || '';
  } else {
    ['person-name', 'person-phone', 'person-notes'].forEach(i => document.getElementById(i).value = '');
    document.getElementById('person-color').value = 'emerald';
  }
  openModal('modal-person');
}

async function savePerson() {
  const name = document.getElementById('person-name').value.trim();
  const phone = document.getElementById('person-phone').value.trim();
  const color = document.getElementById('person-color').value;
  const notes = document.getElementById('person-notes').value.trim();
  if (!name) { toast('Informe o nome', 'warning'); return; }

  isSaving = true;
  try {
    if (editingPersonId) {
      await api('/people/' + editingPersonId, {
        method: 'PATCH',
        body: JSON.stringify({ name, phone, color, notes })
      });
      toast('Pessoa atualizada', 'success');
    } else {
      await api('/people', {
        method: 'POST',
        body: JSON.stringify({ name, phone, color, notes })
      });
      toast('Pessoa cadastrada', 'success');
    }
    closeModal('modal-person');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

async function deletePerson(id) {
  confirmDialog('Remover pessoa?', 'Dívidas vinculadas também serão removidas.', async () => {
    isSaving = true;
    try {
      await api('/people/' + id, { method: 'DELETE' });
      toast('Pessoa removida', 'info');
      await loadData(true);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      isSaving = false;
    }
  });
}

function whatsappPerson(phone, name) {
  if (!phone) { toast('Sem WhatsApp cadastrado', 'warning'); return; }
  const p = phone.startsWith('55') ? phone : '55' + phone;
  window.open(`https://wa.me/${p}?text=${encodeURIComponent('Olá ' + name + '!')}`, '_blank');
}

// ===== DÍVIDAS =====
function openDebtModal() {
  const sel = document.getElementById('debt-person');
  sel.innerHTML = '<option value="">— Digitar nome manual —</option>' +
    state.people.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
  sel.onchange = () => {
    const p = state.people.find(x => x.id === sel.value);
    if (p) document.getElementById('debt-name').value = p.name;
  };
  ['debt-name', 'debt-value', 'debt-desc'].forEach(i => document.getElementById(i).value = '');
  openModal('modal-debt');
}

async function saveDebt() {
  const personId = document.getElementById('debt-person').value || null;
  const name = document.getElementById('debt-name').value.trim();
  const value = parseFloat(document.getElementById('debt-value').value);
  const desc = document.getElementById('debt-desc').value.trim();
  if (!name) { toast('Informe o nome', 'warning'); return; }
  if (isNaN(value) || value <= 0) { toast('Valor inválido', 'warning'); return; }

  isSaving = true;
  try {
    await api('/debts', {
      method: 'POST',
      body: JSON.stringify({ personId, name, value, desc })
    });
    toast('Dívida registrada', 'success');
    closeModal('modal-debt');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

function openEntryModal(debtId, type) {
  entryDebtId = debtId;
  entryType = type;
  document.getElementById('modal-entry-title').textContent = type === 'debt' ? 'Nova Dívida' : 'Registrar Pagamento';
  document.getElementById('entry-value').value = '';
  document.getElementById('entry-desc').value = '';
  const btn = document.getElementById('entry-save-btn');
  btn.className = 'flex-1 ' + (type === 'debt' ? 'rose-grad' : 'emerald-grad') + ' text-white py-3 rounded-xl font-black';
  btn.textContent = type === 'debt' ? 'Adicionar' : 'Confirmar';
  openModal('modal-entry');
}

async function saveEntry() {
  const value = parseFloat(document.getElementById('entry-value').value);
  const desc = document.getElementById('entry-desc').value.trim();
  if (isNaN(value) || value <= 0) { toast('Valor inválido', 'warning'); return; }

  isSaving = true;
  try {
    await api('/debts/' + entryDebtId + '/entry', {
      method: 'POST',
      body: JSON.stringify({ type: entryType, value, desc })
    });
    toast(entryType === 'debt' ? 'Dívida adicionada' : 'Pagamento registrado', 'success');
    closeModal('modal-entry');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

async function deleteDebt(id) {
  confirmDialog('Remover dívida?', 'Todo o histórico será apagado.', async () => {
    isSaving = true;
    try {
      await api('/debts/' + id, { method: 'DELETE' });
      toast('Dívida removida', 'info');
      await loadData(true);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      isSaving = false;
    }
  });
}

async function deleteEntry(debtId, entryId) {
  isSaving = true;
  try {
    await api('/debts/' + debtId + '/entry/' + entryId, { method: 'DELETE' });
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

// ===== CONFIG =====
async function saveSettings() {
  isSaving = true;
  try {
    await api('/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        panelName: document.getElementById('setting-name').value.trim() || 'Painel Gestão',
        defaultDDD: document.getElementById('setting-ddd').value.trim() || '11'
      })
    });
    toast('Configurações salvas', 'success');
    await loadData(true);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    isSaving = false;
  }
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'backup-painel-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  toast('Backup baixado', 'success');
}

function importBackup(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = async e => {
    try {
      const data = JSON.parse(e.target.result);
      confirmDialog('Importar backup?', 'Os dados atuais serão substituídos.', async () => {
        isSaving = true;
        try {
          await api('/data', { method: 'PUT', body: JSON.stringify(data) });
          toast('Backup restaurado', 'success');
          await loadData(true);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          isSaving = false;
        }
      });
    } catch {
      toast('Arquivo inválido', 'error');
    }
  };
  r.readAsText(f);
  ev.target.value = '';
}

function confirmReset() {
  confirmDialog('Resetar tudo?', 'TODOS os dados serão apagados. Irreversível.', async () => {
    isSaving = true;
    try {
      await api('/reset', { method: 'POST' });
      toast('Dados resetados', 'info');
      await loadData(true);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      isSaving = false;
    }
  });
}

// ===== RENDER =====
function renderAll() {
  renderBadges();
  if (currentPage === 'dashboard') renderDashboard();
  if (currentPage === 'stock') renderStock();
  if (currentPage === 'people') renderPeople();
  if (currentPage === 'debts') renderDebts();
  if (currentPage === 'history') renderHistory();
  if (currentPage === 'settings') renderSettings();
}

function renderBadges() {
  document.getElementById('badge-stock').textContent = state.stock.length;
  document.getElementById('badge-people').textContent = state.people.length;
  document.getElementById('badge-debts').textContent = state.debts.filter(d => debtorBalance(d) > 0).length;
  document.getElementById('panel-name').textContent = state.settings?.panelName || 'Painel Gestão';
}

function renderDashboard() {
  const totalQty = state.stock.reduce((s, i) => s + i.quantity, 0);
  const totalDebt = state.debts.reduce((s, d) => s + Math.max(0, debtorBalance(d)), 0);

  document.getElementById('stat-stock-items').textContent = state.stock.length;
  document.getElementById('stat-stock-qty').textContent = totalQty;
  document.getElementById('stat-people').textContent = state.people.length;
  document.getElementById('stat-debts').textContent = 'R$ ' + fmt(totalDebt);

  const feed = document.getElementById('activity-feed');
  if (!state.activity?.length) {
    feed.innerHTML = '<p class="text-gray-600 text-sm text-center py-8">Nenhuma atividade ainda</p>';
  } else {
    feed.innerHTML = state.activity.slice(0, 15).map(a => `
      <div class="flex items-center gap-3 p-3 rounded-xl hover:bg-white/[0.02]">
        <div class="w-9 h-9 ${COLOR_GRAD[a.color] || 'slate-grad'} rounded-lg flex items-center justify-center text-white shrink-0"><i class="fas ${a.icon} text-xs"></i></div>
        <div class="flex-1 min-w-0"><p class="text-sm text-white truncate">${escapeHtml(a.description)}</p><p class="text-xs text-gray-500">${fmtRel(a.date)}</p></div>
      </div>`).join('');
  }

  const low = state.stock.filter(s => s.minAlert > 0 && s.quantity <= s.minAlert);
  const lowEl = document.getElementById('low-stock');
  if (!low.length) {
    lowEl.innerHTML = '<p class="text-gray-600 text-sm text-center py-4">Estoque OK</p>';
  } else {
    lowEl.innerHTML = low.map(s => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-rose-500/5 border border-rose-500/20">
        <div><p class="text-sm font-bold text-white">${escapeHtml(s.name)}</p><p class="text-xs text-rose-400">${s.quantity} restantes</p></div>
        <button onclick="openUseModal('${s.id}')" class="text-xs bg-blue-500/10 text-blue-400 px-3 py-1.5 rounded-lg font-bold">Usar</button>
      </div>`).join('');
  }
}

function renderStock() {
  const search = (document.getElementById('stock-search')?.value || '').toLowerCase();
  let items = state.stock.filter(s =>
    s.name.toLowerCase().includes(search) || (s.category || '').toLowerCase().includes(search)
  );
  items.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));

  const list = document.getElementById('stock-list');
  if (!items.length) {
    list.innerHTML = `<div class="col-span-full glass rounded-2xl p-16 text-center">
      <i class="fas fa-gift text-5xl text-gray-700 mb-4"></i>
      <p class="text-gray-500 mb-4">Nenhum item no estoque</p>
      <button onclick="openStockModal()" class="gold-grad text-black font-bold px-5 py-2.5 rounded-xl"><i class="fas fa-plus"></i> Adicionar</button></div>`;
    return;
  }

  list.innerHTML = items.map(s => {
    const low = s.minAlert > 0 && s.quantity <= s.minAlert;
    return `
    <div class="glass rounded-2xl p-5 ring-glow ${low ? 'stock-low border border-rose-500/30' : ''}">
      <div class="flex items-start justify-between mb-4">
        <div class="flex-1 min-w-0">
          <h3 class="font-black text-white truncate">${escapeHtml(s.name)}</h3>
          ${s.category ? `<span class="text-xs text-gray-500">${escapeHtml(s.category)}</span>` : ''}
        </div>
        ${low ? '<span class="badge bg-rose-500/10 text-rose-400"><i class="fas fa-exclamation"></i> baixo</span>' : ''}
      </div>
      <div class="text-center mb-5">
        <p class="text-[10px] font-black text-gray-500 tracking-widest mb-1">QUANTIDADE</p>
        <p class="text-4xl font-black ${s.quantity === 0 ? 'text-rose-400' : 'text-yellow-400'} mono">${s.quantity}</p>
      </div>
      <div class="flex gap-2">
        <button onclick="openUseModal('${s.id}')" class="flex-1 blue-grad text-white text-xs font-bold py-2.5 rounded-xl btn-modern"><i class="fas fa-minus"></i> Usar</button>
        <button onclick="openStockModal('${s.id}')" class="w-10 h-10 bg-white/5 text-gray-400 hover:text-yellow-400 rounded-xl btn-modern"><i class="fas fa-edit text-xs"></i></button>
        <button onclick="deleteStock('${s.id}')" class="w-10 h-10 bg-white/5 text-gray-400 hover:text-rose-400 rounded-xl btn-modern"><i class="fas fa-trash text-xs"></i></button>
      </div>
    </div>`;
  }).join('');
}

function renderPeople() {
  const search = (document.getElementById('people-search')?.value || '').toLowerCase();
  let people = state.people.filter(p =>
    p.name.toLowerCase().includes(search) || (p.phone || '').includes(search)
  );

  const list = document.getElementById('people-list');
  if (!people.length) {
    list.innerHTML = `<div class="col-span-full glass rounded-2xl p-16 text-center">
      <i class="fas fa-users text-5xl text-gray-700 mb-4"></i>
      <p class="text-gray-500 mb-4">Nenhuma pessoa cadastrada</p>
      <button onclick="openPersonModal()" class="purple-grad text-white font-bold px-5 py-2.5 rounded-xl">Cadastrar</button></div>`;
    return;
  }

  list.innerHTML = people.map(p => `
    <div class="glass rounded-2xl p-5 ring-glow">
      <div class="flex items-center gap-4 mb-4">
        <div class="w-12 h-12 ${COLOR_GRAD[p.color] || 'emerald-grad'} rounded-xl flex items-center justify-center text-white font-black">${initials(p.name)}</div>
        <div class="flex-1 min-w-0">
          <h3 class="font-black text-white truncate">${escapeHtml(p.name)}</h3>
          ${p.phone ? `<p class="text-xs text-gray-500 mono"><i class="fab fa-whatsapp"></i> ${escapeHtml(p.phone)}</p>` : ''}
        </div>
      </div>
      ${p.notes ? `<p class="text-xs text-gray-400 mb-4 line-clamp-2">${escapeHtml(p.notes)}</p>` : ''}
      <div class="flex gap-2">
        ${p.phone ? `<button onclick="whatsappPerson('${p.phone}','${escapeHtml(p.name).replace(/'/g, "\\'")}')" class="flex-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-bold py-2 rounded-xl"><i class="fab fa-whatsapp"></i> WhatsApp</button>` : ''}
        <button onclick="openPersonModal('${p.id}')" class="w-10 h-10 bg-white/5 text-gray-400 hover:text-white rounded-xl"><i class="fas fa-edit text-xs"></i></button>
        <button onclick="deletePerson('${p.id}')" class="w-10 h-10 bg-white/5 text-gray-400 hover:text-rose-400 rounded-xl"><i class="fas fa-trash text-xs"></i></button>
      </div>
    </div>`).join('');
}

function renderDebts() {
  const totalOpen = state.debts.reduce((s, d) => s + Math.max(0, debtorBalance(d)), 0);
  const totalPaid = state.debts.reduce((s, d) => s + debtorPaid(d), 0);
  document.getElementById('debt-total').textContent = 'R$ ' + fmt(totalOpen);
  document.getElementById('debt-paid').textContent = 'R$ ' + fmt(totalPaid);
  document.getElementById('debt-count').textContent = state.debts.length;

  const list = document.getElementById('debts-list');
  if (!state.debts.length) {
    list.innerHTML = `<div class="glass rounded-2xl p-16 text-center">
      <p class="text-gray-500 mb-4">Nenhuma dívida registrada</p>
      <button onclick="openDebtModal()" class="emerald-grad text-white font-bold px-5 py-2.5 rounded-xl">Cadastrar</button></div>`;
    return;
  }

  const sorted = [...state.debts].sort((a, b) => debtorBalance(b) - debtorBalance(a));
  list.innerHTML = sorted.map(d => {
    const balance = debtorBalance(d);
    const paid = debtorPaid(d);
    const total = debtorTotal(d);
    const progress = total > 0 ? (paid / total) * 100 : 0;
    const entries = [...d.entries].sort((a, b) => new Date(b.date) - new Date(a.date));
    return `
    <details class="glass rounded-2xl ring-glow overflow-hidden">
      <summary class="p-5 flex items-center gap-4 hover:bg-white/[0.02]">
        <div class="w-12 h-12 ${COLOR_GRAD[d.color] || 'emerald-grad'} rounded-xl flex items-center justify-center text-white font-black">${initials(d.name)}</div>
        <div class="flex-1 min-w-0">
          <h3 class="font-black text-white">${escapeHtml(d.name)}</h3>
          ${total > 0 ? `<div class="mt-1 h-1 bg-white/5 rounded-full max-w-xs"><div class="h-full emerald-grad rounded-full" style="width:${Math.min(100, progress)}%"></div></div>` : ''}
        </div>
        <div class="text-right">
          <p class="text-xl font-black ${balance > 0 ? 'text-emerald-400' : 'text-gray-500'}">R$ ${fmt(Math.max(0, balance))}</p>
          ${balance <= 0 ? '<span class="badge bg-emerald-500/10 text-emerald-400">Quitado</span>' : ''}
        </div>
        <i class="fas fa-chevron-down text-gray-500 chevron"></i>
      </summary>
      <div class="border-t border-white/5 p-5 bg-black/20">
        <div class="flex flex-wrap gap-2 mb-4">
          <button onclick="openEntryModal('${d.id}','debt')" class="rose-grad text-white text-xs font-bold px-3 py-2 rounded-lg"><i class="fas fa-plus"></i> Dívida</button>
          <button onclick="openEntryModal('${d.id}','payment')" class="emerald-grad text-white text-xs font-bold px-3 py-2 rounded-lg"><i class="fas fa-check"></i> Pagamento</button>
          <button onclick="deleteDebt('${d.id}')" class="bg-white/5 text-gray-400 text-xs font-bold px-3 py-2 rounded-lg hover:text-rose-400"><i class="fas fa-trash"></i></button>
        </div>
        <div class="space-y-2">
          ${entries.map(e => `
            <div class="flex items-center gap-3 p-3 rounded-xl ${e.type === 'debt' ? 'bg-rose-500/5' : 'bg-emerald-500/5'}">
              <div class="w-8 h-8 ${e.type === 'debt' ? 'rose-grad' : 'emerald-grad'} rounded-lg flex items-center justify-center text-white text-xs"><i class="fas ${e.type === 'debt' ? 'fa-arrow-up' : 'fa-arrow-down'}"></i></div>
              <div class="flex-1"><p class="text-sm text-white">${escapeHtml(e.desc)}</p><p class="text-[10px] text-gray-500">${fmtDate(e.date)}</p></div>
              <p class="font-black ${e.type === 'debt' ? 'text-rose-400' : 'text-emerald-400'}">${e.type === 'debt' ? '+' : '-'}R$ ${fmt(e.value)}</p>
              <button onclick="deleteEntry('${d.id}','${e.id}')" class="text-gray-500 hover:text-rose-400"><i class="fas fa-times text-xs"></i></button>
            </div>`).join('')}
        </div>
      </div>
    </details>`;
  }).join('');
}

function renderHistory() {
  const list = document.getElementById('history-list');
  if (!state.activity?.length) {
    list.innerHTML = '<div class="p-16 text-center text-gray-500">Sem histórico</div>';
    return;
  }
  list.innerHTML = `<div class="divide-y divide-white/5">${state.activity.map(a => `
    <div class="flex items-center gap-4 p-4 hover:bg-white/[0.02]">
      <div class="w-10 h-10 ${COLOR_GRAD[a.color] || 'slate-grad'} rounded-xl flex items-center justify-center text-white"><i class="fas ${a.icon}"></i></div>
      <div class="flex-1"><p class="text-sm text-white">${escapeHtml(a.description)}</p><p class="text-xs text-gray-500">${fmtDate(a.date)} · ${fmtRel(a.date)}</p></div>
    </div>`).join('')}</div>`;
}

function renderSettings() {
  document.getElementById('setting-name').value = state.settings?.panelName || 'Painel Gestão';
  document.getElementById('setting-ddd').value = state.settings?.defaultDDD || '11';
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('[id^="modal-"]').forEach(m => {
    if (!m.classList.contains('hidden')) { m.classList.add('hidden'); m.classList.remove('flex'); }
  });
});

loadData();
startSync();
navigate('dashboard');
