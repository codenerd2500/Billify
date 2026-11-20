const API_URL = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:3000'
    : '/api';

// App State
let isServerConnected = false;
let items = [];
let currentDay = 1;
let totalDays = 30;
let monthId = '';

let dailyComposition = [];        // [{ itemId, qty }] - Live inputs for active day
let savedTodayQuantities = {};    // { itemId: initialQtyLoadedFromDB }
let monthlyComposition = {};      // { itemId: totalQtyAcrossAllDaysInDB }
let otherDaysComposition = {};    // { itemId: totalQtyForDaysOtherThanCurrentDay }
let isMonthActive = false;
let savedTemplates = loadTemplates();
let editingTemplateId = null;
let templateBillItems = [];
let editorPeriod = null;
let billingEntries = {};
let selectedBillingMonth = 0;
let selectedBillingDay = 1;

// DOM Elements
const serverStatus = document.getElementById('server-status');
const statusText = document.getElementById('status-text');
const setupForm = document.getElementById('setup-form');
const setupPanel = document.getElementById('setup-panel');
const dayPanel = document.getElementById('day-panel');
const startBtn = document.getElementById('start-btn');
const nextDayBtn = document.getElementById('next-day-btn');
const prevDayBtn = document.getElementById('prev-day-btn');
const finishBtn = document.getElementById('finish-btn');
const exportBtn = document.getElementById('export-btn');
const printBtn = document.getElementById('print-btn');
const grandTotalDisplay = document.getElementById('grand-total');
const tableBody = document.getElementById('billing-body');
const emptyState = document.getElementById('empty-state');
const totalDaysInput = document.getElementById('total-days');
const billingMonthInput = document.getElementById('billing-month');
const currentDayBadge = document.getElementById('current-day-badge');
const currentDayTitle = document.getElementById('current-day-title');
const activeMonthSubtitle = document.getElementById('active-month-subtitle');
const totalItemsCountDisplay = document.getElementById('total-items-count');
const progressBarFill = document.getElementById('progress-bar-fill');
const progressPercentDisplay = document.getElementById('progress-percent');
const progressStatusText = document.getElementById('progress-status-text');
const searchItemInput = document.getElementById('search-item-input');

// Modal Elements
const openAddModalBtn = document.getElementById('open-add-modal-btn');
const addItemModal = document.getElementById('add-item-modal');
const modalCloseBtn = document.getElementById('modal-close-btn');
const saveItemBtn = document.getElementById('save-item-btn');
const cancelItemBtn = document.getElementById('cancel-item-btn');
const newItemName = document.getElementById('new-item-name');
const newItemPrice = document.getElementById('new-item-price');
const billingMonthCountInput = document.getElementById('billing-month-count');
const billingStartMonthInput = document.getElementById('billing-start-month');
const billingStartYearInput = document.getElementById('billing-start-year');
const billingEntryMonthInput = document.getElementById('billing-entry-month');
const billingEntryDayInput = document.getElementById('billing-entry-day');

// --- Initialization ---
async function init() {
    initDefaultMonthInput();
    setupEventListeners();
    setupTableEventDelegation();
    populateMonthOptions();
    await fetchItems();
    migrateCatalogToSavedTemplate();
    setupLocalDataControls();
    renderTable();
    updateMetrics();
}

function initDefaultMonthInput() {
    if (billingMonthInput && !billingMonthInput.value.trim()) {
        const now = new Date();
        const monthName = now.toLocaleString('en-US', { month: 'long' });
        const year = now.getFullYear();
        billingMonthInput.value = `${monthName} ${year}`;
    }
}

function setupEventListeners() {
    document.getElementById('dashboard-templates-btn').addEventListener('click', () => switchView('templates-view'));
    document.querySelectorAll('.nav-link').forEach(button => button.addEventListener('click', () => switchView(button.dataset.view)));
    document.getElementById('create-template-btn').addEventListener('click', createTemplate);
    document.getElementById('empty-create-template-btn').addEventListener('click', createTemplate);
    document.getElementById('cancel-template-btn').addEventListener('click', showTemplateLibrary);
    document.getElementById('save-template-btn').addEventListener('click', saveTemplate);
    document.getElementById('template-print-btn').addEventListener('click', printTemplateBill);
    document.getElementById('template-export-btn').addEventListener('click', exportTemplateCSV);
    document.getElementById('template-add-item-btn').addEventListener('click', () => addItemModal.classList.remove('hidden'));
    document.getElementById('template-name').addEventListener('input', updateTemplateTotal);
    document.getElementById('template-list').addEventListener('click', handleTemplateListClick);
    document.getElementById('template-items-body').addEventListener('input', handleTemplateQuantityInput);
    document.getElementById('template-items-body').addEventListener('click', handleTemplateItemClick);
    document.getElementById('generate-billing-days-btn').addEventListener('click', generateBillingDays);
    billingEntryMonthInput.addEventListener('change', changeBillingMonth);
    billingEntryDayInput.addEventListener('change', changeBillingDay);
    startBtn.addEventListener('click', startMonth);
    setupForm.addEventListener('submit', (e) => {
        e.preventDefault();
        startMonth();
    });

    nextDayBtn.addEventListener('click', nextDay);
    prevDayBtn.addEventListener('click', prevDay);
    finishBtn.addEventListener('click', finishMonth);
    exportBtn.addEventListener('click', exportToCSV);
    printBtn.addEventListener('click', triggerPrintInvoice);

    // Preset buttons
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            totalDaysInput.value = e.target.dataset.days;
        });
    });

    // Search filter
    searchItemInput.addEventListener('input', filterItems);

    // Modal Listeners
    openAddModalBtn.addEventListener('click', () => addItemModal.classList.remove('hidden'));
    modalCloseBtn.addEventListener('click', closeModal);
    cancelItemBtn.addEventListener('click', closeModal);
    saveItemBtn.addEventListener('click', addNewItem);

    // Close modal on backdrop click
    document.querySelector('.modal-backdrop').addEventListener('click', closeModal);
}

