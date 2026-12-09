const API_URL = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:3000/api'
    : '/api';
const OCR_SCAN_URL = (window.location.protocol === 'file:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:3000/api/ocr/scan'
    : '/api/ocr/scan';
const MAX_SCAN_FILE_BYTES = 4 * 1024 * 1024; // Match the server hard limit
const PDFJS_CDN_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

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
let scannedBills = loadScannedBills();
let pendingScanImages = [];
let activeReviewBill = null;
let scanSelectedMonth = 0;
let scanSelectedDay = 1;
let webcamStream = null;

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
    setupScanListeners();
    renderScannedBills();
    renderDashboardOverview();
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
    const backup = { version: 1, exportedAt: new Date().toISOString(), catalog: items, templates: savedTemplates, scannedBills };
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
        if (Array.isArray(backup.scannedBills)) {
            scannedBills = backup.scannedBills;
            persistScannedBills();
        }
        saveLocalCatalog();
        persistTemplates();
        renderTemplateLibrary();
        renderScannedBills();
        renderDashboardOverview();
        alert('Local catalog and templates restored.');
    } catch (error) {
        alert(error.message || 'Could not read that backup file.');
    } finally {
        event.target.value = '';
    }
}

function populateMonthOptions() {
    const names = Array.from({ length: 12 }, (_, index) => new Date(2024, index, 1).toLocaleString('en-US', { month: 'long' }));
    const optionsHtml = names.map((name, index) => `<option value="${index + 1}">${name}</option>`).join('');
    billingStartMonthInput.innerHTML = optionsHtml;
    billingStartMonthInput.value = String(new Date().getMonth() + 1);
    billingStartYearInput.value = String(new Date().getFullYear());

    const scanStartMonth = document.getElementById('scan-start-month');
    const scanStartYear = document.getElementById('scan-start-year');
    if (scanStartMonth && scanStartYear) {
        scanStartMonth.innerHTML = optionsHtml;
        scanStartMonth.value = String(new Date().getMonth() + 1);
        scanStartYear.value = String(new Date().getFullYear());
    }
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
    } else if (viewId === 'scanned-view') {
        renderScannedBills();
    } else if (viewId === 'dashboard-view') {
        renderDashboardOverview();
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
        renderDashboardOverview();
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
    renderDashboardOverview();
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

// --- OCR Bill Scanning & Scanned Bills ---

function loadScannedBills() {
    try {
        const raw = JSON.parse(localStorage.getItem('billify_scanned_bills') || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch (err) {
        return [];
    }
}

function persistScannedBills() {
    try {
        localStorage.setItem('billify_scanned_bills', JSON.stringify(scannedBills));
        return true;
    } catch (err) {
        const isQuota = err && (err.name === 'QuotaExceededError' || err.code === 22);
        alert(isQuota
            ? 'Browser storage is full. Please delete old scanned bills or export a backup first.'
            : 'Could not save scanned bills to local storage.');
        return false;
    }
}

function setupScanListeners() {
    document.getElementById('dashboard-scan-btn').addEventListener('click', () => openScanModal());
    document.getElementById('header-scan-btn').addEventListener('click', () => openScanModal());
    document.getElementById('open-scan-modal-btn').addEventListener('click', () => openScanModal());
    document.getElementById('empty-scan-bill-btn').addEventListener('click', () => openScanModal());
    document.getElementById('dash-view-scanned-btn').addEventListener('click', () => switchView('scanned-view'));
    document.getElementById('dash-view-templates-btn').addEventListener('click', () => switchView('templates-view'));
    document.getElementById('dash-recent-scanned').addEventListener('click', handleDashRecentScannedClick);
    document.getElementById('dash-recent-templates').addEventListener('click', handleDashRecentTemplatesClick);
    document.getElementById('scan-modal-close-btn').addEventListener('click', closeScanModal);
    document.getElementById('scan-modal-backdrop').addEventListener('click', closeScanModal);
    document.getElementById('scan-cancel-btn').addEventListener('click', closeScanModal);
    document.getElementById('review-discard-btn').addEventListener('click', closeScanModal);

    document.getElementById('scan-take-photo-btn').addEventListener('click', handleTakePhotoClick);
    document.getElementById('scan-upload-file-btn').addEventListener('click', () => {
        stopWebcam();
        document.getElementById('scan-file-input').click();
    });
    document.getElementById('scan-camera-input').addEventListener('change', (e) => handleSelectedFiles(e.target.files, e.target));
    document.getElementById('scan-file-input').addEventListener('change', (e) => handleSelectedFiles(e.target.files, e.target));

    document.getElementById('webcam-capture-btn').addEventListener('click', captureWebcamPhoto);
    document.getElementById('webcam-retake-btn').addEventListener('click', retakeWebcamPhoto);
    document.getElementById('webcam-close-btn').addEventListener('click', stopWebcam);
    document.getElementById('scan-submit-btn').addEventListener('click', submitScan);

    document.getElementById('review-add-row-btn').addEventListener('click', addReviewRow);
    document.getElementById('scan-generate-days-btn').addEventListener('click', generateScanDays);
    document.getElementById('scan-entry-month').addEventListener('change', changeScanMonth);
    document.getElementById('scan-entry-day').addEventListener('change', changeScanDay);
    document.getElementById('review-items-body').addEventListener('input', handleReviewTableInput);
    document.getElementById('review-items-body').addEventListener('change', handleReviewTableChange);
    document.getElementById('review-items-body').addEventListener('click', handleReviewTableClick);
    document.getElementById('review-tax').addEventListener('input', recalcReviewTotalsFromSummary);
    document.getElementById('review-subtotal').addEventListener('input', recalcReviewTotalsFromSummary);
    document.getElementById('review-print-btn').addEventListener('click', () => {
        if (activeReviewBill) printScannedBill(buildSavedScannedBillSnapshot(activeReviewBill.status || 'draft'));
    });
    document.getElementById('review-export-btn').addEventListener('click', () => {
        if (activeReviewBill) exportScannedBillCSV(buildSavedScannedBillSnapshot(activeReviewBill.status || 'draft'));
    });
    document.getElementById('review-save-draft-btn').addEventListener('click', () => saveReviewedBill('draft'));
    document.getElementById('review-confirm-btn').addEventListener('click', () => saveReviewedBill('confirmed'));

    document.getElementById('scanned-bills-list').addEventListener('click', handleScannedBillsListClick);
}

function isMobileDevice() {
    return window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function openScanModal(existingBill = null) {
    resetScanModalState();
    document.getElementById('scan-bill-modal').classList.remove('hidden');

    if (existingBill) {
        activeReviewBill = JSON.parse(JSON.stringify(existingBill));
        showReviewStep();
    } else {
        document.getElementById('scan-modal-title').textContent = 'Scan a Bill';
        document.getElementById('scan-upload-step').classList.remove('hidden');
        document.getElementById('scan-review-step').classList.add('hidden');
    }
}

function closeScanModal() {
    stopWebcam();
    clearPendingScanImages();
    activeReviewBill = null;
    document.getElementById('scan-bill-modal').classList.add('hidden');
}

function resetScanModalState() {
    stopWebcam();
    clearPendingScanImages();
    setScanBanner('scan-info-banner', '');
    setScanBanner('scan-error-banner', '');
    setScanProgress(false);
    document.getElementById('scan-submit-btn').classList.add('hidden');
    document.getElementById('scan-preview-grid').classList.add('hidden');
    document.getElementById('scan-preview-grid').innerHTML = '';
}

function clearPendingScanImages() {
    pendingScanImages.forEach(entry => {
        if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    });
    pendingScanImages = [];
}

function setScanBanner(id, message, isHtml = false) {
    const el = document.getElementById(id);
    if (!message) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }
    if (isHtml) el.innerHTML = message;
    else el.textContent = message;
    el.classList.remove('hidden');
}

function setScanProgress(active, text = 'Reading your bill...') {
    const el = document.getElementById('scan-progress');
    document.getElementById('scan-progress-text').textContent = text;
    el.classList.toggle('hidden', !active);
    document.getElementById('scan-submit-btn').disabled = active;
}

async function handleTakePhotoClick() {
    setScanBanner('scan-error-banner', '');
    if (isMobileDevice()) {
        document.getElementById('scan-camera-input').click();
        return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setScanBanner('scan-error-banner', 'Camera is not available in this browser. Please use "Upload Image / PDF" instead.');
        return;
    }

    try {
        stopWebcam();
        webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const video = document.getElementById('webcam-video');
        video.srcObject = webcamStream;
        video.classList.remove('hidden');
        document.getElementById('webcam-canvas').classList.add('hidden');
        document.getElementById('webcam-capture-btn').classList.remove('hidden');
        document.getElementById('webcam-retake-btn').classList.add('hidden');
        document.getElementById('webcam-capture-box').classList.remove('hidden');
    } catch (err) {
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
        setScanBanner('scan-error-banner', denied
            ? 'Camera permission was denied. Please allow camera access in your browser settings or use "Upload Image / PDF".'
            : 'Could not access webcam. Please use "Upload Image / PDF" instead.');
    }
}

function stopWebcam() {
    if (webcamStream) {
        webcamStream.getTracks().forEach(track => track.stop());
        webcamStream = null;
    }
    const video = document.getElementById('webcam-video');
    if (video) video.srcObject = null;
    const box = document.getElementById('webcam-capture-box');
    if (box) box.classList.add('hidden');
}

async function captureWebcamPhoto() {
    const video = document.getElementById('webcam-video');
    const canvas = document.getElementById('webcam-canvas');
    if (!video.videoWidth || !video.videoHeight) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) return;

    const compressed = await compressImageBlob(blob);
    clearPendingScanImages();
    pendingScanImages.push({
        blob: compressed,
        filename: 'camera_bill.jpg',
        previewUrl: URL.createObjectURL(compressed)
    });

    stopWebcam();
    renderScanPreviews();
}

function retakeWebcamPhoto() {
    handleTakePhotoClick();
}

async function handleSelectedFiles(fileList, inputEl) {
    const files = Array.from(fileList || []);
    if (inputEl) inputEl.value = '';
    if (!files.length) return;

    setScanBanner('scan-error-banner', '');
    setScanBanner('scan-info-banner', '');
    clearPendingScanImages();

    for (const file of files) {
        if (file.size > MAX_SCAN_FILE_BYTES) {
            setScanBanner('scan-error-banner', `"${file.name}" exceeds the 4 MB maximum file size.`);
            return;
        }
    }

    const pdfFiles = files.filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    const imageFiles = files.filter(f => f.type.startsWith('image/'));

    if (pdfFiles.length > 0 && imageFiles.length > 0) {
        setScanBanner('scan-error-banner', 'Please upload either a PDF or image files, not both at once.');
        return;
    }

    try {
        setScanProgress(true, 'Preparing bill images...');

        if (pdfFiles.length > 0) {
            const pdfFile = pdfFiles[0];
            if (pdfFiles.length > 1) {
                setScanBanner('scan-info-banner', 'Only the first PDF file was loaded (max 3 pages per scan).');
            }
            const { images, totalPages } = await renderPdfToImages(pdfFile);
            images.forEach((blob, idx) => {
                pendingScanImages.push({
                    blob,
                    filename: `page_${idx + 1}.jpg`,
                    previewUrl: URL.createObjectURL(blob)
                });
            });
            if (totalPages > 3) {
                setScanBanner('scan-info-banner', `This PDF has ${totalPages} pages. Only the first 3 pages were prepared for scanning.`);
            }
        } else {
            const limited = imageFiles.slice(0, 3);
            if (imageFiles.length > 3) {
                setScanBanner('scan-info-banner', 'Maximum 3 images per scan. Only the first 3 were selected.');
            }
            for (let i = 0; i < limited.length; i++) {
                const compressed = await compressImageBlob(limited[i]);
                pendingScanImages.push({
                    blob: compressed,
                    filename: `bill_${i + 1}.jpg`,
                    previewUrl: URL.createObjectURL(compressed)
                });
            }
        }

        renderScanPreviews();
    } catch (err) {
        clearPendingScanImages();
        setScanBanner('scan-error-banner', err.message || 'Could not process the selected file.');
    } finally {
        setScanProgress(false);
    }
}

function renderScanPreviews() {
    const grid = document.getElementById('scan-preview-grid');
    const submitBtn = document.getElementById('scan-submit-btn');

    if (!pendingScanImages.length) {
        grid.classList.add('hidden');
        grid.innerHTML = '';
        submitBtn.classList.add('hidden');
        return;
    }

    grid.innerHTML = pendingScanImages.map((img, idx) => `
        <div class="scan-preview-item">
            <img src="${img.previewUrl}" alt="Bill preview ${idx + 1}">
            <span>Page ${idx + 1} (${Math.round(img.blob.size / 1024)} KB)</span>
        </div>
    `).join('');
    grid.classList.remove('hidden');
    submitBtn.classList.remove('hidden');
}

async function compressImageBlob(fileOrBlob) {
    const bitmap = await loadImageForCanvas(fileOrBlob);
    const maxSide = 2000;
    let { width, height } = bitmap;

    if (width > maxSide || height > maxSide) {
        if (width >= height) {
            height = Math.round((height / width) * maxSide);
            width = maxSide;
        } else {
            width = Math.round((width / height) * maxSide);
            height = maxSide;
        }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (typeof bitmap.close === 'function') bitmap.close();

    let quality = 0.8;
    let jpegBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    while (jpegBlob && jpegBlob.size > 1.2 * 1024 * 1024 && quality > 0.5) {
        quality -= 0.1;
        jpegBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    }
    if (!jpegBlob) throw new Error('Failed to compress image.');
    return jpegBlob;
}

function loadImageForCanvas(fileOrBlob) {
    if (typeof createImageBitmap === 'function') {
        return createImageBitmap(fileOrBlob);
    }
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(fileOrBlob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Unsupported or corrupted image file.'));
        };
        img.src = url;
    });
}

function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (navigator.onLine === false) {
        return Promise.reject(new Error('PDF rendering requires an internet connection to load the PDF viewer.'));
    }
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = PDFJS_CDN_URL;
        script.onload = () => {
            if (!window.pdfjsLib) {
                reject(new Error('Could not initialize PDF reader.'));
                return;
            }
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
            resolve(window.pdfjsLib);
        };
        script.onerror = () => reject(new Error('Failed to load PDF reader. Check your internet connection.'));
        document.head.appendChild(script);
    });
}

