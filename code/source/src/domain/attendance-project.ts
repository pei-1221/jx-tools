import { resultVersion, versionById } from './project.ts'
import type { AttendanceState, Project } from './project.ts'
import type { AttendanceWorkspace } from './attendance-workbench/types.ts'
import { calculateAttendance } from './attendance-data.ts'
import { readAttendanceSource } from './attendance-workbench/source.ts'
import { calculateWorkbench } from './attendance-workbench/calculate.ts'
import { makeAttendanceReports } from './attendance-workbench/reports.ts'
import { validateWorkspace } from './attendance-workbench/rules.ts'

export const attendancePolicy = 'attendance-v11-compact-report-notes'

export function upgradeAttendancePolicy(project: Project): Project {
  const state = project.modules.attendance
  return state.calculated &&
    state.workbench &&
    state.calculationPolicy !== attendancePolicy
    ? persistAttendance(project, state)
    : project
}

export function persistAttendance(
  current: Project,
  state: AttendanceState
): Project {
  state = { ...state, calculationPolicy: attendancePolicy }
  const data = versionById(current, state.inputId)
  const result = state.workbench
    ? (() => {
        const source = readAttendanceSource(
          data,
          state.config.month,
          state.config.mapping
        )
        const results = calculateWorkbench(
          source,
          state.config.month,
          state.workbench!
        )
        return {
          ...makeAttendanceReports(
            source,
            results,
            state.config.month,
            state.workbench!
          ),
          blocked: false,
        }
      })()
    : calculateAttendance(data, state)
  if (result.blocked)
    return {
      ...current,
      lastTool: 'attendance',
      modules: {
        ...current.modules,
        attendance: {
          ...state,
          detailId: undefined,
          summaryId: undefined,
        },
      },
    }
  const details = resultVersion(
    data,
    'attendance-detail',
    result.detailRows,
    'attendance',
    state,
    '考勤取卡与冲突核对结果'
  )
  const summary = resultVersion(
    data,
    'attendance-summary',
    result.summaryRows,
    'attendance',
    state,
    '考勤月度汇总'
  )
  return {
    ...current,
    lastTool: 'attendance',
    versions: [...current.versions, details, summary],
    modules: {
      ...current.modules,
      attendance: { ...state, detailId: details.id, summaryId: summary.id },
    },
  }
}

export type AttendanceSaveContext = {
  projectId: string
  revision: number
  inputId: string
  month: string
}
export type AttendanceSaveKind = 'records' | 'symbols'

/** Produce one complete snapshot before writing: records and results never diverge. */
export function updateAttendanceWorkspace(
  current: Project,
  expected: AttendanceSaveContext,
  workbench: AttendanceWorkspace,
  kind: AttendanceSaveKind
): Project {
  const state = current.modules.attendance
  if (
    current.id !== expected.projectId ||
    current.revision !== expected.revision ||
    state.inputId !== expected.inputId ||
    state.config.month !== expected.month
  ) {
    throw new Error(
      '项目或考勤数据已变更，本次未保存，请重新确认员工和日期后重试。'
    )
  }
  validateWorkspace(workbench)
  if (kind === 'symbols') {
    // Symbol editing cannot overwrite a shift or a concurrent supplement draft.
    const next = {
      ...(state.workbench ?? workbench),
      symbols: { ...workbench.symbols },
    }
    return {
      ...current,
      lastTool: 'attendance',
      modules: {
        ...current.modules,
        attendance: { ...state, workbench: next },
      },
    }
  }
  if (!state.calculated)
    throw new Error('请先确认规则并计算考勤，再保存补充记录。')
  // Only supplements and their audit history are accepted from the record editor.
  if (!state.workbench) throw new Error('考勤规则尚未确认。')
  return persistAttendance(current, {
    ...state,
    calculated: true,
    choices: {},
    workbench: {
      ...state.workbench,
      supplements: workbench.supplements,
      journal: workbench.journal,
      ...(workbench.punchOverrides ? { punchOverrides: workbench.punchOverrides } : {}),
      ...(workbench.punchAudit ? { punchAudit: workbench.punchAudit } : {}),
    },
  })
}