function setupTableEventDelegation() {
    tableBody.addEventListener('click', (e) => {
        const target = e.target.closest('button');
        if (!target) return;

        const itemId = target.dataset.id;
        if (!itemId) return;

        if (target.classList.contains('minus-btn')) {
            const input = tableBody.querySelector(`.qty-input[data-id="${itemId}"]`);
            let val = parseInt(input.value) || 0;
            if (val > 0) {
                val--;
                input.value = val;
                updateItemQuantity(itemId, val);
            }
        } else if (target.classList.contains('plus-btn')) {
            const input = tableBody.querySelector(`.qty-input[data-id="${itemId}"]`);
            let val = parseInt(input.value) || 0;
            val++;
            input.value = val;
            updateItemQuantity(itemId, val);
        } else if (target.classList.contains('delete-item-btn')) {
            deleteItem(itemId);
        }
    });

    tableBody.addEventListener('input', (e) => {
        if (e.target.classList.contains('qty-input')) {
            const itemId = e.target.dataset.id;
            let val = parseInt(e.target.value);
            if (isNaN(val) || val < 0) val = 0;
            updateItemQuantity(itemId, val);
        }
    });
}

function closeModal() {
    addItemModal.classList.add('hidden');
    newItemName.value = '';
    newItemPrice.value = '';
}

async function fetchItems() {
    try { items = JSON.parse(localStorage.getItem('billify_catalog') || '[]'); }
    catch (err) { items = []; }
    if (!Array.isArray(items)) items = [];
    if (!items.length) {
        // One-time migration for an existing local database; new installations remain empty.
        try {
            const response = await fetch(`${API_URL}/items`, { signal: AbortSignal.timeout(2500) });
            if (response.ok) {
                const legacyItems = await response.json();
                if (Array.isArray(legacyItems) && legacyItems.length) {
                    items = legacyItems.map(item => ({ _id: String(item._id), name: item.name, price: Number(item.price) || 0 }));
                    saveLocalCatalog();
                }
            }
        } catch (err) { /* Local-only mode is expected for new installations. */ }
        if (!items.length) {
            const oldCatalog = savedTemplates.find(template => String(template.name || '').toLowerCase() === 'catalog');
            if (oldCatalog && Array.isArray(oldCatalog.items)) {
                items = oldCatalog.items.map((item, index) => ({ _id: String(item.itemId || `local_${index}`), name: item.name, price: Number(item.price) || 0 }));
                saveLocalCatalog();
            }
        }
    }
    isServerConnected = false;
    setServerStatus(false, 'Saved on this device');
    totalItemsCountDisplay.textContent = `${items.length} Items`;
}

function setServerStatus(connected, text) {
    if (connected) {
        serverStatus.className = 'server-status online';
    } else {
        serverStatus.className = 'server-status offline';
    }
    statusText.textContent = text;
}

// --- Month Billing Logic ---

async function startMonth() {
    const rawMonth = billingMonthInput.value.trim();
    if (!rawMonth) {
        alert('Please enter a billing month and year.');
        return;
    }

    monthId = rawMonth.replace(/\s+/g, '-');
    totalDays = parseInt(totalDaysInput.value) || 30;
    currentDay = 1;
    isMonthActive = true;

    // Reset State for the new month session
    dailyComposition = items.map(i => ({ itemId: String(i._id), qty: 0 }));
    monthlyComposition = {};
    otherDaysComposition = {};
    savedTodayQuantities = {};
    items.forEach(i => {
        monthlyComposition[String(i._id)] = 0;
        otherDaysComposition[String(i._id)] = 0;
        savedTodayQuantities[String(i._id)] = 0;
    });

    // UI Updates
    setupPanel.classList.add('hidden');
    dayPanel.classList.remove('hidden');
    exportBtn.classList.add('hidden');
    printBtn.classList.add('hidden');

    activeMonthSubtitle.textContent = `Session: ${rawMonth}`;

    await loadDailyData(currentDay);
    updateDayDisplay();
    renderTable();
    updateMetrics();
}

async function nextDay() {
    await saveDailyData(currentDay);

    if (currentDay >= totalDays) {
        finishMonth();
        return;
    }

    currentDay++;
    await loadDailyData(currentDay);
    updateDayDisplay();
    renderTable();
    updateMetrics();
}

async function prevDay() {
    if (currentDay > 1) {
        await saveDailyData(currentDay);
        currentDay--;
        await loadDailyData(currentDay);
        updateDayDisplay();
        renderTable();
        updateMetrics();
    }
}

async function saveDailyData(day) {
    const quantities = dailyComposition.map(dc => ({ itemId: String(dc.itemId), qty: dc.qty }));

    if (isServerConnected) {
        try {
            await fetch(`${API_URL}/record`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ monthId, day, quantities })
            });
        } catch (err) {
            console.error('Failed to save to server', err);
        }
    } else {
        localStorage.setItem(`bill_record_${monthId}_day_${day}`, JSON.stringify(quantities));
    }
}