async function renderPdfToImages(pdfFile) {
    const pdfjsLib = await loadPdfJs();
    const arrayBuffer = await pdfFile.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages;
    const pagesToRender = Math.min(totalPages, 3);
    const images = [];

    for (let pageNum = 1; pageNum <= pagesToRender; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const maxDim = Math.max(baseViewport.width, baseViewport.height);
        const scale = Math.min(2, 2000 / maxDim);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;

        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        if (blob) images.push(await compressImageBlob(blob));
    }

    if (!images.length) throw new Error('No pages could be rendered from this PDF.');
    return { images, totalPages };
}

async function submitScan() {
    if (!pendingScanImages.length) return;
    setScanBanner('scan-error-banner', '');

    if (navigator.onLine === false) {
        setScanBanner('scan-error-banner', 'Bill scanning requires an internet connection. The rest of Billify still works offline.');
        return;
    }

    const totalSize = pendingScanImages.reduce((sum, img) => sum + img.blob.size, 0);
    if (totalSize > 3.9 * 1024 * 1024) {
        setScanBanner('scan-error-banner', 'Compressed images are still over 4 MB total. Please upload fewer pages.');
        return;
    }

    const formData = new FormData();
    pendingScanImages.forEach(img => formData.append('images', img.blob, img.filename));

    try {
        setScanProgress(true, 'Reading your bill...');
        const response = await fetch(OCR_SCAN_URL, { method: 'POST', body: formData });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || `Scan failed (HTTP ${response.status}).`);
        }

        activeReviewBill = buildDraftFromOcr(data);
        clearPendingScanImages();
        showReviewStep();
    } catch (err) {
        const isNetworkError = err instanceof TypeError || /failed to fetch|networkerror/i.test(err.message || '');
        setScanBanner('scan-error-banner', isNetworkError
            ? 'Could not reach the scanning server. Scanning needs internet (and the local server running if on localhost), while the rest of Billify works offline.'
            : (err.message || 'Could not scan this bill.'));
    } finally {
        setScanProgress(false);
    }
}

