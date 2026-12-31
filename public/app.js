const state = { tasks: [], filter: "all", query: "", editingId: null };
const $ = (id) => document.getElementById(id);
const list = $("task-list");
const dialog = $("task-dialog");
const form = $("task-form");
let toastTimer;

function todayISO() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function displayDate(value) {
  if (value === todayISO()) return "Today";
  return new Date(value + "T12:00:00").toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  if (!response.ok) {
    let message = "Something went wrong. Please try again.";
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function toast(message) {
  const element = $("toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("show"), 2200);
}

function renderTasks() {
  const filtered = state.tasks.filter((task) => {
    const matchesFilter = state.filter === "all" ||
      (state.filter === "open" && !task.done) ||
      (state.filter === "done" && Boolean(task.done));
    const search = (task.title + " " + task.subject).toLowerCase();
    return matchesFilter && search.includes(state.query.toLowerCase());
  });

  list.innerHTML = filtered.map((task, index) => {
    const completed = Boolean(task.done);
    const today = task.due_date === todayISO();
    return '<article class="task-row ' + (completed ? "is-done" : "") + '" style="animation-delay:' + Math.min(index * 30, 180) + 'ms">' +
      '<button class="check" data-action="toggle" data-id="' + task.id + '" aria-label="' + (completed ? "Mark incomplete" : "Mark complete") + '">' + (completed ? "✓" : "") + '</button>' +
      '<div><div class="task-title">' + escapeHTML(task.title) + '</div><div class="task-meta"><span class="subject">' + escapeHTML(task.subject) + '</span><i class="dot"></i><span>' + task.minutes + ' min</span></div></div>' +
      '<div class="task-actions"><span class="priority ' + task.priority + '">' + task.priority + '</span><span class="due ' + (today ? "today" : "") + '">' + displayDate(task.due_date) + '</span>' +
      '<button class="row-action" data-action="edit" data-id="' + task.id + '" aria-label="Edit ' + escapeHTML(task.title) + '">✎</button>' +
      '<button class="row-action" data-action="delete" data-id="' + task.id + '" aria-label="Delete ' + escapeHTML(task.title) + '">×</button></div></article>';
  }).join("");

  $("empty-state").hidden = state.tasks.length > 0;
  $("no-results").hidden = state.tasks.length === 0 || filtered.length > 0;
}

function renderWeek(openTasks) {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(start);
    date.setDate(start.getDate() + offset);
    const iso = date.toISOString().slice(0, 10);
    return {
      iso,
      name: date.toLocaleDateString(undefined, { weekday: "short" }),
      count: openTasks.filter((task) => task.due_date === iso).length
    };
  });
  const max = Math.max(3, ...days.map((day) => day.count));
  $("week-chart").innerHTML = days.map((day, index) => {
    const height = day.count ? Math.max(14, day.count / max * 90) : 6;
    return '<div class="day ' + (index === 0 ? "today " : "") + (day.count ? "active" : "") + '">' +
      '<div class="bar-wrap"><div class="bar" style="--height:' + height + '%"><span class="bar-count">' + day.count + '</span></div></div>' +
      '<span class="day-name">' + day.name + '</span></div>';
  }).join("");
  $("week-total").textContent = openTasks.length + " planned";
}

function render() {
  const done = state.tasks.filter((task) => Boolean(task.done)).length;
  const openTasks = state.tasks.filter((task) => !task.done);
  const percent = state.tasks.length ? Math.round(done / state.tasks.length * 100) : 0;
  $("done-count").textContent = done;
  $("total-count").textContent = state.tasks.length;
  $("time-count").textContent = openTasks.reduce((sum, task) => sum + task.minutes, 0);
  $("due-count").textContent = openTasks.filter((task) => task.due_date === todayISO()).length;
  $("nav-count").textContent = state.tasks.length;
  $("filter-all").textContent = state.tasks.length;
  $("progress-percent").textContent = percent + "%";
  $("progress-label").textContent = percent === 100 && state.tasks.length
    ? "All done — lovely work"
    : percent ? "Keep your momentum going" : "A fresh start";
  $("progress-fill").style.width = percent + "%";
  renderTasks();
  renderWeek(openTasks);
  renderFocusTasks(openTasks);
  renderSessionCount();
}

async function refresh() {
  state.tasks = await api("/api/tasks");
  render();
}

function openForm(task = null) {
  state.editingId = task ? task.id : null;
  form.reset();
  $("dialog-title").textContent = task ? "Edit study task" : "Add a study task";
  $("save-task").innerHTML = task ? 'Save changes <span>→</span>' : 'Add to my plan <span>→</span>';
  $("task-title").value = task ? task.title : "";
  $("task-subject").value = task ? task.subject : "";
  $("task-date").value = task ? task.due_date : todayISO();
  $("task-minutes").value = task ? task.minutes : 30;
  $("task-priority").value = task ? task.priority : "medium";
  $("form-error").textContent = "";
  dialog.showModal();
  $("task-title").focus();
}

const sessionLength = 25 * 60;
let secondsRemaining = sessionLength;
let sessionInterval = null;
let completedSessions = 0;
try {
  completedSessions = Number(localStorage.getItem("study-plan-sessions")) || 0;
} catch {}

function renderSessionCount() {
  $("sprint-count").textContent = completedSessions;
  $("sprint-count").parentElement.querySelector("small").textContent = completedSessions === 1 ? "session completed" : "sessions completed";
}

function renderFocusTasks(openTasks) {
  const select = $("focus-task");
  if (!select) return;
  const previous = select.value;
  if (!openTasks.length) {
    select.innerHTML = '<option value="">No open tasks available</option>';
    select.disabled = true;
    return;
  }
  select.disabled = false;
  select.innerHTML = openTasks.map((task) =>
    '<option value="' + task.id + '">' + escapeHTML(task.title) + '</option>'
  ).join("");
  if (openTasks.some((task) => String(task.id) === previous)) select.value = previous;
}

function renderTimer() {
  const minutes = Math.floor(secondsRemaining / 60).toString().padStart(2, "0");
  const seconds = (secondsRemaining % 60).toString().padStart(2, "0");
  $("timer-time").textContent = minutes + ":" + seconds;
  $("focus-timer").style.setProperty("--sweep", ((sessionLength - secondsRemaining) / sessionLength * 360) + "deg");
  $("timer-state").textContent = sessionInterval ? "IN SESSION" :
    secondsRemaining === 0 ? "SESSION COMPLETE" :
    secondsRemaining === sessionLength ? "READY" : "PAUSED";
  $("timer-toggle").innerHTML = sessionInterval
    ? 'Pause session <span>Ⅱ</span>'
    : (secondsRemaining < sessionLength && secondsRemaining > 0
      ? 'Resume session <span>→</span>'
      : 'Start session <span>→</span>');
}

function finishSession() {
  clearInterval(sessionInterval);
  sessionInterval = null;
  secondsRemaining = 0;
  completedSessions += 1;
  try { localStorage.setItem("study-plan-sessions", String(completedSessions)); } catch {}
  renderTimer();
  renderSessionCount();
  toast("Focus session complete. Take a short break.");
}

function startOrPauseSession() {
  if (sessionInterval) {
    clearInterval(sessionInterval);
    sessionInterval = null;
    renderTimer();
    return;
  }
  if (secondsRemaining <= 0) secondsRemaining = sessionLength;
  sessionInterval = setInterval(() => {
    secondsRemaining -= 1;
    if (secondsRemaining <= 0) finishSession();
    else renderTimer();
  }, 1000);
  renderTimer();
}

$("timer-toggle").addEventListener("click", startOrPauseSession);
$("timer-reset").addEventListener("click", () => {
  clearInterval(sessionInterval);
  sessionInterval = null;
  secondsRemaining = sessionLength;
  renderTimer();
});
renderTimer();
renderSessionCount();

$("date-label").textContent = new Date().toLocaleDateString(undefined, {
  weekday: "long", month: "long", day: "numeric"
}).toUpperCase();

$("open-form").addEventListener("click", () => openForm());
$("empty-add").addEventListener("click", () => openForm());
$("close-form").addEventListener("click", () => dialog.close());
$("cancel-form").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.minutes = Number(payload.minutes);
  const button = $("save-task");
  button.disabled = true;
  try {
    const isEditing = state.editingId !== null;
    await api(isEditing ? "/api/tasks/" + state.editingId : "/api/tasks", {
      method: isEditing ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    dialog.close();
    await refresh();
    toast(isEditing ? "Your changes are saved." : "Task added to your plan.");
  } catch (error) {
    $("form-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

list.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const task = state.tasks.find((item) => item.id === Number(button.dataset.id));
  if (!task) return;
  try {
    if (button.dataset.action === "toggle") {
      await api("/api/tasks/" + task.id, {
        method: "PATCH",
        body: JSON.stringify({ done: !Boolean(task.done) })
      });
      await refresh();
      toast(task.done ? "Task reopened." : "Task marked complete.");
    } else if (button.dataset.action === "edit") {
      openForm(task);
    } else if (button.dataset.action === "delete") {
      await api("/api/tasks/" + task.id, { method: "DELETE" });
      await refresh();
      toast("Task removed.");
    }
  } catch (error) {
    toast(error.message);
  }
});

document.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => {
  state.filter = button.dataset.filter;
  document.querySelectorAll(".tab").forEach((tab) => {
    const selected = tab === button;
    tab.classList.toggle("selected", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  renderTasks();
}));

$("search").addEventListener("input", (event) => {
  state.query = event.target.value;
  renderTasks();
});

refresh().catch((error) => {
  $("empty-state").hidden = false;
  $("empty-state").querySelector("b").textContent = "Could not load your tasks";
  $("empty-state").querySelector("p").textContent = error.message + " Refresh the page to try again.";
});