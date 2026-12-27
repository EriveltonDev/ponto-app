import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import electronUpdater from 'electron-updater'
import type { PrismaClient as PrismaClientInstance } from '@prisma/client'
import PDFDocument from 'pdfkit'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { calculateDayBalance } from '../shared/accounting'
import type {
  AdjustmentView,
  AppSnapshot,
  CreateAdjustmentInput,
  CreateEmployeeInput,
  DayView,
  Employee,
  HolidayView,
  PunchView,
  UpdateStatus,
} from '../shared/types'

let mainWindow: BrowserWindow | undefined
let prisma: PrismaClientInstance
const require = createRequire(import.meta.url)
const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client')
const { autoUpdater } = electronUpdater
let updateStatus: UpdateStatus = { status: 'unsupported' }
let availableUpdateVersion = app.getVersion()
let pendingUpdateCheck: Promise<UpdateStatus> | undefined

const publishUpdateStatus = (status: UpdateStatus) => {
  updateStatus = status
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updater:status', status)
}

const initializeUpdater = () => {
  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.on('checking-for-update', () => publishUpdateStatus({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => {
    availableUpdateVersion = info.version
    publishUpdateStatus({ status: 'available', version: info.version })
  })
  autoUpdater.on('update-not-available', () => publishUpdateStatus({ status: 'not-available' }))
  autoUpdater.on('download-progress', (progress) =>
    publishUpdateStatus({
      status: 'downloading',
      version: availableUpdateVersion,
      percent: Math.round(progress.percent),
    }),
  )
  autoUpdater.on('update-downloaded', (info) =>
    publishUpdateStatus({ status: 'downloaded', version: info.version }),
  )
  autoUpdater.on('update-cancelled', () => publishUpdateStatus({ status: 'not-available' }))
  autoUpdater.on('error', (error) =>
    publishUpdateStatus({ status: 'error', message: error.message || 'Não foi possível verificar atualizações.' }),
  )
}

const checkForUpdates = (): Promise<UpdateStatus> => {
  if (!app.isPackaged) return Promise.resolve(updateStatus)
  if (['available', 'downloading', 'downloaded'].includes(updateStatus.status)) {
    return Promise.resolve(updateStatus)
  }
  if (pendingUpdateCheck) return pendingUpdateCheck

  publishUpdateStatus({ status: 'checking' })
  pendingUpdateCheck = autoUpdater.checkForUpdates()
    .then(() => updateStatus)
    .catch((error: unknown) => {
      publishUpdateStatus({
        status: 'error',
        message: error instanceof Error ? error.message : 'Não foi possível verificar atualizações.',
      })
      return updateStatus
    })
    .finally(() => {
      pendingUpdateCheck = undefined
    })
  return pendingUpdateCheck
}

const dateKey = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const parseDateKey = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Informe uma data válida.')
  const parsed = new Date(`${value}T12:00:00`)
  if (dateKey(parsed) !== value) throw new Error('Informe uma data válida.')
  return parsed
}

const cpfDigits = (value: string) => value.replace(/\D/g, '')

const isValidCpf = (value: string) => {
  const cpf = cpfDigits(value)
  if (cpf.length !== 11 || /^([0-9])\1+$/.test(cpf)) return false
  const digit = (length: number) => {
    let total = 0
    for (let index = 0; index < length; index++) {
      total += Number(cpf[index]) * (length + 1 - index)
    }
    const remainder = (total * 10) % 11
    return remainder === 10 ? 0 : remainder
  }
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10])
}

const hashPin = (pin: string, salt = randomBytes(16).toString('hex')) => ({
  salt,
  hash: scryptSync(pin, salt, 64).toString('hex'),
})

const hasValidPin = async (pin: string) => {
  const [salt, hash] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 'adminPinSalt' } }),
    prisma.setting.findUnique({ where: { key: 'adminPinHash' } }),
  ])
  if (!salt || !hash) return false
  const actual = scryptSync(pin, salt.value, 64)
  const expected = Buffer.from(hash.value, 'hex')
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

const assertAdminPin = async (pin: string) => {
  if (!(await hasValidPin(pin))) throw new Error('PIN de administrador incorreto.')
}