function buildDraftFromOcr(ocrData) {
    const matcher = window.BillifyMatcher;
    const billDate = ocrData.date || new Date().toISOString().slice(0, 10);
    const [yStr, mStr, dStr] = billDate.split('-');
    const startYear = Number(yStr) || new Date().getFullYear();
    const startMonth = Number(mStr) || (new Date().getMonth() + 1);
    const startDay = Number(dStr) || 1;
    const period = { monthCount: 1, startMonth, startYear };
    const dateKey = `${startYear}-${String(startMonth).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
    const dayQuantities = {};

    const mappedItems = (Array.isArray(ocrData.items) ? ocrData.items : []).map((item, idx) => {
        const match = matcher ? matcher.matchCatalogItem(item.name, items) : { matchedItem: null, score: 0, status: 'new' };
        const rowId = `row_${Date.now()}_${idx}`;
        const qty = item.qty !== null && item.qty !== undefined ? Number(item.qty) : 1;
        const unitPrice = item.unitPrice !== null && item.unitPrice !== undefined ? Number(item.unitPrice) : 0;
        dayQuantities[rowId] = qty;
        return {
            rowId,
            name: String(item.name || ''),
            qty,
            unitPrice,
            lineTotal: item.lineTotal !== null && item.lineTotal !== undefined ? Number(item.lineTotal) : (qty * unitPrice),
            confidence: typeof item.confidence === 'number' ? item.confidence : 0.5,
            matchedItemId: match.matchedItem ? String(match.matchedItem._id) : null,
            matchedName: match.matchedItem ? match.matchedItem.name : null,
            matchScore: match.score || 0
        };
    });

    return {
        id: `scan_${Date.now()}`,
        status: 'draft',
        vendor: ocrData.vendor || '',
        date: billDate,
        currency: 'INR',
        period,
        entries: { [dateKey]: dayQuantities },
        items: mappedItems,
        subtotal: ocrData.subtotal !== null && ocrData.subtotal !== undefined ? Number(ocrData.subtotal) : null,
        tax: ocrData.tax !== null && ocrData.tax !== undefined ? Number(ocrData.tax) : 0,
        total: ocrData.total !== null && ocrData.total !== undefined ? Number(ocrData.total) : null,
        handwritten: Boolean(ocrData.handwritten),
        confidence: typeof ocrData.confidence === 'number' ? ocrData.confidence : 0.8,
        warnings: Array.isArray(ocrData.warnings) ? ocrData.warnings : [],
        updatedAt: new Date().toISOString()
    };
}

function ensureScannedBillPeriod(bill) {
    if (!bill.entries || typeof bill.entries !== 'object') bill.entries = {};
    if (!bill.period) {
        const refDate = bill.date || new Date().toISOString().slice(0, 10);
        const [yStr, mStr, dStr] = refDate.split('-');
        const startYear = Number(yStr) || new Date().getFullYear();
        const startMonth = Number(mStr) || (new Date().getMonth() + 1);
        const startDay = Number(dStr) || 1;
        bill.period = { monthCount: 1, startMonth, startYear };
        const dateKey = `${startYear}-${String(startMonth).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
        if (!Object.keys(bill.entries).length) {
            bill.entries[dateKey] = Object.fromEntries((bill.items || []).map(it => [String(it.rowId), Number(it.qty) || 0]));
        }
    }
    (bill.items || []).forEach((it, idx) => {
        if (!it.rowId) it.rowId = `row_${Date.now()}_${idx}`;
    });
}

