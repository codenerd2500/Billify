const API_URL = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'http://localhost:3000'
    : '/api';

// Default catalog fallback in case backend server is not running
const DEFAULT_ITEMS = [
    { _id: 'item_1', name: 'Manager Coat', price: 75.0 },
    { _id: 'item_2', name: 'Manager Pant', price: 10.0 },
    { _id: 'item_3', name: 'Manager Shirt', price: 10.0 },
    { _id: 'item_4', name: 'Black Pant', price: 10.0 },
    { _id: 'item_5', name: 'Chef Coat', price: 10.0 },
    { _id: 'item_6', name: 'Chef Apron', price: 4.0 },
    { _id: 'item_7', name: 'Wrapping Sheet', price: 4.0 },
    { _id: 'item_8', name: 'UT Shirt', price: 6.0 },
    { _id: 'item_9', name: 'Jeans Pant', price: 10.0 },
    { _id: 'item_10', name: 'T-Shirt', price: 6.0 },
    { _id: 'item_11', name: 'Blue Shirt', price: 10.0 },
    { _id: 'item_12', name: 'Chef Pant', price: 10.0 }
];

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

// --- Initialization ---
async function init() {
    initDefaultMonthInput();
    setupEventListeners();
    setupTableEventDelegation();
    await fetchItems();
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
    try {
        const res = await fetch(`${API_URL}/items`, { signal: AbortSignal.timeout(4000) });
        if (res.ok) {
            items = await res.json();
            isServerConnected = true;
            setServerStatus(true, 'Server Connected');
        } else {
            throw new Error('Server returned error status');
        }
    } catch (err) {
        console.warn('Backend server disconnected. Running in Local Mode.', err);
        items = Array.from(DEFAULT_ITEMS);
        isServerConnected = false;
        setServerStatus(false, 'Offline (Demo Mode)');
    }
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

    let newItem = {
        _id: 'item_' + Date.now(),
        name,
        price
    };

    if (isServerConnected) {
        try {
            const res = await fetch(`${API_URL}/items`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, price })
            });
            if (res.ok) {
                const saved = await res.json();
                newItem._id = String(saved._id);
            }
        } catch (err) {
            console.error('Failed to add item to server', err);
        }
    }

    const id = String(newItem._id);
    items.push(newItem);
    dailyComposition.push({ itemId: id, qty: 0 });
    monthlyComposition[id] = 0;
    otherDaysComposition[id] = 0;
    savedTodayQuantities[id] = 0;

    totalItemsCountDisplay.textContent = `${items.length} Items`;
    closeModal();
    renderTable();
    updateMetrics();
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