async function loadDailyData(day) {
    let savedQuantities = [];
    if (isServerConnected) {
        try {
            const res = await fetch(`${API_URL}/record/${monthId}/${day}`);
            if (res.ok) savedQuantities = await res.json();
        } catch (err) {
            console.error('Failed to fetch day record', err);
        }
    } else {
        const local = localStorage.getItem(`bill_record_${monthId}_day_${day}`);
        if (local) savedQuantities = JSON.parse(local);
    }

    savedTodayQuantities = {};
    dailyComposition = items.map(i => ({ itemId: String(i._id), qty: 0 }));

    if (Array.isArray(savedQuantities)) {
        savedQuantities.forEach(sq => {
            const id = String(sq.itemId);
            const q = sq.qty || 0;
            savedTodayQuantities[id] = q;
            const match = dailyComposition.find(dc => String(dc.itemId) === id);
            if (match) match.qty = q;
        });
    }

    await calculateMonthlyTotals();
}

async function calculateMonthlyTotals() {
    monthlyComposition = {};
    otherDaysComposition = {};
    items.forEach(i => {
        monthlyComposition[String(i._id)] = 0;
        otherDaysComposition[String(i._id)] = 0;
    });

    if (isServerConnected) {
        try {
            const res = await fetch(`${API_URL}/summary/${monthId}`);
            if (res.ok) {
                const summary = await res.json();
                if (Array.isArray(summary)) {
                    summary.forEach(s => {
                        const id = String(s._id);
                        if (monthlyComposition[id] !== undefined) {
                            monthlyComposition[id] = s.totalQty || 0;
                        }
                    });
                }
            }
        } catch (err) {
            console.error('Failed to fetch summary', err);
        }
    } else {
        for (let d = 1; d <= totalDays; d++) {
            const local = localStorage.getItem(`bill_record_${monthId}_day_${d}`);
            if (local) {
                const recs = JSON.parse(local);
                recs.forEach(r => {
                    const id = String(r.itemId);
                    if (monthlyComposition[id] !== undefined) {
                        monthlyComposition[id] += (r.qty || 0);
                    }
                });
            }
        }
    }

    items.forEach(item => {
        const id = String(item._id);
        const total = monthlyComposition[id] || 0;
        const todaySaved = savedTodayQuantities[id] || 0;
        otherDaysComposition[id] = Math.max(0, total - todaySaved);
    });
}

async function addNewItem() {
    const name = newItemName.value.trim();
    const price = parseFloat(newItemPrice.value);

    if (!name || isNaN(price) || price < 0) {
        alert('Please enter a valid item name and price.');
        return;
    }
    if (document.getElementById('template-editor').classList.contains('hidden')) return;
    const line = { itemId: `manual_${Date.now()}`, name, price };
    templateBillItems.push(line);
    rememberLocalCatalogItem(line);
    renderTemplateItems();
    closeModal();
}

async function deleteItem(itemId) {
    const id = String(itemId);
    const itemObj = items.find(i => String(i._id) === id);
    if (!itemObj) return;

    if (!confirm(`Are you sure you want to delete "${itemObj.name}" from catalog?`)) {
        return;
    }

    if (isServerConnected) {
        try {
            await fetch(`${API_URL}/items/${id}`, { method: 'DELETE' });
        } catch (err) {
            console.error('Failed to delete item on server', err);
        }
    }

    items = items.filter(i => String(i._id) !== id);
    dailyComposition = dailyComposition.filter(d => String(d.itemId) !== id);
    delete monthlyComposition[id];
    delete otherDaysComposition[id];
    delete savedTodayQuantities[id];

    totalItemsCountDisplay.textContent = `${items.length} Items`;
    renderTable();
    updateMetrics();
}

async function finishMonth() {
    await saveDailyData(currentDay);
    await calculateMonthlyTotals();

    dayPanel.classList.add('hidden');
    setupPanel.classList.remove('hidden');
    exportBtn.classList.remove('hidden');
    printBtn.classList.remove('hidden');

    progressPercentDisplay.textContent = `100%`;
    progressBarFill.style.width = `100%`;
    progressStatusText.textContent = `Completed Billing (${monthId})`;

    updateMetrics();
    alert(`Billing session for ${monthId} completed successfully! You can now Export CSV or Print Invoice.`);
}

function updateDayDisplay() {
    currentDayBadge.textContent = `Day ${currentDay}`;
    currentDayTitle.textContent = `Day ${currentDay} of ${totalDays}`;

    if (currentDay > 1) prevDayBtn.classList.remove('hidden');
    else prevDayBtn.classList.add('hidden');

    if (currentDay >= totalDays) {
        nextDayBtn.classList.add('hidden');
        finishBtn.classList.remove('hidden');
    } else {
        nextDayBtn.classList.remove('hidden');
        finishBtn.classList.add('hidden');
    }
}

// --- Table Rendering ---