function getSelectedScanMonth() {
    if (!activeReviewBill || !activeReviewBill.period) return null;
    return getBillingMonths(activeReviewBill.period)[scanSelectedMonth];
}

function getActiveScanDateKey() {
    const month = getSelectedScanMonth();
    if (!month) return null;
    return `${month.year}-${String(month.month).padStart(2, '0')}-${String(scanSelectedDay).padStart(2, '0')}`;
}

function renderScanDateSelectors() {
    if (!activeReviewBill || !activeReviewBill.period) return;
    const months = getBillingMonths(activeReviewBill.period);
    const monthSel = document.getElementById('scan-entry-month');
    const daySel = document.getElementById('scan-entry-day');
    scanSelectedMonth = Math.min(scanSelectedMonth, Math.max(0, months.length - 1));
    monthSel.innerHTML = months.map((m, idx) => `<option value="${idx}">${m.name} ${m.year}</option>`).join('');
    monthSel.value = String(scanSelectedMonth);

    const month = getSelectedScanMonth();
    if (!month) return;
    daySel.innerHTML = Array.from({ length: month.days }, (_, idx) => `<option value="${idx + 1}">Day ${idx + 1}</option>`).join('');
    scanSelectedDay = Math.min(Math.max(1, scanSelectedDay), month.days);
    daySel.value = String(scanSelectedDay);

    document.getElementById('scan-period-summary').textContent = `${months.length} ${months.length === 1 ? 'month' : 'months'} · ${months.reduce((s, v) => s + v.days, 0)} daily entry days`;
    document.getElementById('scan-entry-date').textContent = `${month.name} ${scanSelectedDay}, ${month.year}`;
}

function generateScanDays() {
    if (!activeReviewBill) return;
    const monthCount = Math.floor(Number(document.getElementById('scan-month-count').value));
    const startMonth = Number(document.getElementById('scan-start-month').value);
    const startYear = Math.floor(Number(document.getElementById('scan-start-year').value));
    if (!Number.isInteger(monthCount) || monthCount < 1 || monthCount > 36 || !Number.isInteger(startYear) || startYear < 1900 || startYear > 9999) {
        alert('Enter a valid month count (1–36) and year.');
        return;
    }
    activeReviewBill.period = { monthCount, startMonth, startYear };
    scanSelectedMonth = 0;
    scanSelectedDay = 1;
    renderScanDateSelectors();
    renderReviewItems();
    recalcReviewTotalsFromItems();
}

