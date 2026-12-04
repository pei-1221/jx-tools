import { resultVersion, versionById } from './project.ts'
import type { AttendanceState, Project } from './project.ts'
import { normalizeLeaveWorkspace, type AttendanceWorkspace } from './attendance-workbench/types.ts'
import { calculateAttendance } from './attendance-data.ts'
import { readAttendanceSource } from './attendance-workbench/source.ts'
import { calculateWorkbench } from './attendance-workbench/calculate.ts'
import { makeAttendanceReports } from './attendance-workbench/reports.ts'
import { validateWorkspace } from './attendance-workbench/rules.ts'

export const attendancePolicy = 'attendance-v12-unified-personal-leave'

/** 将旧项目中的考勤策略转成当前表示。 */
export function upgradeAttendancePolicy(project: Project): Project {
  const state = project.modules.attendance
  if (!state.workbench) return project
  const workbench = normalizeLeaveWorkspace(state.workbench)
  if (state.calculated && (state.calculationPolicy !== attendancePolicy || workbench !== state.workbench))
    return persistAttendance(project, { ...state, workbench })
  if (workbench === state.workbench) return project
  return { ...project, modules: { ...project.modules, attendance: { ...state, workbench } } }
}

/** 把考勤数据和设置写回项目。 */
export function persistAttendance(
  current: Project,
  state: AttendanceState
): Project {
  state = { ...state, calculationPolicy: attendancePolicy }
  const data = versionById(current, state.inputId)
  const result = state.workbench
    ? (/* 识别考勤人员、日期、打卡证据与源表位置，组合班次、打卡和补充记录计算工作台结果。 */ () => {
        const source = readAttendanceSource(
          data,
          state.config.month,
          state.config.mapping, !!state.workbench?.roster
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
export type AttendanceSaveKind = 'records' | 'symbols' | 'roster'

/** Produce one complete snapshot before writing: records and results never diverge. */
/** 把更新后的考勤工作区写入当前项目，并按模块约定更新计算状态。 */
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
  if (kind === 'roster') {
    const next = { ...(state.workbench ?? workbench), roster: workbench.roster }
    return {
      ...current,
      lastTool: 'attendance',
      modules: { ...current.modules, attendance: {
        ...state, workbench: next, calculated: false, choices: {}, detailId: undefined, summaryId: undefined,
      } },
    }
  }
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