function renderTable() {
    tableBody.innerHTML = '';
    const query = searchItemInput.value.toLowerCase().trim();
    let visibleCount = 0;

    items.forEach((item) => {
        const id = String(item._id);
        if (query && !item.name.toLowerCase().includes(query)) {
            return;
        }
        visibleCount++;

        const dailyComp = dailyComposition.find(d => String(d.itemId) === id);
        const dayQty = dailyComp ? dailyComp.qty : 0;

        const otherQty = otherDaysComposition[id] || 0;
        const totalQty = otherQty + dayQty;
        const subtotal = item.price * totalQty;

        const tr = document.createElement('tr');
        tr.dataset.itemId = id;

        tr.innerHTML = `
            <td class="col-item">${escapeHtml(item.name)}</td>
            <td class="col-rate">₹${item.price.toFixed(2)}</td>
            <td class="col-today daily-cell">
                <div class="qty-stepper">
                    <button type="button" class="step-btn minus-btn" data-id="${id}">-</button>
                    <input type="number" 
                           min="0" 
                           class="qty-input" 
                           value="${dayQty}"
                           data-id="${id}">
                    <button type="button" class="step-btn plus-btn" data-id="${id}">+</button>
                </div>
            </td>
            <td class="col-total">
                <span class="total-qty-badge" id="total-qty-${id}">${totalQty}</span>
            </td>
            <td class="col-subtotal text-right">
                <span class="subtotal-val" id="subtotal-${id}">₹${subtotal.toFixed(2)}</span>
            </td>
            <td class="col-actions text-center">
                <button type="button" class="btn-danger-icon delete-item-btn" data-id="${id}" title="Delete Item">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </button>
            </td>
        `;
        tableBody.appendChild(tr);
    });

    if (visibleCount === 0) {
        emptyState.classList.remove('hidden');
    } else {
        emptyState.classList.add('hidden');
    }
}

function updateItemQuantity(itemId, newQty) {
    const id = String(itemId);
    const match = dailyComposition.find(d => String(d.itemId) === id);
    if (match) match.qty = newQty;

    const itemObj = items.find(i => String(i._id) === id);
    if (itemObj) {
        const otherQty = otherDaysComposition[id] || 0;
        const liveTotalQty = otherQty + newQty;
        const liveSubtotal = itemObj.price * liveTotalQty;

        const totalQtyEl = document.getElementById(`total-qty-${id}`);
        const subtotalEl = document.getElementById(`subtotal-${id}`);

        if (totalQtyEl) totalQtyEl.textContent = liveTotalQty;
        if (subtotalEl) subtotalEl.textContent = `₹${liveSubtotal.toFixed(2)}`;
    }

    updateMetrics();
}

function updateMetrics() {
    let grandTotal = 0;

    items.forEach(item => {
        const id = String(item._id);
        const otherQty = otherDaysComposition[id] || 0;
        const dailyComp = dailyComposition.find(d => String(d.itemId) === id);
        const dayQty = dailyComp ? dailyComp.qty : 0;

        const liveTotalQty = otherQty + dayQty;
        grandTotal += item.price * liveTotalQty;
    });

    grandTotalDisplay.textContent = `₹${grandTotal.toFixed(2)}`;

    if (isMonthActive && totalDays > 0) {
        const percent = Math.min(100, Math.round((currentDay / totalDays) * 100));
        progressPercentDisplay.textContent = `${percent}%`;
        progressBarFill.style.width = `${percent}%`;
        progressStatusText.textContent = `Day ${currentDay} of ${totalDays} Active`;
    } else {
        progressPercentDisplay.textContent = `0%`;
        progressBarFill.style.width = `0%`;
        progressStatusText.textContent = `Setup required`;
    }
}

function filterItems() {
    renderTable();
}

// --- Reusable manual bill templates ---

function loadTemplates() {
    try {
        const stored = JSON.parse(localStorage.getItem('billify_templates') || '[]');
        return Array.isArray(stored) ? stored : [];
    } catch (err) {
        return [];
    }
}

function persistTemplates() {
    localStorage.setItem('billify_templates', JSON.stringify(savedTemplates));
}

function saveLocalCatalog() {
    localStorage.setItem('billify_catalog', JSON.stringify(items));
}

function migrateCatalogToSavedTemplate() {
    const catalogTemplate = savedTemplates.find(template => String(template.name || '').toLowerCase() === 'catalog');
    if (catalogTemplate) {
        if (!items.length) {
            items = (catalogTemplate.items || []).map((item, index) => ({ _id: String(item.itemId || `local_${index}`), name: item.name, price: Number(item.price) || 0 }));
            saveLocalCatalog();
        } else {
            const catalogLines = items.map(item => ({ itemId: String(item._id), name: item.name, price: Number(item.price) || 0 }));
            if (JSON.stringify(catalogTemplate.items || []) !== JSON.stringify(catalogLines)) {
                catalogTemplate.items = catalogLines;
                catalogTemplate.updatedAt = new Date().toISOString();
                persistTemplates();
            }
        }
        return;
    }
    if (items.length) {
        savedTemplates.push({
            id: 'template_saved_catalog', name: 'Catalog', updatedAt: new Date().toISOString(),
            period: null, entries: {},
            items: items.map(item => ({ itemId: String(item._id), name: item.name, price: Number(item.price) || 0 }))
        });
        persistTemplates();
    }
}

