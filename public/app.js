// ================= LIVE CLOCK & DATE =================
function updateClockAndDate() {
    const clockEl = document.getElementById('live-clock');
    const dateEl = document.getElementById('live-date');
    if (!clockEl || !dateEl)
        return;
    const now = new Date();
    // Format time (e.g., 03:45:12 PM)
    clockEl.textContent = now.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
    // Format date (e.g., Sunday, Dec 6, 2026)
    dateEl.textContent = now.toLocaleDateString([], {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
}
// Run immediately so there is no 1-second delay on load, then update every second
updateClockAndDate();
setInterval(updateClockAndDate, 1000);
