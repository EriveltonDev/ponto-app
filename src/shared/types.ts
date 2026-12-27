export const PUNCH_LABELS = ['Entrada', 'Saída para almoço', 'Volta do almoço', 'Saída'] as const

export interface Employee {
  id: number
  cpf: string
  fullName: string
  minutesPerDay: number
}

export interface PunchView {
  id: number
  sequence: number
  punchedAt: string
}

export interface DayView {
  date: string
  punches: PunchView[]
  isWorkday: boolean
  isComplete: boolean
  workedMinutes: number | null
  balanceMinutes: number | null
}

export interface HolidayView {
  date: string
  name: string
}

export interface AdjustmentView {
  id: number
  employeeId: number
  employeeName: string
  date: string
  sequence: number
  requestedAt: string
  reason: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  createdAt: string
}

export interface AppSnapshot {
  employees: Employee[]
  selectedEmployeeId: number | null
  days: DayView[]
  bankMinutes: number
  monthBalanceMinutes: number
  completedDays: number
  holidays: HolidayView[]
  workdays: boolean[]
  adjustments: AdjustmentView[]
  adminPinConfigured: boolean
  month: string
}

export interface CreateEmployeeInput {
  cpf: string
  fullName: string
  minutesPerDay: number
}

export interface CreateAdjustmentInput {
  employeeId: number
  date: string
  sequence: number
  requestedAt: string
  reason: string
}

export type UpdateStatus =
  | { status: 'unsupported' | 'checking' | 'not-available' }
  | { status: 'available' | 'downloaded'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'error'; message: string }

export interface DesktopApi {
  getSnapshot(employeeId?: number): Promise<AppSnapshot>
  createEmployee(input: CreateEmployeeInput): Promise<Employee>
  addPunch(employeeId: number): Promise<PunchView>
  requestAdjustment(input: CreateAdjustmentInput): Promise<void>
  reviewAdjustment(input: { id: number; pin: string; approve: boolean }): Promise<void>
  setWorkdays(workdays: boolean[]): Promise<void>
  createHoliday(input: HolidayView): Promise<void>
  deleteHoliday(date: string): Promise<void>
  setAdminPin(input: { newPin: string; currentPin?: string }): Promise<void>
  exportReport(input: { employeeId: number; month: string }): Promise<string | null>
  getUpdateStatus(): Promise<UpdateStatus>
  checkForUpdates(): Promise<UpdateStatus>
  installUpdate(): Promise<void>
  onUpdateStatus(listener: (status: UpdateStatus) => void): () => void
}
