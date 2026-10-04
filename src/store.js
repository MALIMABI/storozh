/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Настройки и история в одном JSON-файле в папке данных приложения.
const fs = require("fs");
const path = require("path");

const DEFAULTS = {
  settings: {
    downloads: "ask",      // ask — спрашивать, auto — раскладывать сам, off — не следить
    openAtLogin: true,
    roots: null,           // null — стандартные: ~/MEDIA, ~/Documents, ~/PROJECTS
  },
  history: [],             // последние действия, для отмены
  shelf: [],               // полка: файлы «подержать», { path, at }
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, "bin-data.json");
    this.state = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      this.state.settings = { ...this.state.settings, ...(saved.settings || {}) };
      this.state.history = Array.isArray(saved.history) ? saved.history : [];
      this.state.shelf = Array.isArray(saved.shelf) ? saved.shelf : [];
    } catch { /* первый запуск */ }
    this.timer = null;
  }

  changed() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error("Не удалось сохранить настройки:", e);
    }
  }

  addHistory(entry) {
    this.state.history.unshift(entry);
    this.state.history.length = Math.min(this.state.history.length, 40);
    this.changed();
  }
}

module.exports = { Store };
