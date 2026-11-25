type IconName =
  | 'people'
  | 'alert'
  | 'calendar'
  | 'clock'
  | 'file'
  | 'swap'
  | 'settings'
  | 'search'
  | 'download'
  | 'print'
  | 'check'
  | 'info'
  | 'chevron'
const paths: Record<IconName, string> = {
  people:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M16 3a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  alert:
    'M10.3 3.9 1.8 18.1A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0 M12 9v4 M12 17h.01',
  calendar:
    'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2',
  clock: 'M12 8v4l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z M14 2v6h6 M8 12l6 6 M14 12l-6 6',
  swap: 'M4 7h16l-4-4 M20 17H4l4 4 M20 7l-4 4 M4 17l4-4',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3l1-1h4l1 3 3 1 3 1v4l-2 2-1 3-1 3h-4l-2-2-3-1-3-1v-4l2-2 1-3Z',
  search: 'M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  print: 'M6 9V3h12v6 M6 18H4V9h16v9h-2 M6 14h12v8H6Z',
  check: 'M5 12l4 4L19 6',
  chevron: 'm6 9 6 6 6-6',
  info: 'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
}
/** 按核对状态显示对应图标。 */
export function ReviewIcon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

/** 标出仍需人工核对的结果。 */
export function PendingReviewIcon() {
  return (
    <svg className="pending-review-icon" aria-hidden="true" viewBox="0 0 14 14">
      <circle cx="7" cy="7" r="6.5" fill="#fce8ec" stroke="#fff" />
      <path
        d="M7 3.9v3.4m0 2.3h.01"
        stroke="#b82538"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  )
}
