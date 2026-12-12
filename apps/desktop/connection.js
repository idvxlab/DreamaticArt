/* Local presentation only. No network, file access or workbench privileges. */
const bridge = window.dreamaticStartup;
const copy = {
  zh: {
    loading: ['正在连接云端工作台', '稍等片刻，即将进入你的设计空间。'],
    error: ['暂时无法连接', '请检查网络连接后重试。你的云端项目和任务会保留。'],
    upgrade: ['升级后，继续创造', '当前客户端需要更新，请检查更新或前往官网下载新版。'],
    retry: '重新连接', update: '检查更新', website: '访问官网', footer: '设计在云端，灵感在此刻。', switch: 'Switch to English',
  },
  en: {
    loading: ['Connecting to your studio', 'A moment to connect. A space to create.'],
    error: ['Unable to connect right now', 'Check your connection and try again. Your cloud projects and tasks are safe.'],
    upgrade: ['Update to keep creating', 'This desktop version needs an update. Check for updates or download the latest version.'],
    retry: 'Try again', update: 'Check for updates', website: 'Visit website', footer: 'Your ideas. Your cloud studio.', switch: '切换至中文',
  },
};
let language = new URLSearchParams(location.search).get('lang')?.startsWith('zh') ? 'zh' : 'en';
try { language = sessionStorage.getItem('startup-language') || language; } catch {}
let state = ['error','upgrade'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'loading';
const $ = id => document.getElementById(id);
function render() {
  const text = copy[language];
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.body.dataset.state = state;
  document.querySelector('main').setAttribute('aria-busy', String(state === 'loading'));
  $('title').textContent = text[state][0]; $('description').textContent = text[state][1];
  $('language').textContent = language === 'zh' ? 'EN' : '中文'; $('language').setAttribute('aria-label', text.switch);
  $('footer').textContent = text.footer;
  $('retry').hidden = state === 'loading'; $('website').hidden = state === 'loading';
  $('retry').textContent = state === 'upgrade' ? text.update : text.retry; $('website').textContent = text.website;
}
$('language').addEventListener('click', () => { language = language === 'zh' ? 'en' : 'zh'; try { sessionStorage.setItem('startup-language', language); } catch {} render(); });
$('retry').addEventListener('click', async () => {
  if (state === 'upgrade') { await bridge?.updates(); return; }
  state = 'loading'; render();
  try { await bridge.retry(language); } catch { state = 'error'; render(); }
});
$('website').addEventListener('click', () => void bridge?.website());
render();
