import type { Tool } from './domain/project'

const paths = {
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z M14 3v5h5 M8 12h8 M8 16h8',
  folder: 'M3 18V7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z',
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  cleaning: 'm14 3 7 7-10 10-8-8Z M8 7l9 9 M3 21h8',
  statistics: 'M4 4h16v16H4Z M4 9h16 M10 4v16 M14 13h3 M14 17h3',
  chart: 'M4 3v17h17 M8 16v-5 M13 16V6 M18 16V9',
  attendance: 'M5 5h14v16H5Z M8 3v4 M16 3v4 M5 10h14 M9 15l2 2 4-4',
}

/** 按工具类型选择对应图标。 */
export function ToolIcon({ name }: { name: Tool | 'home' | 'file' | 'folder' }) {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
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
