import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/types'

const api: DesktopApi = {
  getSnapshot: (employeeId) => ipcRenderer.invoke('snapshot:get', employeeId),
  createEmployee: (input) => ipcRenderer.invoke('employee:create', input),
  addPunch: (employeeId) => ipcRenderer.invoke('punch:add', employeeId),
  requestAdjustment: (input) => ipcRenderer.invoke('adjustment:request', input),
  reviewAdjustment: (input) => ipcRenderer.invoke('adjustment:review', input),
  setWorkdays: (workdays) => ipcRenderer.invoke('workdays:set', workdays),
  createHoliday: (input) => ipcRenderer.invoke('holiday:create', input),
  deleteHoliday: (date) => ipcRenderer.invoke('holiday:delete', date),
  setAdminPin: (input) => ipcRenderer.invoke('admin-pin:set', input),
  exportReport: (input) => ipcRenderer.invoke('report:export', input),
  getUpdateStatus: () => ipcRenderer.invoke('updater:status'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (listener) => {
    const handleUpdateStatus = (_event: Electron.IpcRendererEvent, status: Parameters<typeof listener>[0]) => listener(status)
    ipcRenderer.on('updater:status', handleUpdateStatus)
    return () => ipcRenderer.removeListener('updater:status', handleUpdateStatus)
  },
}

contextBridge.exposeInMainWorld('ponto', api)