function changeScanMonth() {
    scanSelectedMonth = Number(document.getElementById('scan-entry-month').value);
    scanSelectedDay = 1;
    renderScanDateSelectors();
    renderReviewItems();
}

function changeScanDay() {
    scanSelectedDay = Number(document.getElementById('scan-entry-day').value);
    renderScanDateSelectors();
    renderReviewItems();
}

function showReviewStep() {
    if (!activeReviewBill) return;
    ensureScannedBillPeriod(activeReviewBill);

    document.getElementById('scan-modal-title').textContent = activeReviewBill.status === 'confirmed'
        ? 'Edit Scanned Bill'
        : 'Review Scanned Bill (Draft)';
    document.getElementById('scan-upload-step').classList.add('hidden');
    document.getElementById('scan-review-step').classList.remove('hidden');

    document.getElementById('review-handwritten-banner').classList.toggle('hidden', !activeReviewBill.handwritten);

    const warnings = (activeReviewBill.warnings || []).filter(w => !/handwritten/i.test(w));
    if (warnings.length) {
        const listHtml = `<strong>Please review:</strong><ul>${warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`;
        setScanBanner('review-warnings-banner', listHtml, true);
    } else {
        setScanBanner('review-warnings-banner', '');
    }

    document.getElementById('review-vendor').value = activeReviewBill.vendor || '';
    document.getElementById('review-date').value = activeReviewBill.date || '';

    document.getElementById('scan-month-count').value = String(activeReviewBill.period.monthCount);
    document.getElementById('scan-start-month').value = String(activeReviewBill.period.startMonth);
    document.getElementById('scan-start-year').value = String(activeReviewBill.period.startYear);

    // Jump to the bill's date inside the period if present
    const [, , dStr] = String(activeReviewBill.date || '').split('-');
    scanSelectedMonth = 0;
    scanSelectedDay = Number(dStr) || 1;
    renderScanDateSelectors();

    const periodSub = computeScanPeriodSubtotal();
    const initialSub = activeReviewBill.subtotal !== null ? activeReviewBill.subtotal : periodSub;
    document.getElementById('review-subtotal').value = initialSub.toFixed(2);
    document.getElementById('review-tax').value = (Number(activeReviewBill.tax) || 0).toFixed(2);
    const initialTotal = activeReviewBill.total !== null ? activeReviewBill.total : (initialSub + (Number(activeReviewBill.tax) || 0));
    document.getElementById('review-total').value = initialTotal.toFixed(2);

    renderReviewItems();
}

function renderReviewItems() {
    const tbody = document.getElementById('review-items-body');
    const catalogOptions = items.map(cat => `<option value="${escapeHtml(String(cat._id))}">${escapeHtml(cat.name)} (₹${Number(cat.price).toFixed(2)})</option>`).join('');
    const dateKey = getActiveScanDateKey() || '';
    const dayEntries = (activeReviewBill.entries && activeReviewBill.entries[dateKey]) || {};

    tbody.innerHTML = activeReviewBill.items.map((item, idx) => {
        const lowConf = item.confidence < 0.65;
        const confClass = lowConf ? 'low-confidence' : '';
        const isMatched = Boolean(item.matchedItemId);
        const dayQty = Number(dayEntries[String(item.rowId)]) || 0;
        const daySubtotal = Math.round(dayQty * (Number(item.unitPrice) || 0) * 100) / 100;

        const catalogRow = isMatched
            ? `<div class="item-catalog-row">
                    <span class="match-badge matched">✓ In catalog: ${escapeHtml(item.matchedName || 'Saved')}</span>
                    <button type="button" class="text-link-btn" data-action="unlink-catalog">Unlink</button>
               </div>`
            : `<div class="item-catalog-row">
                    <span class="match-badge new">New item</span>
                    <button type="button" class="text-link-btn" data-action="add-catalog">+ Save to catalog</button>
                    ${items.length ? `<select class="review-match-select" aria-label="Link to existing catalog item"><option value="">Link existing…</option>${catalogOptions}</select>` : ''}
               </div>`;

        return `<tr data-index="${idx}">
            <td class="col-review-item">
                <input type="text" class="review-item-name ${confClass}" value="${escapeHtml(item.name)}" placeholder="Item name">
                ${catalogRow}
            </td>
            <td class="col-review-price"><input type="number" class="review-item-price ${confClass}" min="0" step="0.01" value="${Number(item.unitPrice) || 0}"></td>
            <td class="col-review-qty"><input type="number" class="review-item-qty ${confClass}" min="0" step="any" value="${dayQty}"></td>
            <td class="col-review-total"><input type="number" class="review-item-total ${confClass}" min="0" step="0.01" value="${daySubtotal.toFixed(2)}"></td>
            <td class="col-review-action text-center"><button type="button" class="btn-danger-icon" data-action="remove-row" title="Remove row">×</button></td>
        </tr>`;
    }).join('');
}

function addReviewRow() {
    if (!activeReviewBill) return;
    const rowId = `row_${Date.now()}`;
    const dateKey = getActiveScanDateKey();
    if (dateKey) {
        if (!activeReviewBill.entries[dateKey]) activeReviewBill.entries[dateKey] = {};
        activeReviewBill.entries[dateKey][rowId] = 1;
    }
    activeReviewBill.items.push({
        rowId,
        name: '',
        qty: 1,
        unitPrice: 0,
        lineTotal: 0,
        confidence: 1,
        matchedItemId: null,
        matchedName: null,
        matchScore: 0
    });
    renderReviewItems();
    recalcReviewTotalsFromItems();
}

