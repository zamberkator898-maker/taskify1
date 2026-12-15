interface Task {
  id: number;
  text: string;
  done: boolean;
  priority: 'low' | 'medium' | 'high';
}

// 1. Define showView at the top level so it is globally accessible
function showView(name: 'landing' | 'signup' | 'login' | 'dashboard') {
  const landingView = document.getElementById('landing-view');
  const signupView = document.getElementById('signup-view');
  const loginView = document.getElementById('login-view');
  const dashboardView = document.getElementById('dashboard-view');

  landingView?.classList.add('hidden');
  signupView?.classList.add('hidden');
  loginView?.classList.add('hidden');
  dashboardView?.classList.add('hidden');

  if (name === 'landing') landingView?.classList.remove('hidden');
  if (name === 'signup') signupView?.classList.remove('hidden');
  if (name === 'login') loginView?.classList.remove('hidden');
  if (name === 'dashboard') {
    dashboardView?.classList.remove('hidden');
    if (typeof (window as any).renderTasks === 'function') {
      (window as any).renderTasks();
    }
  }
}

// 2. Global handler for Google Sign-In
(window as any).handleGoogleSignIn = async function(response: { credential: string }) {
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential }),
    });

    const data = await res.json();

    if (res.ok) {
      localStorage.setItem('taskify_user', data.user.email);
      const userSpan = document.getElementById('logged-in-user');
      if (userSpan) userSpan.textContent = data.user.email;
      showView('dashboard');
    } else {
      alert('Google Login Failed: ' + (data.error || 'Unknown error'));
    }
  } catch (err) {
    console.error('Network error during Google login:', err);
    alert('Network error connecting to authentication server.');
  }
};

document.addEventListener('DOMContentLoaded', () => {
  const navLoginBtn = document.getElementById('nav-login-btn');
  const navSignupBtn = document.getElementById('nav-signup-btn');
  const heroStartBtn = document.getElementById('hero-start-btn');
  const backSignupBtn = document.getElementById('back-signup');
  const backLoginBtn = document.getElementById('back-login');
  const logoutBtn = document.getElementById('logout-btn');

  // Navigation events
  navLoginBtn?.addEventListener('click', () => showView('login'));
  navSignupBtn?.addEventListener('click', () => showView('signup'));
  heroStartBtn?.addEventListener('click', () => showView('signup'));
  backSignupBtn?.addEventListener('click', () => showView('landing'));
  backLoginBtn?.addEventListener('click', () => showView('landing'));

  logoutBtn?.addEventListener('click', () => {
    localStorage.removeItem('taskify_user');
    showView('landing');
  });

  // Email / Password Auth Handling
  function loginUser(email: string) {
    localStorage.setItem('taskify_user', email);
    const userSpan = document.getElementById('logged-in-user');
    if (userSpan) userSpan.textContent = email;
    showView('dashboard');
  }

  const signupForm = document.getElementById('signup-form') as HTMLFormElement | null;
  const signupEmail = document.getElementById('signup-email') as HTMLInputElement | null;
  signupForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (signupEmail) loginUser(signupEmail.value);
  });

  const loginForm = document.getElementById('login-form') as HTMLFormElement | null;
  const loginEmail = document.getElementById('login-email') as HTMLInputElement | null;
  loginForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loginEmail) loginUser(loginEmail.value);
  });

  // ================= LIVE CLOCK & DATE =================
  function updateClockAndDate() {
    const clockEl = document.getElementById('live-clock');
    const dateEl = document.getElementById('live-date');
    if (!clockEl || !dateEl) return;

    const now = new Date();

    clockEl.textContent = now.toLocaleTimeString([], { 
      hour: '2-digit', 
      minute: '2-digit', 
      second: '2-digit' 
    });

    dateEl.textContent = now.toLocaleDateString([], { 
      weekday: 'long', 
      month: 'short', 
      day: 'numeric', 
      year: 'numeric' 
    });
  }

  updateClockAndDate();
  setInterval(updateClockAndDate, 1000);

  // ================= TASK MANAGEMENT =================
  let tasks: Task[] = JSON.parse(localStorage.getItem('taskify_tasks') || '[]');
  let currentFilter = 'all';

  const taskForm = document.getElementById('task-form') as HTMLFormElement | null;
  const taskInput = document.getElementById('task-input') as HTMLInputElement | null;
  const taskPriority = document.getElementById('task-priority') as HTMLSelectElement | null;
  const taskList = document.getElementById('task-list');
  const filterBtns = document.querySelectorAll('.filter-btn');

  function renderTasks() {
    if (!taskList) return;
    taskList.innerHTML = '';

    const filtered = tasks.filter(t => {
      if (currentFilter === 'active') return !t.done;
      if (currentFilter === 'completed') return t.done;
      return true;
    });

    filtered.forEach(task => {
      const div = document.createElement('div');
      div.className = 'task-item' + (task.done ? ' done' : '');
      div.innerHTML = `
        <div class="task-left">
          <input type="checkbox" ${task.done ? 'checked' : ''}>
          <span class="task-text">${task.text}</span>
          <span class="badge badge-${task.priority}">${task.priority}</span>
        </div>
        <button class="btn btn-danger">Delete</button>
      `;

      div.querySelector('.task-left')?.addEventListener('click', () => {
        task.done = !task.done;
        localStorage.setItem('taskify_tasks', JSON.stringify(tasks));
        renderTasks();
      });

      div.querySelector('.btn-danger')?.addEventListener('click', () => {
        tasks = tasks.filter(t => t.id !== task.id);
        localStorage.setItem('taskify_tasks', JSON.stringify(tasks));
        renderTasks();
      });

      taskList.appendChild(div);
    });

    const completed = tasks.filter(t => t.done).length;
    const statsText = document.getElementById('task-stats-text');
    const progressBar = document.getElementById('progress-bar') as HTMLElement | null;

    if (statsText) statsText.textContent = `${completed} of ${tasks.length} tasks completed`;
    if (progressBar) {
      progressBar.style.width = tasks.length ? `${(completed / tasks.length) * 100}%` : '0%';
    }
  }

  // Expose renderTasks globally for view transitions
  (window as any).renderTasks = renderTasks;

  taskForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!taskInput || !taskPriority) return;

    const text = taskInput.value.trim();
    if (!text) return;

    tasks.unshift({
      id: Date.now(),
      text,
      done: false,
      priority: taskPriority.value as 'low' | 'medium' | 'high'
    });

    localStorage.setItem('taskify_tasks', JSON.stringify(tasks));
    taskInput.value = '';
    renderTasks();
  });

  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.getAttribute('data-filter') || 'all';
      renderTasks();
    });
  });

  // Check initial login session
  const savedUser = localStorage.getItem('taskify_user');
  if (savedUser) {
    const userSpan = document.getElementById('logged-in-user');
    if (userSpan) userSpan.textContent = savedUser;
    showView('dashboard');
    renderTasks();
  }
});