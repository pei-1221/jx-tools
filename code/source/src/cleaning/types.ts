export const cleaningOperations = [
  'trim',
  'invisible',
  'collapseSpaces',
  'removeSpaces',
  'upper',
  'lower',
  'halfWidth',
  'fullWidth',
  'replace',
  'number',
  'amount',
  'percent',
  'round',
  'date',
  'time',
  'phone',
  'certificate',
  'email',
  'removeEmptyRows',
  'deduplicate',
  'markDuplicates',
  'required',
  'manualCorrection',
] as const
export type CleaningOperation = (typeof cleaningOperations)[number]
export type CleaningCorrection = {
  inputRow: number
  column: number
  original: import('../domain/spreadsheet.ts').Cell
  value: string
  reason: string
}
export type CleaningStep = {
  id: string
  operation: CleaningOperation
  columns: number[]
  value?: string
  replacement?: string
  format?: string
  keep?: 'first' | 'last'
  digits?: number
  dateOrder?: 'reject' | 'mdy' | 'dmy'
  dateInput?: 'auto' | 'excel'
  dateTime?: 'reject' | 'preserve'
  twoDigitYearBase?: 1900 | 2000
  phoneRegion?: 'cn' | 'generic'
  phoneOutput?: 'local' | 'international'
  certificateMode?: 'cn' | 'generic'
  checkOnly?: boolean
  corrections?: CleaningCorrection[]
}
export type CleaningIssue = {
  row: number
  inputRow: number
  column: number
  step: number
  message: string
  original: import('../domain/spreadsheet.ts').Cell
}
export type CleaningChange = {
  row: number
  inputRow: number
  column: number
  before: import('../domain/spreadsheet.ts').Cell
  after: import('../domain/spreadsheet.ts').Cell
  message: string
}