function handleReviewTableInput(event) {
    const tr = event.target.closest('tr');
    if (!tr || !activeReviewBill) return;
    const idx = Number(tr.dataset.index);
    const item = activeReviewBill.items[idx];
    if (!item) return;

    const dateKey = getActiveScanDateKey();

    if (event.target.classList.contains('review-item-name')) {
        item.name = event.target.value;
    } else if (event.target.classList.contains('review-item-qty') || event.target.classList.contains('review-item-price')) {
        const qty = Number(tr.querySelector('.review-item-qty').value) || 0;
        const unitPrice = Number(tr.querySelector('.review-item-price').value) || 0;
        item.unitPrice = unitPrice;
        if (dateKey) {
            if (!activeReviewBill.entries[dateKey]) activeReviewBill.entries[dateKey] = {};
            activeReviewBill.entries[dateKey][String(item.rowId)] = qty;
        }
        const dayTotal = Math.round(qty * unitPrice * 100) / 100;
        tr.querySelector('.review-item-total').value = dayTotal.toFixed(2);
        recalcReviewTotalsFromItems();
    } else if (event.target.classList.contains('review-item-total')) {
        const lineTotal = Number(event.target.value) || 0;
        const qty = Number(tr.querySelector('.review-item-qty').value) || 0;
        if (qty > 0) {
            item.unitPrice = Math.round((lineTotal / qty) * 100) / 100;
            tr.querySelector('.review-item-price').value = item.unitPrice;
        }
        recalcReviewTotalsFromItems();
    }
}

function handleReviewTableChange(event) {
    if (!event.target.classList.contains('review-match-select') || !activeReviewBill) return;
    const tr = event.target.closest('tr');
    const idx = Number(tr.dataset.index);
    const selectedId = event.target.value;
    const catItem = items.find(c => String(c._id) === selectedId);

    activeReviewBill.items[idx].matchedItemId = catItem ? String(catItem._id) : null;
    activeReviewBill.items[idx].matchedName = catItem ? catItem.name : null;
    renderReviewItems();
}

function handleReviewTableClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn || !activeReviewBill) return;
    const tr = btn.closest('tr');
    const idx = Number(tr.dataset.index);

    if (btn.dataset.action === 'remove-row') {
        activeReviewBill.items.splice(idx, 1);
        renderReviewItems();
        recalcReviewTotalsFromItems();
    } else if (btn.dataset.action === 'unlink-catalog') {
        activeReviewBill.items[idx].matchedItemId = null;
        activeReviewBill.items[idx].matchedName = null;
        renderReviewItems();
    } else if (btn.dataset.action === 'add-catalog') {
        const item = activeReviewBill.items[idx];
        const cleanName = (item.name || '').trim();
        if (!cleanName) {
            alert('Please enter an item name before adding it to your catalog.');
            return;
        }
        const newId = `scan_cat_${Date.now()}_${idx}`;
        rememberLocalCatalogItem({ itemId: newId, name: cleanName, price: Number(item.unitPrice) || 0 });
        totalItemsCountDisplay.textContent = `${items.length} Items`;
        renderTable();
        item.matchedItemId = newId;
        item.matchedName = cleanName;
        renderReviewItems();
        renderDashboardOverview();
    }
}

function getAggregatedScannedLines(bill) {
    if (!bill.period || !bill.entries || !Object.keys(bill.entries).length) {
        return (bill.items || []).map(it => ({
            ...it,
            qty: Number(it.qty) || 0,
            unitPrice: Number(it.unitPrice) || 0,
            lineTotal: Number(it.lineTotal) || ((Number(it.qty) || 0) * (Number(it.unitPrice) || 0))
        }));
    }
    const entries = getEntriesForPeriod(bill.period, bill.entries);
    const qtyByRow = {};
    Object.values(entries).forEach(dayMap => {
        Object.entries(dayMap || {}).forEach(([rowId, qty]) => {
            qtyByRow[rowId] = (qtyByRow[rowId] || 0) + (Number(qty) || 0);
        });
    });
    return (bill.items || []).map(it => {
        const qty = qtyByRow[String(it.rowId)] || 0;
        const unitPrice = Number(it.unitPrice) || 0;
        return {
            ...it,
            qty,
            unitPrice,
            lineTotal: Math.round(qty * unitPrice * 100) / 100
        };
    });
}

function computeScanPeriodSubtotal() {
    if (!activeReviewBill) return 0;
    return getAggregatedScannedLines(activeReviewBill).reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0);
}

function recalcReviewTotalsFromItems() {
    if (!activeReviewBill) return;
    const sub = computeScanPeriodSubtotal();
    const tax = Number(document.getElementById('review-tax').value) || 0;
    document.getElementById('review-subtotal').value = sub.toFixed(2);
    document.getElementById('review-total').value = (sub + tax).toFixed(2);
}

function recalcReviewTotalsFromSummary() {
    const sub = Number(document.getElementById('review-subtotal').value) || 0;
    const tax = Number(document.getElementById('review-tax').value) || 0;
    document.getElementById('review-total').value = (sub + tax).toFixed(2);
}

function buildSavedScannedBillSnapshot(status) {
    const vendor = document.getElementById('review-vendor').value.trim();
    const date = document.getElementById('review-date').value;
    const subtotal = Number(document.getElementById('review-subtotal').value) || 0;
    const tax = Number(document.getElementById('review-tax').value) || 0;
    const total = Number(document.getElementById('review-total').value) || 0;
    const filteredEntries = activeReviewBill.period ? getEntriesForPeriod(activeReviewBill.period, activeReviewBill.entries || {}) : {};
    const aggregatedItems = getAggregatedScannedLines({ ...activeReviewBill, entries: filteredEntries });

    return {
        ...activeReviewBill,
        status,
        vendor: vendor || 'Unknown Vendor',
        date: date || new Date().toISOString().slice(0, 10),
        entries: filteredEntries,
        items: aggregatedItems,
        subtotal: Math.round(subtotal * 100) / 100,
        tax: Math.round(tax * 100) / 100,
        total: Math.round(total * 100) / 100,
        updatedAt: new Date().toISOString(),
        confirmedAt: status === 'confirmed' ? new Date().toISOString() : activeReviewBill.confirmedAt || null
    };
}

