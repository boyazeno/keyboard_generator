// 由启动器打开时: 保持一条长连接。页面关了启动器就退出；启动器退出了页面也跟着关。
export function keepAlive() {
  if (location.hostname !== '127.0.0.1' || !location.protocol.startsWith('http') || import.meta.env.DEV) return;
  const es = new EventSource('/alive'); let opened = false, timer = 0, box = null, leaving = false;
  addEventListener('pagehide', () => { leaving = true; });
  addEventListener('pageshow', () => { leaving = false; });
  es.onopen = () => { opened = true; clearTimeout(timer); timer = 0; box?.remove(); box = null; };
  es.onerror = () => {
    if (!opened || timer || leaving) return;
    timer = setTimeout(() => {
      window.close();      // 独立窗口可以直接关；普通标签页浏览器可能不允许，改为提示
      box = document.createElement('div'); box.id = 'bye'; box.setAttribute('role', 'alert');
      box.textContent = '程序已退出，设计已自动保存。可以关闭这个页面了。'; document.body.append(box);
    }, 2000);
  };
}