const applyMigrations = async () => {
  await prisma.$executeRawUnsafe(
    'CREATE TABLE IF NOT EXISTS "_ponto_migrations" ("name" TEXT NOT NULL PRIMARY KEY, "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  )
  const migrationDirectory = app.isPackaged
    ? join(process.resourcesPath, 'prisma', 'migrations')
    : join(process.cwd(), 'prisma', 'migrations')
  const migrations = (await readdir(migrationDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  for (const migrationName of migrations) {
    const applied = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT "name" FROM "_ponto_migrations" WHERE "name" = ${migrationName}
    `
    if (applied.length > 0) continue

    const sql = await readFile(join(migrationDirectory, migrationName, 'migration.sql'), 'utf8')
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((statement) => statement.trim())
      .filter(Boolean)
    await prisma.$transaction(async (transaction) => {
      for (const statement of statements) await transaction.$executeRawUnsafe(statement)
      await transaction.$executeRaw`INSERT INTO "_ponto_migrations" ("name") VALUES (${migrationName})`
    })
  }
}

const initializeDatabase = async () => {
  const dataDirectory = join(app.getPath('appData'), 'Ponto')
  await mkdir(dataDirectory, { recursive: true })
  const databasePath = join(dataDirectory, 'ponto.sqlite')
  prisma = new PrismaClient({
    datasources: { db: { url: `file:${databasePath.replace(/\\/g, '/')}` } },
  })
  await prisma.$connect()
  await applyMigrations()
  await prisma.$transaction(
    Array.from({ length: 7 }, (_, weekday) =>
      prisma.workday.upsert({
        where: { weekday },
        create: { weekday, isWorkday: weekday > 0 && weekday < 6 },
        update: {},
      }),
    ),
  )
}

const createWindow = async () => {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'ponto.png')
    : join(app.getAppPath(), 'build/icons/ponto.png')

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1060,
    minHeight: 720,
    backgroundColor: '#f7f8fa',
    icon: iconPath,
    title: 'Ponto',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    await mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  const bridgeReady = await mainWindow.webContents.executeJavaScript(
    'typeof window.ponto === "object" && typeof window.ponto.getSnapshot === "function"',
  )
  if (bridgeReady !== true) throw new Error('O preload não disponibilizou a comunicação com o aplicativo.')
  if (!app.isPackaged) console.info('Electron preload bridge ready')
}

const makeDayView = (
  date: string,
  rows: Array<{ id: number; sequence: number; punchedAt: Date }>,
  isWorkday: boolean,
  minutesPerDay: number,
): DayView => {
  const punches: PunchView[] = rows.map((row) => ({
    id: row.id,
    sequence: row.sequence,
    punchedAt: row.punchedAt.toISOString(),
  }))
  const sequential = punches.length === 4 && punches.every((punch, index) => punch.sequence === index + 1)
  const balance = calculateDayBalance(
    sequential ? punches.map((punch) => new Date(punch.punchedAt).getTime()) : [],
    isWorkday,
    minutesPerDay,
  )
  return { date, punches, isWorkday, ...balance }
}

const buildSnapshot = async (employeeId?: number): Promise<AppSnapshot> => {
  const employees = await prisma.employee.findMany({ orderBy: { fullName: 'asc' } })
  const selectedEmployee = employees.find((employee) => employee.id === employeeId) ?? employees[0]
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const monthDays = Array.from({ length: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() }, (_, index) =>
    dateKey(new Date(now.getFullYear(), now.getMonth(), index + 1)),
  )
  const [workdayRows, holidays, adjustments, adminPin] = await Promise.all([
    prisma.workday.findMany(),
    prisma.holiday.findMany({ orderBy: { date: 'asc' } }),
    prisma.adjustment.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { employee: { select: { fullName: true } } },
    }),
    prisma.setting.findUnique({ where: { key: 'adminPinHash' } }),
  ])
  const workdays = Array.from({ length: 7 }, (_, weekday) =>
    workdayRows.find((row) => row.weekday === weekday)?.isWorkday ?? (weekday > 0 && weekday < 6),
  )
  const holidayDates = new Set(holidays.map((holiday) => holiday.date))
  const monthHolidayViews = holidays.map((holiday) => ({ date: holiday.date, name: holiday.name }))
  let allPunches: Array<{ id: number; date: string; sequence: number; punchedAt: Date }> = []
  if (selectedEmployee) {
    allPunches = await prisma.punch.findMany({
      where: { employeeId: selectedEmployee.id },
      orderBy: [{ date: 'asc' }, { sequence: 'asc' }],
    })
  }
  const punchGroups = new Map<string, typeof allPunches>()
  for (const punch of allPunches) {
    const group = punchGroups.get(punch.date) ?? []
    group.push(punch)
    punchGroups.set(punch.date, group)
  }
  const minutesPerDay = selectedEmployee?.minutesPerDay ?? 0
  const dayFor = (date: string) => {
    const weekday = parseDateKey(date).getDay()
    const isWorkday = workdays[weekday] && !holidayDates.has(date)
    return makeDayView(date, punchGroups.get(date) ?? [], isWorkday, minutesPerDay)
  }
  const days = monthDays.map(dayFor)
  const bankMinutes = [...punchGroups.keys()].reduce((sum, date) => {
    const day = dayFor(date)
    return sum + (day.balanceMinutes ?? 0)
  }, 0)
  const monthBalanceMinutes = days.reduce((sum, day) => sum + (day.balanceMinutes ?? 0), 0)
  const completedDays = days.filter((day) => day.isComplete && day.workedMinutes !== null).length
  const normalizedAdjustments: AdjustmentView[] = adjustments.map((adjustment) => {
    if (!['PENDING', 'APPROVED', 'REJECTED'].includes(adjustment.status)) {
      throw new Error(`Status de ajuste inválido: ${adjustment.status}`)
    }
    return {
      id: adjustment.id,
      employeeId: adjustment.employeeId,
      employeeName: adjustment.employee.fullName,
      date: adjustment.date,
      sequence: adjustment.sequence,
      requestedAt: adjustment.requestedAt.toISOString(),
      reason: adjustment.reason,
      status: adjustment.status as AdjustmentView['status'],
      createdAt: adjustment.createdAt.toISOString(),
    }
  })

  return {
    employees: employees.map((employee) => ({
      id: employee.id,
      cpf: employee.cpf,
      fullName: employee.fullName,
      minutesPerDay: employee.minutesPerDay,
    })),
    selectedEmployeeId: selectedEmployee?.id ?? null,
    days,
    bankMinutes,
    monthBalanceMinutes,
    completedDays,
    holidays: monthHolidayViews,
    workdays,
    adjustments: normalizedAdjustments,
    adminPinConfigured: Boolean(adminPin),
    month,
  }
}

const assertEmployee = async (employeeId: number) => {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } })
  if (!employee) throw new Error('Usuário não encontrado.')
  return employee
}

const registerHandlers = () => {
  ipcMain.handle('updater:status', () => updateStatus)
  ipcMain.handle('updater:check', () => checkForUpdates())
  ipcMain.handle('updater:install', () => {
    if (updateStatus.status !== 'downloaded') throw new Error('A atualização ainda não foi baixada.')
    autoUpdater.quitAndInstall()
  })

  ipcMain.handle('snapshot:get', (_event, employeeId?: number) => buildSnapshot(employeeId))

  ipcMain.handle('employee:create', async (_event, input: CreateEmployeeInput): Promise<Employee> => {
    const fullName = input.fullName.trim()
    const cpf = cpfDigits(input.cpf)
    if (fullName.length < 2) throw new Error('Informe o nome completo.')
    if (!isValidCpf(cpf)) throw new Error('O CPF informado não é válido.')
    if (!Number.isInteger(input.minutesPerDay) || input.minutesPerDay < 1 || input.minutesPerDay > 1440) {
      throw new Error('A carga diária deve estar entre 1 minuto e 24 horas.')
    }
    const employee = await prisma.employee.create({ data: { cpf, fullName, minutesPerDay: input.minutesPerDay } })
    return { id: employee.id, cpf: employee.cpf, fullName: employee.fullName, minutesPerDay: employee.minutesPerDay }
  })

  ipcMain.handle('punch:add', async (_event, employeeId: number): Promise<PunchView> => {
    await assertEmployee(employeeId)
    const date = dateKey(new Date())
    const rows = await prisma.punch.findMany({ where: { employeeId, date }, orderBy: { sequence: 'asc' } })
    if (rows.length >= 4) throw new Error('Os quatro pontos de hoje já foram registrados.')
    if (rows.some((row, index) => row.sequence !== index + 1)) {
      throw new Error('A sequência dos pontos está inconsistente. Solicite um ajuste ao gestor.')
    }
    const now = new Date()
    if (rows.length > 0 && now.getTime() < rows[rows.length - 1].punchedAt.getTime()) {
      throw new Error('O relógio do computador está anterior ao último ponto registrado.')
    }
    const punch = await prisma.punch.create({
      data: { employeeId, date, sequence: rows.length + 1, punchedAt: now },
    })
    return { id: punch.id, sequence: punch.sequence, punchedAt: punch.punchedAt.toISOString() }
  })

  ipcMain.handle('adjustment:request', async (_event, input: CreateAdjustmentInput) => {
    await assertEmployee(input.employeeId)
    parseDateKey(input.date)
    if (!Number.isInteger(input.sequence) || input.sequence < 1 || input.sequence > 4) {
      throw new Error('Selecione um dos quatro pontos do dia.')
    }
    const requestedAt = new Date(input.requestedAt)
    if (Number.isNaN(requestedAt.getTime()) || dateKey(requestedAt) !== input.date) {
      throw new Error('O horário solicitado precisa pertencer à data selecionada.')
    }
    if (requestedAt.getTime() > Date.now()) throw new Error('Não é possível solicitar um horário futuro.')
    const reason = input.reason.trim()
    if (reason.length < 5) throw new Error('Descreva o motivo do ajuste (mínimo de 5 caracteres).')
    const pending = await prisma.adjustment.findFirst({
      where: { employeeId: input.employeeId, date: input.date, sequence: input.sequence, status: 'PENDING' },
    })
    if (pending) throw new Error('Já existe uma solicitação pendente para esse ponto.')
    await prisma.adjustment.create({
      data: { ...input, requestedAt, reason, status: 'PENDING' },
    })
  })

  ipcMain.handle('adjustment:review', async (_event, input: { id: number; pin: string; approve: boolean }) => {
    await assertAdminPin(input.pin)
    const adjustment = await prisma.adjustment.findUnique({ where: { id: input.id } })
    if (!adjustment || adjustment.status !== 'PENDING') throw new Error('Esta solicitação não está mais pendente.')
    if (input.approve) {
      const punches = await prisma.punch.findMany({
        where: { employeeId: adjustment.employeeId, date: adjustment.date },
        orderBy: { sequence: 'asc' },
      })
      const previousSequences = Array.from({ length: adjustment.sequence - 1 }, (_, index) => index + 1)
      if (previousSequences.some((sequence) => !punches.some((punch) => punch.sequence === sequence))) {
        throw new Error('Registre ou ajuste os pontos anteriores antes de aprovar este horário.')
      }
      const requested = adjustment.requestedAt.getTime()
      const previous = punches.find((punch) => punch.sequence === adjustment.sequence - 1)
      const next = punches.find((punch) => punch.sequence === adjustment.sequence + 1)
      if (previous && requested < previous.punchedAt.getTime()) {
        throw new Error('O horário precisa ser posterior ao ponto anterior.')
      }
      if (next && requested > next.punchedAt.getTime()) {
        throw new Error('O horário precisa ser anterior ao próximo ponto.')
      }
    }
    await prisma.$transaction(async (transaction) => {
      if (input.approve) {
        await transaction.punch.upsert({
          where: {
            employeeId_date_sequence: {
              employeeId: adjustment.employeeId,
              date: adjustment.date,
              sequence: adjustment.sequence,
            },
          },
          create: {
            employeeId: adjustment.employeeId,
            date: adjustment.date,
            sequence: adjustment.sequence,
            punchedAt: adjustment.requestedAt,
          },
          update: { punchedAt: adjustment.requestedAt },
        })
      }
      await transaction.adjustment.update({
        where: { id: adjustment.id },
        data: { status: input.approve ? 'APPROVED' : 'REJECTED', reviewedAt: new Date() },
      })
    })
  })

  ipcMain.handle('workdays:set', async (_event, workdays: boolean[]) => {
    if (workdays.length !== 7 || workdays.some((value) => typeof value !== 'boolean')) {
      throw new Error('Selecione a jornada para os sete dias da semana.')
    }
    await prisma.$transaction(
      workdays.map((isWorkday, weekday) =>
        prisma.workday.upsert({ where: { weekday }, create: { weekday, isWorkday }, update: { isWorkday } }),
      ),
    )
  })

  ipcMain.handle('holiday:create', async (_event, input: HolidayView) => {
    parseDateKey(input.date)
    const name = input.name.trim()
    if (!name) throw new Error('Informe o nome do feriado.')
    await prisma.holiday.upsert({ where: { date: input.date }, create: { date: input.date, name }, update: { name } })
  })

  ipcMain.handle('holiday:delete', (_event, date: string) => prisma.holiday.delete({ where: { date } }))

  ipcMain.handle('admin-pin:set', async (_event, input: { newPin: string; currentPin?: string }) => {
    if (!/^\d{6,12}$/.test(input.newPin)) throw new Error('O PIN deve ter entre 6 e 12 números.')
    const configured = await prisma.setting.findUnique({ where: { key: 'adminPinHash' } })
    if (configured) {
      if (!input.currentPin) throw new Error('Informe o PIN atual do gestor.')
      await assertAdminPin(input.currentPin)
    }
    const { salt, hash } = hashPin(input.newPin)
    await prisma.$transaction([
      prisma.setting.upsert({ where: { key: 'adminPinSalt' }, create: { key: 'adminPinSalt', value: salt }, update: { value: salt } }),
      prisma.setting.upsert({ where: { key: 'adminPinHash' }, create: { key: 'adminPinHash', value: hash }, update: { value: hash } }),
    ])
  })

  ipcMain.handle('report:export', async (_event, input: { employeeId: number; month: string }) => {
    const employee = await assertEmployee(input.employeeId)
    if (!/^\d{4}-\d{2}$/.test(input.month)) throw new Error('Período do relatório inválido.')
    const [year, monthNumber] = input.month.split('-').map(Number)
    const monthStart = new Date(year, monthNumber - 1, 1)
    if (monthStart.getFullYear() !== year || monthStart.getMonth() !== monthNumber - 1) {
      throw new Error('Período do relatório inválido.')
    }
    const lastDate = new Date(year, monthNumber, 0).getDate()
    const start = dateKey(monthStart)
    const end = dateKey(new Date(year, monthNumber - 1, lastDate))
    const [punches, holidayRows, workdayRows] = await Promise.all([
      prisma.punch.findMany({ where: { employeeId: employee.id, date: { gte: start, lte: end } }, orderBy: [{ date: 'asc' }, { sequence: 'asc' }] }),
      prisma.holiday.findMany({ where: { date: { gte: start, lte: end } } }),
      prisma.workday.findMany(),
    ])
    const grouped = new Map<string, typeof punches>()
    for (const punch of punches) {
      const group = grouped.get(punch.date) ?? []
      group.push(punch)
      grouped.set(punch.date, group)
    }
    const holidayDates = new Set(holidayRows.map((holiday) => holiday.date))
    const workdays = new Set(workdayRows.filter((row) => row.isWorkday).map((row) => row.weekday))
    const reportDays = Array.from({ length: lastDate }, (_, index) => {
      const date = dateKey(new Date(year, monthNumber - 1, index + 1))
      const isWorkday = workdays.has(new Date(`${date}T12:00:00`).getDay()) && !holidayDates.has(date)
      const day = makeDayView(date, grouped.get(date) ?? [], isWorkday, employee.minutesPerDay)
      return { ...day, holidayName: holidayRows.find((holiday) => holiday.date === date)?.name }
    })
    const result = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: `relatorio-ponto-${employee.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${input.month}.pdf`,
      filters: [{ name: 'Documento PDF', extensions: ['pdf'] }],
    })
    if (result.canceled || !result.filePath) return null
    const pdf = new PDFDocument({ size: 'A4', margin: 38, bufferPages: false, info: { Title: 'Relatório mensal de ponto' } })
    const pending = new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = []
      pdf.on('data', (chunk: Buffer) => chunks.push(chunk))
      pdf.on('end', () => resolve(Buffer.concat(chunks)))
      pdf.on('error', reject)
    })
    const contentWidth = pdf.page.width - 76
    const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(monthStart)
    pdf.fillColor('#233047').font('Helvetica-Bold').fontSize(17).text('Relatório mensal de ponto', 38, 38)
    pdf.fillColor('#68758a').font('Helvetica').fontSize(9).text(`Período: ${monthName}`, 38, 62)
    pdf.fillColor('#233047').font('Helvetica-Bold').fontSize(10).text(employee.fullName, 38, 84)
    pdf.fillColor('#68758a').font('Helvetica').fontSize(9)
      .text(`CPF: ${employee.cpf}     Carga diária: ${Math.floor(employee.minutesPerDay / 60)}h${String(employee.minutesPerDay % 60).padStart(2, '0')}`, 38, 100)

    const columns = [
      { label: 'Data', width: 60 },
      { label: 'Dia', width: 55 },
      { label: 'Entrada', width: 55 },
      { label: 'Almoço', width: 55 },
      { label: 'Retorno', width: 55 },
      { label: 'Saída', width: 55 },
      { label: 'Total', width: 55 },
      { label: 'Saldo', width: 55 },
    ]
    const totalColumns = columns.reduce((sum, column) => sum + column.width, 0)
    columns[columns.length - 1].width += contentWidth - totalColumns
    let y = 125
    pdf.rect(38, y, contentWidth, 20).fill('#edf1f6')
    pdf.fillColor('#39465c').font('Helvetica-Bold').fontSize(7.5)
    let x = 42
    for (const column of columns) {
      pdf.text(column.label, x, y + 6, { width: column.width - 4, align: 'left' })
      x += column.width
    }
    y += 20
    const weekdayFormatter = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
    const timeText = (value: string | undefined) => value ? new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '—'
    for (const [index, day] of reportDays.entries()) {
      if (index % 2 === 1) pdf.rect(38, y, contentWidth, 16).fill('#f8f9fb')
      const weekday = weekdayFormatter.format(parseDateKey(day.date)).replace('.', '')
      const values = [
        `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`,
        weekday,
        timeText(day.punches.find((punch) => punch.sequence === 1)?.punchedAt),
        timeText(day.punches.find((punch) => punch.sequence === 2)?.punchedAt),
        timeText(day.punches.find((punch) => punch.sequence === 3)?.punchedAt),
        timeText(day.punches.find((punch) => punch.sequence === 4)?.punchedAt),
        day.workedMinutes === null ? '—' : formatMinutes(day.workedMinutes),
        day.balanceMinutes === null ? '—' : formatSignedMinutes(day.balanceMinutes),
      ]
      pdf.fillColor(day.holidayName ? '#bd6a18' : '#38455a').font('Helvetica').fontSize(7.5)
      x = 42
      for (const [columnIndex, column] of columns.entries()) {
        pdf.text(values[columnIndex], x, y + 4, { width: column.width - 5, align: columnIndex === 0 ? 'left' : 'center', ellipsis: true })
        x += column.width
      }
      y += 16
    }
    y += 12
    pdf.fillColor('#68758a').font('Helvetica').fontSize(8)
      .text('* Dias com menos de quatro marcações não entram no cálculo do banco de horas.', 38, y)
    y += 50
    const signatureWidth = (contentWidth - 36) / 2
    for (const [index, label] of ['Assinatura do colaborador', 'Assinatura do responsável'].entries()) {
      const lineX = 38 + index * (signatureWidth + 36)
      pdf.moveTo(lineX, y + 24).lineTo(lineX + signatureWidth, y + 24).strokeColor('#aab2bf').stroke()
      pdf.fillColor('#68758a').font('Helvetica').fontSize(8).text(label, lineX, y + 29, { width: signatureWidth, align: 'center' })
    }
    pdf.end()
    await writeFile(result.filePath, await pending)
    return result.filePath
  })
}

const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
const formatSignedMinutes = (minutes: number) => `${minutes < 0 ? '-' : '+'}${formatMinutes(Math.abs(minutes))}`

app.setAppUserModelId('br.com.ponto.desktop')

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  await initializeDatabase()
  registerHandlers()
  initializeUpdater()
  await createWindow()
  if (app.isPackaged) void checkForUpdates()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
}).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  dialog.showErrorBox('Não foi possível iniciar o Ponto', message)
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (prisma) void prisma.$disconnect()
})
