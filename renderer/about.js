/*!
 * Bin
 * © 2026 MILAMABI. Все права защищены. Проприетарное ПО.
 */
// Окно «О Bin»: версия, обновления и отчёт о проблеме для бета-тестеров
const about = window.binAbout;
const $ = (id) => document.getElementById(id);

(async () => {
  const info = await about.info();
  $("ver").textContent = `Версия ${info.version} · ${info.platform}`;
  if (info.telegram) {
    $("tgHint").textContent = ` и откроет чат с разработчиком в Telegram — перетащи туда файл`;
    $("send").textContent = "Отправить в Telegram";
  }
})();

$("update").onclick = () => about.checkUpdate();
$("page").onclick = () => about.openPage();
$("log").onclick = () => about.openLog();
$("send").onclick = async () => {
  $("send").disabled = true;
  $("status").textContent = "Собираю отчёт…";
  const r = await about.report($("text").value);
  $("send").disabled = false;
  if (r.error) { $("status").textContent = "Не вышло: " + r.error; return; }
  $("status").innerHTML = `<span class="done">Готово</span> — файл «${r.name.replace(/[<>&]/g, "")}» на Рабочем столе`;
  $("text").value = "";
};
