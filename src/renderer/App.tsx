import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  Activity,
  BadgeCheck,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  ClipboardList,
  Clock3,
  Download,
  Fingerprint,
  House,
  KeyRound,
  LoaderCircle,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import appIcon from './app-icon.svg'
import { PUNCH_LABELS, type AdjustmentView, type AppSnapshot, type CreateEmployeeInput, type Employee, type UpdateStatus } from '../shared/types'

type Section = 'dashboard' | 'solicitacoes' | 'calendario' | 'usuarios'

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const weekdayFull = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']

const localDate = (date = new Date()) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const localDateTime = (date = new Date()) => `${localDate(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

const dateLabel = (value: string, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' }) =>
  new Intl.DateTimeFormat('pt-BR', options).format(new Date(`${value}T12:00:00`))

const timeLabel = (value: string) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value))

const duration = (minutes: number) => {
  const sign = minutes < 0 ? '-' : ''
  const absolute = Math.abs(minutes)
  return `${sign}${Math.floor(absolute / 60)}h${String(absolute % 60).padStart(2, '0')}`
}

const signedDuration = (minutes: number) => `${minutes > 0 ? '+' : ''}${duration(minutes)}`

const cpfMask = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 11)
  return digits
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null)
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | undefined>()
  const [section, setSection] = useState<Section>('dashboard')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [clock, setClock] = useState(() => new Date())
  const [reviewTarget, setReviewTarget] = useState<{ id: number; approve: boolean } | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ status: 'unsupported' })

  const refresh = useCallback(async (employeeId = selectedEmployeeId) => {
    if (!window.ponto?.getSnapshot) throw new Error('A comunicação com o aplicativo não foi carregada. Reinicie o Ponto.')
    const next = await window.ponto.getSnapshot(employeeId)
    setSnapshot(next)
    setSelectedEmployeeId(next.selectedEmployeeId ?? undefined)
  }, [selectedEmployeeId])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void refresh().catch((reason: unknown) => setError(errorMessage(reason)))
    }, 0)
    const timer = window.setInterval(() => setClock(new Date()), 1000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(timer)
    }
  }, [refresh])

  useEffect(() => {
    let disposed = false
    const unsubscribe = window.ponto.onUpdateStatus(setUpdateStatus)
    void window.ponto.getUpdateStatus().then((status) => {
      if (!disposed) setUpdateStatus(status)
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [])

  const updateButtonBusy = ['checking', 'available', 'downloading'].includes(updateStatus.status)
  const updateButtonLabel = updateStatus.status === 'downloaded'
    ? 'Atualizar agora'
    : updateStatus.status === 'checking'
      ? 'Verificando…'
      : updateStatus.status === 'available'
        ? 'Preparando…'
        : updateStatus.status === 'downloading'
          ? `Baixando ${updateStatus.percent}%`
          : updateStatus.status === 'error'
            ? 'Tentar novamente'
            : 'Verificar atualizações'

  const handleUpdateButton = () => {
    if (updateStatus.status === 'downloaded') {
      void window.ponto.installUpdate().catch((reason: unknown) => {
        setUpdateStatus({ status: 'error', message: errorMessage(reason) })
      })
      return
    }
    void window.ponto.checkForUpdates().then(setUpdateStatus)
  }

  const currentEmployee = useMemo(
    () => snapshot?.employees.find((employee) => employee.id === selectedEmployeeId) ?? snapshot?.employees[0],
    [selectedEmployeeId, snapshot?.employees],
  )

  const run = async (operation: () => Promise<unknown>, message: string, employeeId = selectedEmployeeId): Promise<boolean> => {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await operation()
      await refresh(employeeId)
      setSuccess(message)
      return true
    } catch (reason) {
      setError(errorMessage(reason))
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!snapshot) {
    return <div className="loading-screen">{error ? <div className="startup-error"><CircleAlert size={22} /><strong>Não foi possível carregar seus dados.</strong><span>{error}</span><button className="button button-secondary" onClick={() => { setError(''); void refresh().catch((reason: unknown) => setError(errorMessage(reason))) }}>Tentar novamente</button></div> : <><LoaderCircle className="spin" size={28} /><span>Preparando seu espaço de trabalho…</span></>}</div>
  }

  if (!snapshot.adminPinConfigured) {
    return <PinSetup onSave={(pin) => run(() => window.ponto.setAdminPin({ newPin: pin }), 'PIN do gestor configurado.')} busy={busy} error={error} />
  }

  if (snapshot.employees.length === 0) {
    return (
      <Onboarding
        busy={busy}
        error={error}
        onCreate={async (input) => {
          setBusy(true)
          setError('')
          try {
            const employee = await window.ponto.createEmployee(input)
            await refresh(employee.id)
            setSuccess('Colaborador cadastrado com sucesso.')
          } catch (reason) {
            setError(errorMessage(reason))
          } finally {
            setBusy(false)
          }
        }}
      />
    )
  }

  const todayKey = localDate()
  const today = snapshot.days.find((day) => day.date === todayKey)
  const navItems: Array<{ id: Section; label: string; icon: typeof House }> = [
    { id: 'dashboard', label: 'Visão geral', icon: House },
    { id: 'solicitacoes', label: 'Ajustes de ponto', icon: ClipboardList },
    { id: 'calendario', label: 'Jornada e feriados', icon: CalendarDays },
    { id: 'usuarios', label: 'Colaboradores', icon: Users },
  ]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><img className="brand-mark" src={appIcon} alt="" /><span>Ponto<span className="brand-dot">.</span></span></div>
        <div className="workspace-label">ESPAÇO DE TRABALHO</div>
        <nav className="side-nav" aria-label="Navegação principal">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${section === id ? 'selected' : ''}`} onClick={() => setSection(id)}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === 'solicitacoes' && snapshot.adjustments.some((adjustment) => adjustment.status === 'PENDING') && <span className="nav-count">{snapshot.adjustments.filter((adjustment) => adjustment.status === 'PENDING').length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card"><ShieldCheck size={16} /><div><strong>Seus dados, no seu PC</strong><span>Banco local protegido</span></div></div>
          <div className="sidebar-version"><span className="status-dot" /> Aplicativo atualizado</div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb">Meu espaço <span>/</span> <strong>{navItems.find((item) => item.id === section)?.label}</strong></div>
          <div className="topbar-actions">
            <span className="today-chip"><span className="status-dot" /> {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' }).format(clock)}</span>
            <div className="topbar-divider" />
            <label className="employee-select-wrap" aria-label="Selecionar colaborador">
              <span className="avatar avatar-small">{currentEmployee ? initials(currentEmployee.fullName) : '—'}</span>
              <select
                className="employee-select"
                value={currentEmployee?.id ?? ''}
                onChange={(event) => {
                  const id = Number(event.target.value)
                  setSelectedEmployeeId(id)
                  void refresh(id).catch((reason: unknown) => setError(errorMessage(reason)))
                }}
              >
                {snapshot.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
              </select>
              <ChevronDown size={14} className="select-chevron" />
            </label>
            {updateStatus.status !== 'unsupported' && (
              <button
                className={`button update-button ${updateStatus.status === 'downloaded' ? 'button-primary' : 'button-secondary'}`}
                onClick={handleUpdateButton}
                disabled={updateButtonBusy}
                title={updateStatus.status === 'error' ? updateStatus.message : undefined}
                aria-label={updateButtonLabel}
              >
                {updateButtonBusy
                  ? <LoaderCircle className="spin" size={14} />
                  : updateStatus.status === 'downloaded'
                    ? <Download size={14} />
                    : <RefreshCw size={14} />}
                {updateButtonLabel}
              </button>
            )}
          </div>
        </header>

        <div className="content-area">
          {(error || success) && <div className={`toast ${error ? 'toast-error' : 'toast-success'}`} role="status"><span>{error ? <CircleAlert size={17} /> : <CircleCheck size={17} />}</span><span>{error || success}</span><button onClick={() => { setError(''); setSuccess('') }} aria-label="Fechar mensagem"><X size={16} /></button></div>}
          {section === 'dashboard' && currentEmployee && today && (
            <Dashboard
              snapshot={snapshot}
              employee={currentEmployee}
              today={today}
              now={clock}
              busy={busy}
              onPunch={() => run(() => window.ponto.addPunch(currentEmployee.id), 'Ponto registrado com sucesso.')}
              onRequest={() => setSection('solicitacoes')}
              onExport={() => run(async () => {
                const path = await window.ponto.exportReport({ employeeId: currentEmployee.id, month: snapshot.month })
                if (!path) throw new Error('Exportação cancelada.')
              }, 'Relatório PDF exportado.')}
            />
          )}
          {section === 'solicitacoes' && currentEmployee && (
            <RequestsPage
              snapshot={snapshot}
              employee={currentEmployee}
              busy={busy}
              onRequest={(input) => run(() => window.ponto.requestAdjustment(input), 'Solicitação enviada para aprovação.')}
              onReview={(id, approve) => {
                setError('')
                setReviewTarget({ id, approve })
              }}
            />
          )}
          {section === 'calendario' && <SchedulePage snapshot={snapshot} busy={busy} onSaveDays={(days) => run(() => window.ponto.setWorkdays(days), 'Jornada semanal atualizada.')} onAddHoliday={(holiday) => run(() => window.ponto.createHoliday(holiday), 'Feriado cadastrado.')} onDeleteHoliday={(date) => run(() => window.ponto.deleteHoliday(date), 'Feriado removido.')} />}
          {section === 'usuarios' && <EmployeesPage snapshot={snapshot} busy={busy} onCreate={async (input) => {
            setBusy(true)
            setError('')
            try {
              const employee = await window.ponto.createEmployee(input)
              await refresh(employee.id)
              setSuccess('Colaborador cadastrado.')
            } catch (reason) {
              setError(errorMessage(reason))
            } finally {
              setBusy(false)
            }
          }} onSetPin={(pin, currentPin) => run(() => window.ponto.setAdminPin({ newPin: pin, currentPin }), 'PIN do gestor alterado.')} />}
          {reviewTarget && (() => {
            const adjustment = snapshot.adjustments.find((item) => item.id === reviewTarget.id)
            if (!adjustment) return null
            return <Modal title={reviewTarget.approve ? 'Aprovar ajuste de ponto' : 'Recusar ajuste de ponto'} onClose={() => setReviewTarget(null)}>
              <ApprovalForm
                adjustment={adjustment}
                approve={reviewTarget.approve}
                busy={busy}
                error={error}
                onCancel={() => setReviewTarget(null)}
                onSubmit={async (pin) => {
                  const reviewed = await run(
                    () => window.ponto.reviewAdjustment({ id: adjustment.id, pin, approve: reviewTarget.approve }),
                    reviewTarget.approve ? 'Ajuste aprovado e registrado.' : 'Solicitação recusada.',
                  )
                  if (reviewed) setReviewTarget(null)
                  return reviewed
                }}
              />
            </Modal>
          })()}
        </div>
      </main>
    </div>
  )
}

function Dashboard({ snapshot, employee, today, now, busy, onPunch, onRequest, onExport }: {
  snapshot: AppSnapshot
  employee: Employee
  today: NonNullable<AppSnapshot['days'][number]>
  now: Date
  busy: boolean
  onPunch: () => void
  onRequest: () => void
  onExport: () => void
}) {
  const [showReport, setShowReport] = useState(false)
  const nextSequence = today.punches.length
  const isFinished = nextSequence >= 4
  const expectedProgress = Math.min(100, Math.round((nextSequence / 4) * 100))
  const title = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(now)
  const recent = [...snapshot.days].reverse().filter((day) => day.punches.length > 0).slice(0, 6).reverse()
  const upcomingName = PUNCH_LABELS[nextSequence] ?? 'Jornada concluída'

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div><p className="eyebrow">{dateLabel(localDate(now), { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>Olá, {employee.fullName.split(' ')[0]} <span className="wave">👋</span></h1><p className="muted">Acompanhe sua jornada e seu banco de horas.</p></div>
        <button className="button button-secondary" onClick={onExport}><Download size={16} /> Exportar relatório</button>
      </section>

      <section className="summary-grid">
        <article className="summary-card balance-card"><div className="summary-top"><span>Banco de horas</span><span className="summary-icon icon-green"><Wallet size={17} /></span></div><div className={`summary-number ${snapshot.bankMinutes < 0 ? 'negative' : ''}`}>{signedDuration(snapshot.bankMinutes)}</div><div className="summary-foot"><span className="balance-indicator" /> Saldo acumulado</div></article>
        <article className="summary-card"><div className="summary-top"><span>Saldo do mês</span><span className="summary-icon icon-blue"><Activity size={17} /></span></div><div className={`summary-number ${snapshot.monthBalanceMinutes < 0 ? 'negative' : ''}`}>{signedDuration(snapshot.monthBalanceMinutes)}</div><div className="summary-foot">{title}</div></article>
        <article className="summary-card"><div className="summary-top"><span>Dias completos</span><span className="summary-icon icon-purple"><BadgeCheck size={17} /></span></div><div className="summary-number">{snapshot.completedDays}<span className="number-unit"> dias</span></div><div className="summary-foot">com as quatro marcações</div></article>
        <article className="summary-card"><div className="summary-top"><span>Carga diária</span><span className="summary-icon icon-orange"><Clock3 size={17} /></span></div><div className="summary-number">{duration(employee.minutesPerDay)}</div><div className="summary-foot">jornada prevista</div></article>
      </section>

      <section className="dashboard-columns">
        <article className="panel punch-panel">
          <div className="panel-heading"><div><p className="eyebrow">REGISTRO DE HOJE</p><h2>Marcação de ponto</h2></div><span className="live-clock"><span className="status-dot" /> {new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now)}</span></div>
          <div className="punch-progress"><div><span>Progresso da jornada</span><strong>{nextSequence} de 4 pontos</strong></div><div className="progress-track"><span style={{ width: `${expectedProgress}%` }} /></div></div>
          <div className="punch-list">
            {PUNCH_LABELS.map((label, index) => {
              const punch = today.punches.find((item) => item.sequence === index + 1)
              const isNext = !punch && index === nextSequence
              return <div key={label} className={`punch-row ${punch ? 'punch-done' : ''} ${isNext ? 'punch-next' : ''}`}>
                <span className="punch-step">{punch ? <Check size={15} /> : String(index + 1).padStart(2, '0')}</span>
                <div className="punch-description"><strong>{label}</strong><span>{punch ? 'Registrado' : isNext ? 'Próxima marcação' : 'Aguardando'}</span></div>
                <span className="punch-time">{punch ? timeLabel(punch.punchedAt) : '— — : — —'}</span>
              </div>
            })}
          </div>
          <button className="button button-primary punch-button" disabled={busy || isFinished} onClick={onPunch}>{busy ? <LoaderCircle className="spin" size={17} /> : isFinished ? <CircleCheck size={17} /> : <Fingerprint size={17} />}{isFinished ? 'Jornada registrada' : `Registrar ${upcomingName.toLocaleLowerCase('pt-BR')}`}</button>
          <div className="punch-note"><CircleDashed size={15} /><span>{today.isWorkday ? 'Dias incompletos não entram no saldo até que os quatro pontos sejam registrados.' : 'Hoje é folga ou feriado. As horas trabalhadas serão creditadas no banco.'}</span></div>
        </article>

        <article className="panel month-panel">
          <div className="panel-heading"><div><p className="eyebrow">ACOMPANHAMENTO</p><h2>Resumo do mês</h2></div><span className="month-label">{title}</span></div>
          <div className="month-highlight"><div className="month-highlight-icon"><CalendarDays size={18} /></div><div><strong>{snapshot.completedDays} dias completos</strong><span>{snapshot.days.filter((day) => day.punches.length > 0 && !day.isComplete).length} dias incompletos ignorados no saldo</span></div></div>
          <div className="month-table-wrap"><table className="data-table month-table"><thead><tr><th>Data</th><th>Marcações</th><th>Horas</th><th>Saldo</th></tr></thead><tbody>
            {recent.length === 0 && <tr><td colSpan={4} className="empty-table">Nenhuma marcação neste mês.</td></tr>}
            {recent.map((day) => <tr key={day.date}><td><strong>{dateLabel(day.date)}</strong><span className="table-weekday">{weekdayFull[new Date(`${day.date}T12:00:00`).getDay()].split('-')[0]}</span></td><td><span className={`table-tag ${day.isComplete ? 'tag-complete' : 'tag-pending'}`}>{day.punches.length}/4</span></td><td>{day.workedMinutes === null ? '—' : duration(day.workedMinutes)}</td><td className={day.balanceMinutes === null ? 'muted' : day.balanceMinutes < 0 ? 'negative' : 'positive'}>{day.balanceMinutes === null ? '—' : signedDuration(day.balanceMinutes)}</td></tr>)}
          </tbody></table></div>
          <div className="month-footer"><span>Relatório do mês</span><button className="text-button" onClick={() => setShowReport(true)}>Visualizar <span aria-hidden="true">→</span></button></div>
        </article>
      </section>

      <section className="bottom-hint"><div className="hint-icon"><ShieldCheck size={17} /></div><div><strong>Precisa corrigir um registro?</strong><span>Solicite um ajuste e aguarde a aprovação do gestor para atualizar seu saldo.</span></div><button className="text-button" onClick={onRequest}>Solicitar ajuste <span aria-hidden="true">→</span></button></section>
      {showReport && <Modal title="Prévia do relatório" onClose={() => setShowReport(false)}><ReportPreview snapshot={snapshot} employee={employee} onExport={onExport} onClose={() => setShowReport(false)} /></Modal>}
    </div>
  )
}

function RequestsPage({ snapshot, employee, busy, onRequest, onReview }: {
  snapshot: AppSnapshot
  employee: Employee
  busy: boolean
  onRequest: (input: { employeeId: number; date: string; sequence: number; requestedAt: string; reason: string }) => void
  onReview: (id: number, approve: boolean) => void
}) {
  const [showForm, setShowForm] = useState(false)
  const adjustments = snapshot.adjustments
  const pending = adjustments.filter((item) => item.status === 'PENDING')
  return (
    <div className="page-stack">
      <section className="page-title-row"><div><p className="eyebrow">JORNADA E CORREÇÕES</p><h1>Ajustes de ponto</h1><p className="muted">Solicite uma correção ou revise pedidos pendentes com o PIN do gestor.</p></div><button className="button button-primary" onClick={() => setShowForm(true)}><Plus size={17} /> Solicitar ajuste</button></section>
      <section className="request-overview"><div className="request-overview-icon"><ClipboardList size={20} /></div><div><strong>{pending.length} solicitações aguardando aprovação</strong><span>Apenas ajustes aprovados atualizam o registro e o banco de horas.</span></div><span className="request-count">{pending.length}</span></section>
      <section className="panel request-panel"><div className="panel-heading"><div><p className="eyebrow">HISTÓRICO</p><h2>Solicitações recentes</h2></div><span className="muted small">Últimos 100 pedidos</span></div>
        {adjustments.length === 0 ? <EmptyState icon={<ClipboardList size={21} />} title="Nenhuma solicitação" description="Os pedidos de ajuste enviados aparecerão aqui." /> : <div className="request-list">{adjustments.map((adjustment) => <RequestCard key={adjustment.id} adjustment={adjustment} busy={busy} onReview={onReview} />)}</div>}
      </section>
      {showForm && <Modal title="Solicitar ajuste de ponto" onClose={() => setShowForm(false)}><AdjustmentForm snapshot={snapshot} employee={employee} busy={busy} onSubmit={(input) => { onRequest(input); setShowForm(false) }} onCancel={() => setShowForm(false)} /></Modal>}
    </div>
  )
}

function RequestCard({ adjustment, busy, onReview }: { adjustment: AdjustmentView; busy: boolean; onReview: (id: number, approve: boolean) => void }) {
  const status = { PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Recusado' }[adjustment.status]
  const icon = adjustment.status === 'PENDING' ? <Clock3 size={15} /> : adjustment.status === 'APPROVED' ? <CircleCheck size={15} /> : <CircleAlert size={15} />
  return <article className="request-card"><div className="request-card-icon"><Clock3 size={17} /></div><div className="request-card-main"><div className="request-card-title"><strong>{PUNCH_LABELS[adjustment.sequence - 1]}</strong><span className={`status-pill status-${adjustment.status.toLowerCase()}`}>{icon}{status}</span></div><div className="request-card-meta"><span>{adjustment.employeeName}</span><span>·</span><span>{dateLabel(adjustment.date, { day: '2-digit', month: 'long', year: 'numeric' })}</span><span>·</span><span>{timeLabel(adjustment.requestedAt)}</span></div><p>{adjustment.reason}</p></div>{adjustment.status === 'PENDING' && <div className="request-actions"><button className="button button-approve" disabled={busy} onClick={() => onReview(adjustment.id, true)}><Check size={15} /> Aprovar</button><button className="button button-reject" disabled={busy} onClick={() => onReview(adjustment.id, false)}><X size={15} /> Recusar</button></div>}</article>
}

function ApprovalForm({ adjustment, approve, busy, error, onSubmit, onCancel }: {
  adjustment: AdjustmentView
  approve: boolean
  busy: boolean
  error: string
  onSubmit: (pin: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [pin, setPin] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void onSubmit(pin)
  }
  return <form className="form-stack" onSubmit={submit}>
    <div className="form-callout"><ShieldCheck size={17} /><span>{approve ? 'A aprovação vai atualizar o horário do ponto e recalcular o saldo.' : 'A solicitação será recusada e o horário atual será mantido.'}</span></div>
    <div className="approval-summary"><strong>{adjustment.employeeName}</strong><span>{PUNCH_LABELS[adjustment.sequence - 1]} · {dateLabel(adjustment.date, { day: '2-digit', month: 'long', year: 'numeric' })} às {timeLabel(adjustment.requestedAt)}</span></div>
    <label className="field"><span>PIN do gestor</span><input type="password" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" autoComplete="current-password" placeholder="Digite de 6 a 12 números" minLength={6} maxLength={12} required /></label>
    <FormError error={error} />
    <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button><button type="submit" className={`button ${approve ? 'button-primary' : 'button-danger'}`} disabled={busy || !/^\d{6,12}$/.test(pin)}>{busy ? <LoaderCircle className="spin" size={16} /> : approve ? <Check size={16} /> : <X size={16} />}{approve ? 'Confirmar aprovação' : 'Confirmar recusa'}</button></div>
  </form>
}

function AdjustmentForm({ snapshot, employee, busy, onSubmit, onCancel }: {
  snapshot: AppSnapshot
  employee: Employee
  busy: boolean
  onSubmit: (input: { employeeId: number; date: string; sequence: number; requestedAt: string; reason: string }) => void
  onCancel: () => void
}) {
  const [sequence, setSequence] = useState('1')
  const [requestedAt, setRequestedAt] = useState('')
  const [reason, setReason] = useState('')
  const date = requestedAt.slice(0, 10)
  const selectedDay = snapshot.days.find((day) => day.date === date)
  const currentPunch = selectedDay?.punches.find((punch) => punch.sequence === Number(sequence))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!date || !requestedAt) return
    onSubmit({ employeeId: employee.id, date, sequence: Number(sequence), requestedAt: new Date(requestedAt).toISOString(), reason })
  }
  return <form className="form-stack" onSubmit={submit}>
    <div className="form-callout"><ShieldCheck size={17} /><span>O horário só será alterado depois da aprovação do gestor com PIN.</span></div>
    <label className="field"><span>Colaborador</span><input value={employee.fullName} disabled /></label>
    <label className="field"><span>Data e horário solicitados</span><input type="datetime-local" value={requestedAt} max={localDateTime()} onChange={(event) => setRequestedAt(event.target.value)} required /></label>
    <label className="field"><span>Marcação</span><select value={sequence} onChange={(event) => setSequence(event.target.value)}>{PUNCH_LABELS.map((label, index) => <option key={label} value={index + 1}>{index + 1}. {label}</option>)}</select></label>
    {currentPunch && <p className="current-time-hint">Horário atual: {timeLabel(currentPunch.punchedAt)}</p>}
    <label className="field"><span>Motivo do ajuste</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Descreva brevemente o motivo…" rows={3} minLength={5} required /></label>
    <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button><button type="submit" className="button button-primary" disabled={busy || !requestedAt || reason.trim().length < 5}>{busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Enviar solicitação</button></div>
  </form>
}

function SchedulePage({ snapshot, busy, onSaveDays, onAddHoliday, onDeleteHoliday }: {
  snapshot: AppSnapshot
  busy: boolean
  onSaveDays: (workdays: boolean[]) => void
  onAddHoliday: (holiday: { date: string; name: string }) => void
  onDeleteHoliday: (date: string) => void
}) {
  const [workdays, setWorkdays] = useState(snapshot.workdays)
  const [holidayDate, setHolidayDate] = useState('')
  const [holidayName, setHolidayName] = useState('')
  const upcomingHolidays = snapshot.holidays.filter((holiday) => holiday.date >= localDate()).slice(0, 8)
  const addHoliday = (event: FormEvent) => {
    event.preventDefault()
    onAddHoliday({ date: holidayDate, name: holidayName })
    setHolidayDate('')
    setHolidayName('')
  }
  return <div className="page-stack">
    <section className="page-title-row"><div><p className="eyebrow">CONFIGURAÇÃO DA JORNADA</p><h1>Jornada e feriados</h1><p className="muted">Defina dias de trabalho e datas que contam como folga.</p></div></section>
    <div className="settings-grid">
      <section className="panel schedule-panel"><div className="panel-heading"><div><p className="eyebrow">SEMANA PADRÃO</p><h2>Dias de trabalho</h2></div><span className="summary-icon icon-blue"><CalendarDays size={17} /></span></div><p className="section-description">Trabalho em dias desativados e feriados é creditado integralmente ao banco de horas.</p><div className="weekday-grid">{weekdays.map((day, index) => <button key={day} className={`weekday-toggle ${workdays[index] ? 'weekday-active' : ''}`} onClick={() => setWorkdays((days) => days.map((active, weekday) => weekday === index ? !active : active))}><span className="weekday-short">{day}</span><span className="weekday-long">{weekdayFull[index]}</span><span className={`toggle-switch ${workdays[index] ? 'toggle-on' : ''}`}><span /></span></button>)}</div><div className="schedule-footer"><span>{workdays.filter(Boolean).length} dias configurados por semana</span><button className="button button-primary" disabled={busy} onClick={() => onSaveDays(workdays)}>{busy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Salvar jornada</button></div></section>
      <section className="panel holiday-panel"><div className="panel-heading"><div><p className="eyebrow">DATAS ESPECIAIS</p><h2>Feriados</h2></div><span className="summary-icon icon-orange"><CalendarPlus size={17} /></span></div><form className="holiday-form" onSubmit={addHoliday}><label className="field"><span>Nome do feriado</span><input value={holidayName} onChange={(event) => setHolidayName(event.target.value)} placeholder="Ex.: Independência do Brasil" required /></label><div className="holiday-input-row"><label className="field"><span>Data</span><input type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} required /></label><button type="submit" className="button button-primary" disabled={busy || !holidayDate || !holidayName.trim()}><Plus size={16} /> Adicionar</button></div></form><div className="holiday-list-heading"><strong>Próximos feriados cadastrados</strong><span>{upcomingHolidays.length}</span></div>{upcomingHolidays.length === 0 ? <p className="empty-inline">Nenhum feriado futuro cadastrado.</p> : <div className="holiday-list">{upcomingHolidays.map((holiday) => <div key={holiday.date} className="holiday-row"><span className="holiday-date-icon"><CalendarDays size={15} /></span><div><strong>{holiday.name}</strong><span>{dateLabel(holiday.date, { day: '2-digit', month: 'long', year: 'numeric' })}</span></div><button className="icon-button danger-icon" onClick={() => onDeleteHoliday(holiday.date)} aria-label={`Remover feriado ${holiday.name}`}><Trash2 size={15} /></button></div>)}</div>}</section>
    </div>
    <div className="info-strip"><CircleAlert size={16} /><span>Um dia incompleto não gera crédito ou débito. O saldo diário só é calculado após os quatro registros.</span></div>
  </div>
}

function EmployeesPage({ snapshot, busy, onCreate, onSetPin }: { snapshot: AppSnapshot; busy: boolean; onCreate: (input: CreateEmployeeInput) => void; onSetPin: (pin: string, currentPin?: string) => Promise<boolean> }) {
  const [showForm, setShowForm] = useState(false)
  const [showPin, setShowPin] = useState(false)
  return <div className="page-stack">
    <section className="page-title-row"><div><p className="eyebrow">EQUIPE E ACESSO</p><h1>Colaboradores</h1><p className="muted">Cadastre pessoas e consulte o painel individual de cada uma.</p></div><button className="button button-primary" onClick={() => setShowForm(true)}><UserRound size={16} /> Novo colaborador</button></section>
    <section className="panel employees-panel"><div className="panel-heading"><div><p className="eyebrow">CADASTRO</p><h2>Equipe cadastrada</h2></div><span className="count-chip">{snapshot.employees.length} {snapshot.employees.length === 1 ? 'pessoa' : 'pessoas'}</span></div><div className="employee-list">{snapshot.employees.map((employee) => <div className="employee-card" key={employee.id}><span className="avatar">{initials(employee.fullName)}</span><div className="employee-info"><strong>{employee.fullName}</strong><span>CPF {cpfMask(employee.cpf)}</span></div><div className="employee-hours"><Clock3 size={15} /><span>{duration(employee.minutesPerDay)} por dia</span></div><div className="employee-current">{employee.id === snapshot.selectedEmployeeId ? <span className="status-pill status-approved"><Check size={13} /> Selecionado</span> : <span className="muted small">Disponível no seletor</span>}</div></div>)}</div></section>
    <section className="panel security-panel"><div className="security-icon"><KeyRound size={19} /></div><div className="security-copy"><strong>PIN do gestor</strong><span>Necessário para aprovar ou recusar solicitações de ajuste.</span></div><button className="button button-secondary" onClick={() => setShowPin(true)}><Settings size={15} /> Alterar PIN</button></section>
    {showForm && <Modal title="Cadastrar colaborador" onClose={() => setShowForm(false)}><EmployeeForm busy={busy} onCancel={() => setShowForm(false)} onSubmit={(input) => { onCreate(input); setShowForm(false) }} /></Modal>}
    {showPin && <Modal title="Alterar PIN do gestor" onClose={() => setShowPin(false)}><PinSetup isChange onSave={onCreatePin} busy={busy} error="" /></Modal>}
  </div>

  function onCreatePin(pin: string, currentPin?: string) {
    void onSetPin(pin, currentPin).then((updated) => {
      if (updated) setShowPin(false)
    })
  }
}

function PinSetup({ onSave, busy, error, isChange = false }: { onSave: (pin: string, currentPin?: string) => void; busy: boolean; error: string; isChange?: boolean }) {
  const [currentPin, setCurrentPin] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [localError, setLocalError] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (isChange && !/^\d{6,12}$/.test(currentPin)) return setLocalError('Informe o PIN atual (6 a 12 números).')
    if (!/^\d{6,12}$/.test(pin)) return setLocalError('O PIN deve ter entre 6 e 12 números.')
    if (pin !== confirm) return setLocalError('A confirmação não corresponde ao novo PIN.')
    setLocalError('')
    onSave(pin, isChange ? currentPin : undefined)
  }
  return isChange ? <form className="form-stack" onSubmit={submit}><div className="form-callout"><KeyRound size={17} /><span>Use o PIN atual para definir uma nova credencial de aprovação.</span></div><label className="field"><span>PIN atual</span><input type="password" value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" autoComplete="current-password" required /></label><PinFields pin={pin} confirm={confirm} setPin={setPin} setConfirm={setConfirm} /><FormError error={localError || error} /><div className="modal-actions"><button type="submit" className="button button-primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />} Salvar novo PIN</button></div></form> : <div className="onboarding-screen"><div className="onboarding-card"><div className="onboarding-brand"><img className="brand-mark" src={appIcon} alt="" /> Ponto<span className="brand-dot">.</span></div><div className="onboarding-icon"><KeyRound size={22} /></div><p className="eyebrow">CONFIGURAÇÃO INICIAL</p><h1>Proteja as aprovações</h1><p className="muted">Crie um PIN de gestor para autorizar ajustes de ponto. Ele será armazenado de forma protegida neste computador.</p><form className="form-stack" onSubmit={submit}><PinFields pin={pin} confirm={confirm} setPin={setPin} setConfirm={setConfirm} /><FormError error={localError || error} /><button type="submit" className="button button-primary full-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />} Criar PIN e continuar</button></form><div className="security-foot"><ShieldCheck size={14} /> O PIN nunca é salvo em texto simples.</div></div></div>
}

function PinFields({ pin, confirm, setPin, setConfirm }: { pin: string; confirm: string; setPin: (value: string) => void; setConfirm: (value: string) => void }) {
  return <><label className="field"><span>Novo PIN do gestor</span><input type="password" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" autoComplete="new-password" placeholder="Mínimo de 6 números" minLength={6} required /></label><label className="field"><span>Confirme o PIN</span><input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" autoComplete="new-password" placeholder="Digite novamente" required /></label></>
}

function Onboarding({ busy, error, onCreate }: { busy: boolean; error: string; onCreate: (input: CreateEmployeeInput) => void }) {
  return <div className="onboarding-screen"><div className="onboarding-card onboarding-welcome"><div className="onboarding-brand"><img className="brand-mark" src={appIcon} alt="" /> Ponto<span className="brand-dot">.</span></div><div className="onboarding-icon"><Users size={22} /></div><p className="eyebrow">PRIMEIRO COLABORADOR</p><h1>Vamos começar</h1><p className="muted">Cadastre a primeira pessoa para configurar a jornada e registrar os pontos.</p><EmployeeForm busy={busy} error={error} onSubmit={onCreate} /></div></div>
}

function EmployeeForm({ busy, error = '', onSubmit, onCancel }: { busy: boolean; error?: string; onSubmit: (input: CreateEmployeeInput) => void; onCancel?: () => void }) {
  const [fullName, setFullName] = useState('')
  const [cpf, setCpf] = useState('')
  const [hours, setHours] = useState('8')
  const [minutes, setMinutes] = useState('0')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit({ fullName, cpf: cpf.replace(/\D/g, ''), minutesPerDay: Number(hours) * 60 + Number(minutes) })
  }
  return <form className="form-stack" onSubmit={submit}><label className="field"><span>Nome completo</span><input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Ex.: Maria da Silva" autoComplete="name" required /></label><label className="field"><span>CPF</span><input value={cpfMask(cpf)} onChange={(event) => setCpf(event.target.value)} inputMode="numeric" placeholder="000.000.000-00" autoComplete="off" required /></label><div className="field"><span>Carga horária por dia</span><div className="duration-input"><label><input type="number" min="0" max="24" value={hours} onChange={(event) => setHours(event.target.value)} required /><span>horas</span></label><label><input type="number" min="0" max="59" step="1" value={minutes} onChange={(event) => setMinutes(event.target.value)} required /><span>min</span></label></div></div><FormError error={error} /><div className={`modal-actions ${onCancel ? '' : 'onboarding-actions'}`}>{onCancel && <button type="button" className="button button-secondary" onClick={onCancel}>Cancelar</button>}<button type="submit" className="button button-primary" disabled={busy || !fullName.trim() || !cpf}>{busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Cadastrar colaborador</button></div></form>
}

