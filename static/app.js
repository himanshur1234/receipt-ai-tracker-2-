document.addEventListener('DOMContentLoaded', () => {
    // --- STATE ---
    let chatHistory = [];
    let currentRawText = "";
    let chartInstance = null;

    // --- ELEMENTS ---
    const tabs = document.querySelectorAll('.tab-btn');
    const panes = document.querySelectorAll('.tab-pane');
    
    const fileInput = document.getElementById('file-input');
    const dropZone = document.getElementById('drop-zone');
    const uploadResult = document.getElementById('upload-result');
    const previewImg = document.getElementById('preview-img');
    const statusBox = document.getElementById('status-box');
    const errorBox = document.getElementById('error-box');
    const parsedData = document.getElementById('parsed-data');
    const rawTextEl = document.getElementById('raw-text');

    const chatInput = document.getElementById('chat-input');
    const btnSendChat = document.getElementById('btn-send-chat');
    const chatMessages = document.getElementById('chat-messages');

    const historyTableBody = document.querySelector('#history-table tbody');
    const historyEmpty = document.getElementById('history-empty');

    const btnSave = document.getElementById('btn-save');
    const btnResetAgent = document.getElementById('btn-reset-agent');
    const btnClearChat = document.getElementById('btn-clear-chat');
    const btnWipeDb = document.getElementById('btn-wipe-db');

    // --- TABS ---
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            panes.forEach(p => p.classList.remove('active'));
            
            tab.classList.add('active');
            document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
        });
    });

    // --- UPLOAD ---
    dropZone.addEventListener('click', () => fileInput.click());
    
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--accent-color)';
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = 'var(--border)';
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--border)';
        if (e.dataTransfer.files.length) {
            handleFileUpload(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length) {
            handleFileUpload(e.target.files[0]);
        }
    });

    async function handleFileUpload(file) {
        // Preview
        const reader = new FileReader();
        reader.onload = (e) => previewImg.src = e.target.result;
        reader.readAsDataURL(file);

        // UI Reset
        uploadResult.classList.remove('hidden');
        parsedData.classList.add('hidden');
        errorBox.classList.add('hidden');
        statusBox.classList.remove('hidden');
        statusBox.innerHTML = '<div class="spinner"></div> Analyzing receipt with AI...';

        const formData = new FormData();
        formData.append('file', file);

        try {
            const res = await fetch('/api/upload', {
                method: 'POST',
                body: formData
            });
            const result = await res.json();
            
            currentRawText = result.raw_text;
            rawTextEl.textContent = currentRawText;

            if (result.success && result.data) {
                statusBox.classList.add('hidden');
                parsedData.classList.remove('hidden');
                
                document.getElementById('input-merchant').value = result.data.merchant || '';
                document.getElementById('input-date').value = result.data.date || '';
                document.getElementById('input-total').value = result.data.total || 0;
                document.getElementById('input-currency').value = result.data.currency || '₹';
                document.getElementById('input-category').value = result.data.category || 'Other';
            } else {
                statusBox.classList.add('hidden');
                errorBox.classList.remove('hidden');
                errorBox.textContent = result.error || 'Failed to parse receipt.';
            }
        } catch (err) {
            statusBox.classList.add('hidden');
            errorBox.classList.remove('hidden');
            errorBox.textContent = 'Server error during upload.';
        }
    }

    // --- SAVE ---
    btnSave.addEventListener('click', async () => {
        const data = {
            merchant: document.getElementById('input-merchant').value,
            date: document.getElementById('input-date').value,
            total: document.getElementById('input-total').value,
            currency: document.getElementById('input-currency').value,
            category: document.getElementById('input-category').value
        };

        try {
            const res = await fetch('/api/receipts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ raw_text: currentRawText, data })
            });
            const result = await res.json();
            if (result.success) {
                showToast(result.message, 'success');
                uploadResult.classList.add('hidden');
                fileInput.value = '';
                loadInsights();
                loadHistory();
            }
        } catch (err) {
            showToast('Failed to save receipt.', 'error');
        }
    });

    // --- CHAT ---
    btnSendChat.addEventListener('click', sendChatMessage);
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendChatMessage();
    });

    async function sendChatMessage() {
        const text = chatInput.value.trim();
        if (!text) return;

        // Add user msg
        appendMessage('user', text);
        chatHistory.push({ role: 'user', content: text });
        chatInput.value = '';

        // Typing indicator
        const typingId = 'typing-' + Date.now();
        appendMessage('assistant', '<div class="spinner" style="width:16px;height:16px;border-width:2px;"></div> Thinking...', typingId);

        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: text, history: chatHistory.slice(0, -1) })
            });
            const result = await res.json();
            
            document.getElementById(typingId).remove();
            appendMessage('assistant', result.response);
            chatHistory.push({ role: 'assistant', content: result.response });
        } catch (err) {
            document.getElementById(typingId).remove();
            appendMessage('assistant', 'Sorry, I encountered an error communicating with the server.');
        }
    }

    function appendMessage(role, content, id = '') {
        const div = document.createElement('div');
        div.className = `message ${role}`;
        if (id) div.id = id;
        div.innerHTML = `<div class="message-content">${content}</div>`;
        chatMessages.appendChild(div);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    btnClearChat.addEventListener('click', () => {
        chatHistory = [];
        chatMessages.innerHTML = `
            <div class="message assistant">
                <div class="message-content">Hello! Ask me about your spending.</div>
            </div>`;
    });

    // --- SIDEBAR ACTIONS ---
    btnResetAgent.addEventListener('click', () => {
        showToast('Agent has been reset.', 'success');
        btnClearChat.click();
    });

    btnWipeDb.addEventListener('click', async () => {
        if (confirm("Are you sure you want to completely wipe the database? This cannot be undone.")) {
            try {
                await fetch('/api/reset', { method: 'POST' });
                showToast('Database wiped.', 'success');
                loadInsights();
                loadHistory();
                btnClearChat.click();
            } catch (err) {
                showToast('Failed to wipe DB.', 'error');
            }
        }
    });

    // --- LOAD DATA ---
    async function loadInsights() {
        try {
            const res = await fetch('/api/insights');
            const data = await res.json();
            
            document.getElementById('month-spending').textContent = `₹${data.month_total.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
            document.getElementById('total-spending').textContent = `₹${data.all_time_total.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

            renderChart(data.category_split);
        } catch (err) {
            console.error("Failed to load insights", err);
        }
    }

    function renderChart(splitData) {
        const ctx = document.getElementById('categoryChart').getContext('2d');
        const labels = Object.keys(splitData);
        const values = Object.values(splitData);

        if (chartInstance) {
            chartInstance.destroy();
        }

        chartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Total (INR)',
                    data: values,
                    backgroundColor: '#3b82f6',
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    y: { 
                        beginAtZero: true,
                        grid: { color: 'rgba(255,255,255,0.05)' },
                        ticks: { color: '#94a3b8' }
                    },
                    x: {
                        grid: { display: false },
                        ticks: { color: '#94a3b8' }
                    }
                }
            }
        });
    }

    async function loadHistory() {
        try {
            const res = await fetch('/api/receipts');
            const data = await res.json();
            
            historyTableBody.innerHTML = '';
            
            if (data.length === 0) {
                document.querySelector('.table-responsive').classList.add('hidden');
                historyEmpty.classList.remove('hidden');
            } else {
                document.querySelector('.table-responsive').classList.remove('hidden');
                historyEmpty.classList.add('hidden');

                data.forEach(row => {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td>${row.date}</td>
                        <td>${row.merchant}</td>
                        <td>${row.category}</td>
                        <td>${row.currency}${row.total}</td>
                    `;
                    historyTableBody.appendChild(tr);
                });
            }
        } catch (err) {
            console.error("Failed to load history", err);
        }
    }

    // --- TOASTS ---
    function showToast(message, type = 'success') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        
        container.appendChild(toast);
        
        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease-out reverse forwards';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // Initialize
    loadInsights();
    loadHistory();
});