function saveReviewedBill(status) {
    if (!activeReviewBill) return;
    if (status === 'confirmed' && activeReviewBill.items.length === 0) {
        alert('Add at least one item before confirming this bill.');
        return;
    }

    const saved = buildSavedScannedBillSnapshot(status);

    const existingIdx = scannedBills.findIndex(b => b.id === saved.id);
    if (existingIdx >= 0) scannedBills[existingIdx] = saved;
    else scannedBills.unshift(saved);

    if (!persistScannedBills()) return;

    closeScanModal();
    renderScannedBills();
    renderDashboardOverview();
    switchView('scanned-view');
}

function renderScannedBills() {
    const list = document.getElementById('scanned-bills-list');
    const empty = document.getElementById('scanned-bills-empty');
    const countEl = document.getElementById('scanned-count');
    if (!list || !empty || !countEl) return;

    countEl.textContent = `${scannedBills.length} ${scannedBills.length === 1 ? 'bill' : 'bills'}`;
    empty.classList.toggle('hidden', scannedBills.length > 0);

    list.innerHTML = scannedBills.map(bill => {
        const preview = (bill.items || []).slice(0, 3).map(i => escapeHtml(i.name)).join(', ');
        const extra = Math.max(0, (bill.items || []).length - 3);
        const statusLabel = bill.status === 'confirmed' ? 'Confirmed' : 'Draft';
        const statusClass = bill.status === 'confirmed' ? 'confirmed' : 'draft';

        return `<article class="template-card">
            <div class="template-card-top">
                <span class="status-pill ${statusClass}">${statusLabel}</span>
                <button type="button" class="template-delete" data-action="delete" data-id="${escapeHtml(bill.id)}" aria-label="Delete bill">×</button>
            </div>
            <h4>${escapeHtml(bill.vendor || 'Unknown Vendor')}</h4>
            <p class="template-preview">${preview || 'No items'}${extra ? ` +${extra} more` : ''}</p>
            <div class="template-card-meta">
                <span>${escapeHtml(bill.date || '--')} · ${(bill.items || []).length} items</span>
                <strong>₹${(Number(bill.total) || 0).toFixed(2)}</strong>
            </div>
            <div class="template-card-actions">
                <button type="button" class="btn btn-primary" data-action="edit" data-id="${escapeHtml(bill.id)}">${bill.status === 'draft' ? 'Review & Confirm' : 'Edit'}</button>
                <button type="button" class="btn btn-outline" data-action="print" data-id="${escapeHtml(bill.id)}">Print</button>
                <button type="button" class="btn btn-outline" data-action="csv" data-id="${escapeHtml(bill.id)}">CSV</button>
            </div>
        </article>`;
    }).join('');
}

function handleScannedBillsListClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const bill = scannedBills.find(b => b.id === btn.dataset.id);
    if (!bill) return;

    const action = btn.dataset.action;
    if (action === 'edit') {
        openScanModal(bill);
    } else if (action === 'delete') {
        if (!confirm(`Delete scanned bill from "${bill.vendor || 'Unknown Vendor'}"?`)) return;
        scannedBills = scannedBills.filter(b => b.id !== bill.id);
        persistScannedBills();
        renderScannedBills();
        renderDashboardOverview();
    } else if (action === 'print') {
        printScannedBill(bill);
    } else if (action === 'csv') {
        exportScannedBillCSV(bill);
    }
}