function rememberLocalCatalogItem(line) {
    const id = String(line.itemId);
    const catalogItem = { _id: id, name: line.name, price: Number(line.price) || 0 };
    const index = items.findIndex(item => String(item._id) === id || String(item.name || '').toLowerCase() === line.name.toLowerCase());
    if (index >= 0) items[index] = { ...items[index], ...catalogItem };
    else items.push(catalogItem);
    saveLocalCatalog();
    let catalogTemplate = savedTemplates.find(template => String(template.name || '').toLowerCase() === 'catalog');
    if (!catalogTemplate) {
        catalogTemplate = { id: 'template_saved_catalog', name: 'Catalog', period: null, entries: {}, items: [] };
        savedTemplates.push(catalogTemplate);
    }
    catalogTemplate.items = catalogTemplate.items || [];
    const itemIndex = catalogTemplate.items.findIndex(item => String(item.itemId) === id || String(item.name || '').toLowerCase() === line.name.toLowerCase());
    const savedLine = { itemId: id, name: line.name, price: Number(line.price) || 0 };
    if (itemIndex >= 0) catalogTemplate.items[itemIndex] = savedLine;
    else catalogTemplate.items.push(savedLine);
    catalogTemplate.updatedAt = new Date().toISOString();
    persistTemplates();
}

function setupLocalDataControls() {
    document.getElementById('export-local-data-btn').addEventListener('click', exportLocalData);
    document.getElementById('import-local-data-btn').addEventListener('click', () => document.getElementById('import-local-data-input').click());
    document.getElementById('import-local-data-input').addEventListener('change', importLocalData);
}

function exportLocalData() {
    const backup = { version: 1, exportedAt: new Date().toISOString(), catalog: items, templates: savedTemplates };
    const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'billify-local-data.json';
    link.click();
    URL.revokeObjectURL(blobUrl);
}

async function importLocalData(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
        const backup = JSON.parse(await file.text());
        if (!Array.isArray(backup.catalog) || !Array.isArray(backup.templates) || !backup.templates.every(template => template && typeof template.name === 'string' && Array.isArray(template.items))) {
            throw new Error('This file is not a valid Billify backup.');
        }
        if (!confirm('Replace the catalog and saved templates on this device with this backup?')) return;
        items = backup.catalog.map((item, index) => ({ _id: String(item._id || item.itemId || `local_${index}`), name: String(item.name || ''), price: Number(item.price) || 0 })).filter(item => item.name);
        savedTemplates = backup.templates;
        saveLocalCatalog();
        persistTemplates();
        renderTemplateLibrary();
        alert('Local catalog and templates restored.');
    } catch (error) {
        alert(error.message || 'Could not read that backup file.');
    } finally {
        event.target.value = '';
    }
}

function populateMonthOptions() {
    const names = Array.from({ length: 12 }, (_, index) => new Date(2024, index, 1).toLocaleString('en-US', { month: 'long' }));
    billingStartMonthInput.innerHTML = names.map((name, index) => `<option value="${index + 1}">${name}</option>`).join('');
    billingStartMonthInput.value = String(new Date().getMonth() + 1);
    billingStartYearInput.value = String(new Date().getFullYear());
}

function getBillingMonths(period = editorPeriod) {
    if (!period) return [];
    return Array.from({ length: period.monthCount }, (_, index) => {
        const date = new Date(period.startYear, period.startMonth - 1 + index, 1);
        return { year: date.getFullYear(), month: date.getMonth() + 1, name: date.toLocaleString('en-US', { month: 'long' }), days: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() };
    });
}

function getSelectedBillingMonth() { return getBillingMonths()[selectedBillingMonth]; }

function getActiveBillingDateKey() {
    const month = getSelectedBillingMonth();
    if (!month) return null;
    return `${month.year}-${String(month.month).padStart(2, '0')}-${String(selectedBillingDay).padStart(2, '0')}`;
}

function generateBillingDays() {
    const monthCount = Math.floor(Number(billingMonthCountInput.value));
    const startMonth = Number(billingStartMonthInput.value);
    const startYear = Math.floor(Number(billingStartYearInput.value));
    if (!Number.isInteger(monthCount) || monthCount < 1 || monthCount > 36 || !Number.isInteger(startYear) || startYear < 1900 || startYear > 9999) {
        alert('Enter a valid month count (1–36) and year.');
        return;
    }
    editorPeriod = { monthCount, startMonth, startYear };
    selectedBillingMonth = 0;
    selectedBillingDay = 1;
    document.getElementById('billing-day-navigation').classList.remove('hidden');
    renderBillingDateSelectors();
    renderTemplateItems();
}

function renderBillingDateSelectors() {
    const months = getBillingMonths();
    billingEntryMonthInput.innerHTML = months.map((month, index) => `<option value="${index}">${month.name} ${month.year}</option>`).join('');
    billingEntryMonthInput.value = String(selectedBillingMonth);
    const month = getSelectedBillingMonth();
    billingEntryDayInput.innerHTML = Array.from({ length: month.days }, (_, index) => `<option value="${index + 1}">Day ${index + 1}</option>`).join('');
    selectedBillingDay = Math.min(selectedBillingDay, month.days);
    billingEntryDayInput.value = String(selectedBillingDay);
    document.getElementById('billing-period-summary').textContent = `${months.length} ${months.length === 1 ? 'month' : 'months'} · ${months.reduce((sum, value) => sum + value.days, 0)} daily entry days`;
    document.getElementById('billing-entry-date').textContent = `${month.name} ${selectedBillingDay}, ${month.year}`;
}

function changeBillingMonth() {
    selectedBillingMonth = Number(billingEntryMonthInput.value);
    selectedBillingDay = 1;
    renderBillingDateSelectors();
    renderTemplateItems();
}

