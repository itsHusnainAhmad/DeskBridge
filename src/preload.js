const { contextBridge, ipcRenderer } = require('electron');
const EVENTS = ['state', 'ask', 'ask:done', 'chat', 'host:start', 'host:stop', 'host:send', 'host:display', 'host:audio'];
const CALLS = ['state', 'connect', 'password:new', 'password:unattended', 'relay', 'perm', 'ask:reply', 'session:end', 'capture',
  'host:reply', 'file:receive', 'file:write', 'file:finish', 'file:folder', 'clip:read', 'clip:write', 'fullscreen', 'site', 'viewer:password', 'viewer:close', 'viewer:home', 'viewer:show'];
contextBridge.exposeInMainWorld('api', {
  on(name, fn) { if (EVENTS.includes(name)) ipcRenderer.on(name, (e, data) => fn(data)); },
  call(name, data) { return CALLS.includes(name) ? ipcRenderer.invoke(name, data) : Promise.reject(new Error('Unknown call')); },
  ctl(data) { ipcRenderer.send('host:ctl', data); },
});