function printScannedBill(bill) {
    const lines = getAggregatedScannedLines(bill).filter(line => Number(line.qty) > 0 || Number(line.lineTotal) !== 0);
    const months = bill.period ? getBillingMonths(bill.period) : [];
    const periodLabel = months.length
        ? `${months[0].name} ${months[0].year}${months.length > 1 ? ` – ${months[months.length - 1].name} ${months[months.length - 1].year}` : ''}`
        : (bill.date || '');
    document.getElementById('print-month-title').textContent = `${bill.vendor || 'Scanned Bill'} · ${periodLabel} (${bill.status === 'confirmed' ? 'Confirmed' : 'Draft'})`;
    const printBody = document.getElementById('print-body');
    printBody.innerHTML = '';

    lines.forEach((line, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${index + 1}</td><td>${escapeHtml(line.name)}</td><td>₹${(Number(line.unitPrice) || 0).toFixed(2)}</td><td>${Number(line.qty) || 0}</td><td>₹${(Number(line.lineTotal) || 0).toFixed(2)}</td>`;
        printBody.appendChild(tr);
    });

    document.getElementById('print-grand-total').textContent = `₹${(Number(bill.total) || 0).toFixed(2)}`;
    window.print();
}

function renderDashboardOverview() {
    const confirmedBills = scannedBills.filter(b => b.status === 'confirmed');
    const draftBills = scannedBills.filter(b => b.status !== 'confirmed');
    const confirmedTotal = confirmedBills.reduce((sum, b) => sum + (Number(b.total) || 0), 0);

    const totalEl = document.getElementById('dash-scanned-total');
    const subEl = document.getElementById('dash-scanned-sub');
    const tplEl = document.getElementById('dash-templates-count');
    const catEl = document.getElementById('dash-catalog-count');

    if (totalEl) totalEl.textContent = `₹${confirmedTotal.toFixed(2)}`;
    if (subEl) subEl.textContent = `${confirmedBills.length} confirmed · ${draftBills.length} ${draftBills.length === 1 ? 'draft' : 'drafts'}`;
    if (tplEl) tplEl.textContent = String(savedTemplates.length);
    if (catEl) catEl.textContent = String(items.length);

    const recentScannedEl = document.getElementById('dash-recent-scanned');
    if (recentScannedEl) {
        const recent = scannedBills.slice(0, 4);
        if (!recent.length) {
            recentScannedEl.innerHTML = `<div class="recent-empty">
                <p>No bills scanned yet. Snap a receipt or upload a PDF to extract items automatically.</p>
                <button type="button" class="btn btn-secondary btn-sm" data-dash-action="new-scan">+ Scan first bill</button>
            </div>`;
        } else {
            recentScannedEl.innerHTML = recent.map(bill => {
                const isConf = bill.status === 'confirmed';
                return `<button type="button" class="recent-item-row" data-bill-id="${escapeHtml(bill.id)}">
                    <div class="recent-item-main">
                        <strong>${escapeHtml(bill.vendor || 'Unknown Vendor')}</strong>
                        <small>${escapeHtml(bill.date || '--')} · ${(bill.items || []).length} items</small>
                    </div>
                    <div class="recent-item-right">
                        <span class="status-pill ${isConf ? 'confirmed' : 'draft'}">${isConf ? 'Confirmed' : 'Draft'}</span>
                        <span class="recent-amount">₹${(Number(bill.total) || 0).toFixed(2)}</span>
                    </div>
                </button>`;
            }).join('');
        }
    }

    const recentTemplatesEl = document.getElementById('dash-recent-templates');
    if (recentTemplatesEl) {
        const recentTpls = savedTemplates.slice(0, 4);
        if (!recentTpls.length) {
            recentTemplatesEl.innerHTML = `<div class="recent-empty">
                <p>No saved templates yet. Create a manual rate sheet or daily billing template.</p>
                <button type="button" class="btn btn-secondary btn-sm" data-dash-action="new-template">+ Create template</button>
            </div>`;
        } else {
            recentTemplatesEl.innerHTML = recentTpls.map(tpl => {
                const lines = getAggregatedTemplateLines(tpl);
                const total = lines.reduce((sum, l) => sum + Number(l.subtotal || 0), 0);
                return `<button type="button" class="recent-item-row" data-template-id="${escapeHtml(tpl.id)}">
                    <div class="recent-item-main">
                        <strong>${escapeHtml(tpl.name)}</strong>
                        <small>${lines.length} ${lines.length === 1 ? 'item' : 'items'}</small>
                    </div>
                    <div class="recent-item-right">
                        <span class="recent-amount">₹${total.toFixed(2)}</span>
                    </div>
                </button>`;
            }).join('');
        }
    }
}

function handleDashRecentScannedClick(event) {
    const newBtn = event.target.closest('button[data-dash-action="new-scan"]');
    if (newBtn) {
        openScanModal();
        return;
    }
    const row = event.target.closest('button[data-bill-id]');
    if (!row) return;
    const bill = scannedBills.find(b => b.id === row.dataset.billId);
    if (bill) openScanModal(bill);
}

function handleDashRecentTemplatesClick(event) {
    const newBtn = event.target.closest('button[data-dash-action="new-template"]');
    if (newBtn) {
        switchView('templates-view');
        createTemplate();
        return;
    }
    const row = event.target.closest('button[data-template-id]');
    if (!row) return;
    const tpl = savedTemplates.find(t => t.id === row.dataset.templateId);
    if (tpl) {
        switchView('templates-view');
        openTemplate(tpl, true);
    }
}

function exportScannedBillCSV(bill) {
    let csv = 'Vendor,Date,Status,Item Name,Qty,Unit Price (INR),Line Total (INR)\n';
    const months = bill.period ? getBillingMonths(bill.period) : [];

    if (months.length && bill.entries && Object.keys(bill.entries).length) {
        months.forEach(month => {
            for (let day = 1; day <= month.days; day++) {
                const dateKey = `${month.year}-${String(month.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const dayMap = bill.entries[dateKey] || {};
                (bill.items || []).forEach(line => {
                    const qty = Number(dayMap[String(line.rowId)]) || 0;
                    if (!qty) return;
                    const unitPrice = Number(line.unitPrice) || 0;
                    const lineTotal = qty * unitPrice;
                    csv += `"${(bill.vendor || '').replace(/"/g, '""')}","${month.name} ${day}, ${month.year}","${bill.status}","${(line.name || '').replace(/"/g, '""')}",${qty},${unitPrice.toFixed(2)},${lineTotal.toFixed(2)}\n`;
                });
            }
        });
    } else {
        (bill.items || []).forEach(line => {
            csv += `"${(bill.vendor || '').replace(/"/g, '""')}","${bill.date || ''}","${bill.status}","${(line.name || '').replace(/"/g, '""')}",${Number(line.qty) || 0},${(Number(line.unitPrice) || 0).toFixed(2)},${(Number(line.lineTotal) || 0).toFixed(2)}\n`;
        });
    }

    csv += `,,,,,Subtotal:,${(Number(bill.subtotal) || 0).toFixed(2)}\n`;
    csv += `,,,,,Tax/GST:,${(Number(bill.tax) || 0).toFixed(2)}\n`;
    csv += `,,,,,Total:,${(Number(bill.total) || 0).toFixed(2)}\n`;

    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const safeName = (bill.vendor || 'scanned_bill').replace(/[^a-z0-9_-]+/gi, '_');
    link.download = `${safeName}_${bill.date || 'bill'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
}

// Start
init();