function changeBillingDay() {
    selectedBillingDay = Number(billingEntryDayInput.value);
    renderBillingDateSelectors();
    renderTemplateItems();
}

function getQuantitiesForDate(dateKey, entries = billingEntries) {
    return entries[dateKey] || {};
}

function getEntriesForPeriod(period, entries) {
    const filtered = {};
    getBillingMonths(period).forEach(month => {
        for (let day = 1; day <= month.days; day++) {
            const dateKey = `${month.year}-${String(month.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            if (entries[dateKey]) filtered[dateKey] = entries[dateKey];
        }
    });
    return filtered;
}

function getAggregatedTemplateLines(template) {
    const quantitiesByItem = {};
    const entries = template.entries || {};
    Object.values(entries).forEach(day => Object.entries(day || {}).forEach(([itemId, qty]) => {
        quantitiesByItem[itemId] = (quantitiesByItem[itemId] || 0) + (Number(qty) || 0);
    }));
    // Keep templates made before daily billing usable; their quantity becomes a first-day entry.
    if (!Object.keys(entries).length && (template.items || []).some(line => Number(line.qty) > 0)) {
        (template.items || []).forEach(line => { quantitiesByItem[String(line.itemId)] = Number(line.qty) || 0; });
    }
    return (template.items || []).map(line => ({
        ...line,
        itemId: String(line.itemId),
        qty: quantitiesByItem[String(line.itemId)] || 0,
        subtotal: (Number(line.price) || 0) * (quantitiesByItem[String(line.itemId)] || 0)
    }));
}

function getCurrentPeriodAggregates() {
    const entries = editorPeriod ? getEntriesForPeriod(editorPeriod, billingEntries) : {};
    return getAggregatedTemplateLines({ items: templateBillItems, entries });
}

function switchView(viewId) {
    document.querySelectorAll('.app-view').forEach(view => view.classList.toggle('hidden', view.id !== viewId));
    document.querySelectorAll('.nav-link').forEach(button => button.classList.toggle('active', button.dataset.view === viewId));
    if (viewId === 'templates-view') {
        showTemplateLibrary();
    }
}

function renderTemplateLibrary() {
    const list = document.getElementById('template-list');
    const empty = document.getElementById('template-empty');
    document.getElementById('template-count').textContent = `${savedTemplates.length} ${savedTemplates.length === 1 ? 'template' : 'templates'}`;
    empty.classList.toggle('hidden', savedTemplates.length > 0);
    list.innerHTML = savedTemplates.map(template => {
        const allLines = getAggregatedTemplateLines(template);
        const lines = allLines.filter(line => Number(line.qty) > 0);
        const total = lines.reduce((sum, line) => sum + Number(line.subtotal), 0);
        const previewLines = lines.length ? lines : allLines;
        const preview = previewLines.slice(0, 3).map(line => escapeHtml(line.name)).join(', ');
        const remaining = Math.max(0, previewLines.length - 3);
        const periodLabel = template.period ? `${template.period.monthCount} ${template.period.monthCount === 1 ? 'month' : 'months'}` : 'No billing period';
        return `<article class="template-card">
            <div class="template-card-top"><span class="template-card-icon">▤</span><button type="button" class="template-delete" data-action="delete" data-id="${escapeHtml(template.id)}" aria-label="Delete ${escapeHtml(template.name)}">×</button></div>
            <h4>${escapeHtml(template.name)}</h4>
            <p class="template-preview">${preview || 'No items yet'}${remaining ? ` +${remaining} more` : ''}${!lines.length && allLines.length ? ' · No quantities entered' : ''}</p>
            <div class="template-card-meta"><span>${periodLabel} · ${allLines.length} ${allLines.length === 1 ? 'item' : 'items'}</span><strong>₹${total.toFixed(2)}</strong></div>
            <div class="template-card-actions"><button type="button" class="btn btn-primary" data-action="use" data-id="${escapeHtml(template.id)}">Use template</button><button type="button" class="btn btn-outline" data-action="edit" data-id="${escapeHtml(template.id)}">Edit</button></div>
        </article>`;
    }).join('');
}

function createTemplate() {
    editingTemplateId = null;
    templateBillItems = [];
    billingEntries = {};
    editorPeriod = null;
    selectedBillingMonth = 0;
    selectedBillingDay = 1;
    document.getElementById('template-name').value = '';
    document.getElementById('template-editor-title').textContent = 'Create a template';
    document.getElementById('save-template-btn').textContent = 'Save template';
    billingMonthCountInput.value = '1';
    billingStartMonthInput.value = String(new Date().getMonth() + 1);
    billingStartYearInput.value = String(new Date().getFullYear());
    document.getElementById('billing-day-navigation').classList.add('hidden');
    showTemplateEditor();
}

function openTemplate(template, edit) {
    editingTemplateId = edit ? template.id : null;
    templateBillItems = (template.items || []).map(line => ({ ...line, itemId: String(line.itemId || `item_${Date.now()}_${Math.random()}`), price: Number(line.price) || 0 }));
    billingEntries = JSON.parse(JSON.stringify(template.entries || {}));
    editorPeriod = template.period || null;
    if (!Object.keys(template.entries || {}).length && templatePeriodHasLegacyQuantities(template)) {
        const now = new Date();
        editorPeriod = { monthCount: 1, startMonth: now.getMonth() + 1, startYear: now.getFullYear() };
        const dateKey = `${editorPeriod.startYear}-${String(editorPeriod.startMonth).padStart(2, '0')}-01`;
        billingEntries[dateKey] = Object.fromEntries(template.items.filter(line => Number(line.qty) > 0).map(line => [String(line.itemId), Number(line.qty)]));
    }
    document.getElementById('template-name').value = template.name;
    document.getElementById('template-editor-title').textContent = edit ? 'Edit template' : 'Manual bill';
    document.getElementById('save-template-btn').textContent = edit ? 'Save changes' : 'Save as template';
    document.getElementById('billing-day-navigation').classList.toggle('hidden', !editorPeriod);
    if (editorPeriod) {
        billingMonthCountInput.value = String(editorPeriod.monthCount);
        billingStartMonthInput.value = String(editorPeriod.startMonth);
        billingStartYearInput.value = String(editorPeriod.startYear);
        selectedBillingMonth = 0;
        selectedBillingDay = 1;
        renderBillingDateSelectors();
    }
    showTemplateEditor();
}

function templatePeriodHasLegacyQuantities(template) {
    return (template.items || []).some(line => Number(line.qty) > 0);
}

function showTemplateEditor() {
    document.getElementById('template-library').classList.add('hidden');
    document.getElementById('template-editor').classList.remove('hidden');
    renderTemplateItems();
}

function showTemplateLibrary() {
    document.getElementById('template-editor').classList.add('hidden');
    document.getElementById('template-library').classList.remove('hidden');
    renderTemplateLibrary();
}

function renderTemplateItems() {
    const body = document.getElementById('template-items-body');
    const empty = document.getElementById('template-items-empty');
    empty.classList.toggle('hidden', templateBillItems.length > 0);
    body.innerHTML = templateBillItems.map((line, index) => `<tr>
        <td class="col-item">${escapeHtml(line.name)}</td>
        <td class="col-rate">₹${Number(line.price).toFixed(2)}</td>
        <td><input type="number" class="template-qty-input" min="0" step="1" value="${Number(getQuantitiesForDate(getActiveBillingDateKey() || '')[String(line.itemId)]) || 0}" data-index="${index}" aria-label="Quantity for ${escapeHtml(line.name)}" ${editorPeriod ? '' : 'disabled'}></td>
        <td class="text-right template-line-total">₹${(Number(line.price) * (Number(getQuantitiesForDate(getActiveBillingDateKey() || '')[String(line.itemId)]) || 0)).toFixed(2)}</td>
        <td class="text-center"><button type="button" class="btn-danger-icon remove-template-item" data-index="${index}" aria-label="Remove ${escapeHtml(line.name)}">×</button></td>
    </tr>`).join('');
    updateTemplateTotal();
}

function updateTemplateTotal() {
    const quantities = getQuantitiesForDate(getActiveBillingDateKey() || '');
    const activeLines = templateBillItems.filter(line => Number(quantities[String(line.itemId)]) > 0);
    const total = activeLines.reduce((sum, line) => sum + Number(line.price) * (Number(quantities[String(line.itemId)]) || 0), 0);
    document.getElementById('template-total').textContent = `₹${total.toFixed(2)}`;
    document.getElementById('template-item-summary').textContent = `${activeLines.length} ${activeLines.length === 1 ? 'item' : 'items'} · ${editorPeriod ? 'daily total' : 'generate a billing period first'}`;
}

function handleTemplateQuantityInput(event) {
    if (!event.target.classList.contains('template-qty-input')) return;
    const index = Number(event.target.dataset.index);
    const qty = Math.max(0, Math.floor(Number(event.target.value) || 0));
    event.target.value = qty;
    const dateKey = getActiveBillingDateKey();
    if (!dateKey) return;
    if (!billingEntries[dateKey]) billingEntries[dateKey] = {};
    billingEntries[dateKey][String(templateBillItems[index].itemId)] = qty;
    const subtotal = event.target.closest('tr').querySelector('.template-line-total');
    subtotal.textContent = `₹${(templateBillItems[index].price * qty).toFixed(2)}`;
    updateTemplateTotal();
}

function handleTemplateItemClick(event) {
    const button = event.target.closest('.remove-template-item');
    if (!button) return;
    templateBillItems.splice(Number(button.dataset.index), 1);
    renderTemplateItems();
}

function handleTemplateListClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const template = savedTemplates.find(entry => entry.id === button.dataset.id);
    if (!template) return;
    if (button.dataset.action === 'delete') {
        if (!confirm(`Delete the “${template.name}” template?`)) return;
        savedTemplates = savedTemplates.filter(entry => entry.id !== template.id);
        persistTemplates();
        renderTemplateLibrary();
    } else {
        openTemplate(template, button.dataset.action === 'edit');
    }
}

function saveTemplate() {
    const name = document.getElementById('template-name').value.trim();
    if (!name) {
        alert('Please enter a template name.');
        document.getElementById('template-name').focus();
        return;
    }
    if (!templateBillItems.length) {
        alert('Add at least one catalog item before saving.');
        return;
    }
    if (!editorPeriod) {
        alert('Set a starting month, year, and month count, then generate the daily entries before saving.');
        return;
    }
    const template = {
        id: editingTemplateId || `template_${Date.now()}`,
        name,
        updatedAt: new Date().toISOString(),
        period: editorPeriod,
        entries: getEntriesForPeriod(editorPeriod, billingEntries),
        items: templateBillItems.map(line => ({ itemId: String(line.itemId), name: line.name, price: Number(line.price) || 0 }))
    };
    const existingIndex = savedTemplates.findIndex(entry => entry.id === template.id);
    if (existingIndex >= 0) savedTemplates[existingIndex] = template;
    else savedTemplates.unshift(template);
    template.items.forEach(line => rememberLocalCatalogItem(line));
    persistTemplates();
    editingTemplateId = template.id;
    document.getElementById('template-editor-title').textContent = 'Edit template';
    document.getElementById('save-template-btn').textContent = 'Save changes';
    renderTemplateLibrary();
    alert(`“${name}” saved. You can reopen it anytime from Templates.`);
}

function getTemplateBillLines() {
    return getCurrentPeriodAggregates().filter(line => Number(line.qty) > 0);
}

function printTemplateBill() {
    const lines = getTemplateBillLines();
    if (!lines.length) return alert('Enter a quantity for at least one item before printing.');
    const months = getBillingMonths();
    const periodLabel = months.length ? `${months[0].name} ${months[0].year} – ${months[months.length - 1].name} ${months[months.length - 1].year}` : '';
    document.getElementById('print-month-title').textContent = `Manual bill: ${document.getElementById('template-name').value.trim() || 'Untitled'}${periodLabel ? ` · ${periodLabel}` : ''}`;
    const printBody = document.getElementById('print-body');
    printBody.innerHTML = '';
    let total = 0;
    lines.forEach((line, index) => {
        total += line.subtotal;
        const row = document.createElement('tr');
        row.innerHTML = `<td>${index + 1}</td><td>${escapeHtml(line.name)}</td><td>₹${line.price.toFixed(2)}</td><td>${line.qty}</td><td>₹${line.subtotal.toFixed(2)}</td>`;
        printBody.appendChild(row);
    });
    document.getElementById('print-grand-total').textContent = `₹${total.toFixed(2)}`;
    window.print();
}

function exportTemplateCSV() {
    if (!editorPeriod) return alert('Generate a billing period before exporting.');
    const title = document.getElementById('template-name').value.trim() || 'Manual Bill';
    let csv = 'Date,Item Name,Price per Piece (INR),Quantity,Subtotal (INR)\n';
    let total = 0;
    const months = getBillingMonths();
    months.forEach(month => {
        for (let day = 1; day <= month.days; day++) {
            const dateKey = `${month.year}-${String(month.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const quantities = getQuantitiesForDate(dateKey);
            templateBillItems.forEach(line => {
                const qty = Number(quantities[String(line.itemId)]) || 0;
                if (!qty) return;
                const subtotal = qty * Number(line.price);
                total += subtotal;
                const dateLabel = `${month.name} ${day}, ${month.year}`;
                csv += `"${dateLabel}","${line.name.replace(/"/g, '""')}",${line.price},${qty},${subtotal.toFixed(2)}\n`;
            });
        }
    });
    if (!total) return alert('Enter a quantity for at least one day before exporting.');
    csv += `,,,Total:,${total.toFixed(2)}\n`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `${title.replace(/[^a-z0-9_-]+/gi, '_')}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
}

// --- CSV & Print Utilities ---

async function exportToCSV() {
    const month = billingMonthInput.value.trim() || 'Bill';
    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "Item Name,Rate (INR),Total Quantity,Subtotal (INR)\n";

    let grandTotal = 0;
    await calculateMonthlyTotals();

    items.forEach(item => {
        const id = String(item._id);
        const otherQty = otherDaysComposition[id] || 0;
        const dailyComp = dailyComposition.find(d => String(d.itemId) === id);
        const dayQty = dailyComp ? dailyComp.qty : 0;
        const totalQty = otherQty + dayQty;

        if (totalQty > 0) {
            const subtotal = item.price * totalQty;
            grandTotal += subtotal;
            csvContent += `"${item.name}",${item.price},${totalQty},${subtotal}\n`;
        }
    });

    csvContent += `,,Total Revenue:,${grandTotal}\n`;

    const encodedUri = encodeURI(encodeURIComponent(csvContent));
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${month.replace(/\s+/g, '_')}_Bill.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function triggerPrintInvoice() {
    const monthTitle = billingMonthInput.value.trim() || 'Monthly Statement';
    document.getElementById('print-month-title').textContent = `Statement for ${monthTitle}`;

    const printBody = document.getElementById('print-body');
    printBody.innerHTML = '';

    let grandTotal = 0;
    let idx = 1;

    items.forEach(item => {
        const id = String(item._id);
        const otherQty = otherDaysComposition[id] || 0;
        const dailyComp = dailyComposition.find(d => String(d.itemId) === id);
        const dayQty = dailyComp ? dailyComp.qty : 0;
        const totalQty = otherQty + dayQty;

        if (totalQty > 0) {
            const subtotal = item.price * totalQty;
            grandTotal += subtotal;

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${idx++}</td>
                <td>${escapeHtml(item.name)}</td>
                <td>₹${item.price.toFixed(2)}</td>
                <td>${totalQty}</td>
                <td>₹${subtotal.toFixed(2)}</td>
            `;
            printBody.appendChild(tr);
        }
    });

    document.getElementById('print-grand-total').textContent = `₹${grandTotal.toFixed(2)}`;
    window.print();
}

function escapeHtml(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

// Start
init();
