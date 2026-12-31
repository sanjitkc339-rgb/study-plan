import express from "express";
import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "study-plan.db"));
db.pragma("journal_mode = WAL");
db.exec("CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT 'General', due_date TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 30, priority TEXT NOT NULL DEFAULT 'medium', done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");

if (!db.prepare("SELECT COUNT(*) AS count FROM tasks").get().count) {
  const iso = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const add = db.prepare("INSERT INTO tasks(title, subject, due_date, minutes, priority, done) VALUES (?, ?, ?, ?, ?, ?)");
  [
    ["Review database normalization", "Database systems", iso(0), 45, "high", 0],
    ["Finish responsive layout exercise", "Web development", iso(0), 60, "medium", 0],
    ["Read chapter four notes", "Computer networks", iso(1), 30, "low", 0],
    ["Practice JavaScript array methods", "Programming", iso(2), 40, "medium", 1],
    ["Prepare for weekly quiz", "Discrete mathematics", iso(3), 50, "high", 0]
  ].forEach((task) => add.run(...task));
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(root, "public")));
const allTasks = db.prepare("SELECT * FROM tasks ORDER BY due_date ASC, CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, id DESC");
const oneTask = db.prepare("SELECT * FROM tasks WHERE id = ?");
const insertTask = db.prepare("INSERT INTO tasks(title, subject, due_date, minutes, priority) VALUES (@title, @subject, @due_date, @minutes, @priority)");
const replaceTask = db.prepare("UPDATE tasks SET title=@title, subject=@subject, due_date=@due_date, minutes=@minutes, priority=@priority, done=@done WHERE id=@id");

app.get("/api/tasks", (_req, res) => res.json(allTasks.all()));
app.post("/api/tasks", (req, res) => {
  const body = req.body || {};
  const task = {
    title: String(body.title || "").trim(),
    subject: String(body.subject || "General").trim() || "General",
    due_date: String(body.due_date || ""),
    minutes: Number(body.minutes),
    priority: ["low", "medium", "high"].includes(body.priority) ? body.priority : "medium"
  };
  if (!task.title || task.title.length > 120 || !/^\d{4}-\d{2}-\d{2}$/.test(task.due_date) || !Number.isInteger(task.minutes) || task.minutes < 5 || task.minutes > 600) {
    return res.status(400).json({ error: "Enter a title, due date, and 5 to 600 minutes." });
  }
  const result = insertTask.run(task);
  res.status(201).json(oneTask.get(result.lastInsertRowid));
});
app.patch("/api/tasks/:id", (req, res) => {
  const current = oneTask.get(Number(req.params.id));
  if (!current) return res.status(404).json({ error: "Task not found." });
  const body = req.body || {};
  const task = {
    id: current.id,
    title: body.title === undefined ? current.title : String(body.title).trim(),
    subject: body.subject === undefined ? current.subject : String(body.subject).trim() || "General",
    due_date: body.due_date === undefined ? current.due_date : String(body.due_date),
    minutes: body.minutes === undefined ? current.minutes : Number(body.minutes),
    priority: body.priority === undefined ? current.priority : body.priority,
    done: body.done === undefined ? current.done : Number(Boolean(body.done))
  };
  if (!task.title || task.title.length > 120 || !/^\d{4}-\d{2}-\d{2}$/.test(task.due_date) || !Number.isInteger(task.minutes) || task.minutes < 5 || task.minutes > 600 || !["low", "medium", "high"].includes(task.priority)) {
    return res.status(400).json({ error: "Task details are not valid." });
  }
  replaceTask.run(task);
  res.json(oneTask.get(task.id));
});
app.delete("/api/tasks/:id", (req, res) => {
  const result = db.prepare("DELETE FROM tasks WHERE id=?").run(Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Task not found." });
  res.status(204).end();
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log("Study Plan is running at http://localhost:" + port));