function ReportPreview({ snapshot, employee, onExport, onClose }: { snapshot: AppSnapshot; employee: Employee; onExport: () => void; onClose: () => void }) {
  return <div className="report-preview"><div className="report-heading"><div><strong>Relatório mensal de ponto</strong><span>{new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(`${snapshot.month}-02T12:00:00`))}</span></div><span className="report-tag">PDF · A4</span></div><div className="report-person"><div><span>Colaborador</span><strong>{employee.fullName}</strong></div><div><span>CPF</span><strong>{cpfMask(employee.cpf)}</strong></div><div><span>Carga diária</span><strong>{duration(employee.minutesPerDay)}</strong></div></div><div className="report-table-wrap"><table className="data-table report-table"><thead><tr><th>Data</th><th>Dia</th><th>Entrada</th><th>Almoço</th><th>Retorno</th><th>Saída</th><th>Total</th></tr></thead><tbody>{snapshot.days.map((day) => <tr key={day.date}><td>{dateLabel(day.date)}</td><td>{weekdayFull[new Date(`${day.date}T12:00:00`).getDay()].slice(0, 3)}</td>{[1, 2, 3, 4].map((sequence) => <td key={sequence}>{day.punches.find((punch) => punch.sequence === sequence) ? timeLabel(day.punches.find((punch) => punch.sequence === sequence)!.punchedAt) : '—'}</td>)}<td>{day.workedMinutes === null ? '—' : duration(day.workedMinutes)}</td></tr>)}</tbody></table></div><div className="report-signatures"><span>Assinatura do colaborador</span><span>Assinatura do responsável</span></div><div className="modal-actions"><button className="button button-secondary" onClick={onClose}>Fechar</button><button className="button button-primary" onClick={onExport}><Download size={16} /> Salvar PDF</button></div></div>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="modal-card" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>{children}</section></div>
}

function EmptyState({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong><p>{description}</p></div>
}

function FormError({ error }: { error: string }) {
  return error ? <div className="form-error"><CircleAlert size={15} /> {error}</div> : null
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Ocorreu um erro inesperado. Tente novamente.'
}

export default App
